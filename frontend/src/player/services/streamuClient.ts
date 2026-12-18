import { PlayerBridge } from './playerBridge';

export interface StreamuClientOptions {
  instanceId: string;
  wsTicket: string;
  videoEl: HTMLVideoElement;
  iceServers?: string[];
  onConnected?: () => void;
  onDisconnected?: (reason?: string) => void;
}

/**
 * WebRTC client for streaming video, audio, and raw input to a Streamu host instance.
 */
export class StreamuClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private inputChannel: RTCDataChannel | null = null;
  private gamepadRaf: number | null = null;
  private cleanupListeners: (() => void) | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private hasRemoteDesc = false;

  public async connect(opts: StreamuClientOptions): Promise<void> {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsPath = PlayerBridge.getUrl(`/jellyemu/stream/client/ws/${opts.instanceId}?ticket=${encodeURIComponent(opts.wsTicket)}`);
    const wsUrl = wsPath.startsWith('ws') ? wsPath : `${wsProto}//${window.location.host}${wsPath}`;

    const iceUrls = opts.iceServers?.length ? opts.iceServers : ['stun:stun.l.google.com:19302'];
    this.pc = new RTCPeerConnection({ iceServers: [{ urls: iceUrls }] });
    this.pc.addTransceiver('video', { direction: 'recvonly' });
    this.pc.addTransceiver('audio', { direction: 'recvonly' });

    const remoteStream = new MediaStream();
    opts.videoEl.srcObject = remoteStream;
    this.pc.ontrack = (ev) => {
      ev.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
      if (ev.track && !remoteStream.getTracks().includes(ev.track)) {
        remoteStream.addTrack(ev.track);
      }
      opts.videoEl.play().catch(() => {});
    };

    this.inputChannel = this.pc.createDataChannel('input', { ordered: false, maxRetransmits: 0 });
    this.inputChannel.onopen = () => {
      this.bindRawInput(opts.videoEl);
      window.dispatchEvent(new CustomEvent('jellyemu:gamestart', { detail: { core: 'streamu' } }));
      opts.onConnected?.();
    };

    this.ws = new WebSocket(wsUrl);
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({
          type: 'web_rtc_ice_candidate',
          instance_id: opts.instanceId,
          candidate: ev.candidate.candidate,
          sdp_mid: ev.candidate.sdpMid,
          sdp_mline_index: ev.candidate.sdpMLineIndex
        }));
      }
    };

    this.ws.onopen = async () => {
      if (!this.pc || !this.ws) return;
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.ws.send(JSON.stringify({
        type: 'web_rtc_offer',
        instance_id: opts.instanceId,
        sdp: offer.sdp || ''
      }));
    };

    this.ws.onmessage = async (ev) => {
      if (!this.pc) return;
      const msg = JSON.parse(ev.data);
      if (msg.type === 'web_rtc_answer' && msg.sdp) {
        await this.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        this.hasRemoteDesc = true;
        while (this.pendingCandidates.length > 0) {
          const cand = this.pendingCandidates.shift()!;
          await this.pc.addIceCandidate(cand).catch(() => {});
        }
      } else if (msg.type === 'web_rtc_ice_candidate' && msg.candidate) {
        const cand: RTCIceCandidateInit = {
          candidate: msg.candidate,
          sdpMid: msg.sdp_mid ?? null,
          sdpMLineIndex: msg.sdp_mline_index ?? null
        };
        if (this.hasRemoteDesc && this.pc.remoteDescription) {
          await this.pc.addIceCandidate(cand).catch(() => {});
        } else {
          this.pendingCandidates.push(cand);
        }
      } else if (msg.type === 'instance_stopped') {
        opts.onDisconnected?.(msg.reason);
        this.disconnect();
      }
    };

    this.ws.onclose = () => opts.onDisconnected?.('socket_closed');
  }

  private sendInput(packet: Record<string, unknown>): void {
    if (this.inputChannel?.readyState === 'open') {
      this.inputChannel.send(JSON.stringify(packet));
    }
  }

  private bindRawInput(target: HTMLElement): void {
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === target) {
        this.sendInput({ kind: 'mouse_move', dx: e.movementX, dy: e.movementY });
      } else {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const x = Math.max(0, Math.min(65535, Math.round(((e.clientX - rect.left) / rect.width) * 65535)));
          const y = Math.max(0, Math.min(65535, Math.round(((e.clientY - rect.top) / rect.height) * 65535)));
          this.sendInput({ kind: 'mouse_abs', x, y });
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => this.sendInput({ kind: 'mouse_button', button: e.button, pressed: true });
    const onMouseUp = (e: MouseEvent) => this.sendInput({ kind: 'mouse_button', button: e.button, pressed: false });
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.sendInput({ kind: 'mouse_wheel', dx: Math.round(e.deltaX), dy: Math.round(-e.deltaY) });
    };
    const onKey = (pressed: boolean) => (e: KeyboardEvent) => {
      if (document.pointerLockElement === target) e.preventDefault();
      this.sendInput({
        kind: 'key',
        scancode: e.keyCode,
        extended: e.location === KeyboardEvent.DOM_KEY_LOCATION_RIGHT,
        pressed
      });
    };
    const onKeyDown = onKey(true);
    const onKeyUp = onKey(false);

    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('mousedown', onMouseDown);
    target.addEventListener('mouseup', onMouseUp);
    target.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const pollGamepad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp) continue;
        let buttons = 0;
        gp.buttons.forEach((b, idx) => {
          if (b.pressed && idx < 16) buttons |= (1 << idx);
        });
        this.sendInput({
          kind: 'gamepad',
          controller_index: i,
          buttons,
          left_trigger: Math.round((gp.buttons[6]?.value ?? 0) * 255),
          right_trigger: Math.round((gp.buttons[7]?.value ?? 0) * 255),
          thumb_lx: Math.round((gp.axes[0] ?? 0) * 32767),
          thumb_ly: Math.round(-(gp.axes[1] ?? 0) * 32767),
          thumb_rx: Math.round((gp.axes[2] ?? 0) * 32767),
          thumb_ry: Math.round(-(gp.axes[3] ?? 0) * 32767)
        });
      }
      this.gamepadRaf = requestAnimationFrame(pollGamepad);
    };
    this.gamepadRaf = requestAnimationFrame(pollGamepad);

    this.cleanupListeners = () => {
      target.removeEventListener('mousemove', onMouseMove);
      target.removeEventListener('mousedown', onMouseDown);
      target.removeEventListener('mouseup', onMouseUp);
      target.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }

  public disconnect(): void {
    if (this.gamepadRaf !== null) {
      cancelAnimationFrame(this.gamepadRaf);
      this.gamepadRaf = null;
    }
    this.cleanupListeners?.();
    this.cleanupListeners = null;
    this.inputChannel?.close();
    this.pc?.close();
    this.ws?.close();
    this.inputChannel = null;
    this.pc = null;
    this.ws = null;
    this.pendingCandidates = [];
    this.hasRemoteDesc = false;
  }
}
