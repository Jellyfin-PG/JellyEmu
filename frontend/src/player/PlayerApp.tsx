import React, { useEffect, useRef, useState } from 'react';
import { HeroUIProvider, useDisclosure } from '@heroui/react';
import { PlayerInitialData } from '../types/player';
import { usePlayerHUD } from './hooks/usePlayerHUD';
import { PlayerTopBar } from './components/PlayerTopBar';
import { PlayerBottomDock } from './components/PlayerBottomDock';
import { InGameSavesModal } from './components/InGameSavesModal';
import { InGameSettingsModal } from './components/InGameSettingsModal';
import { InGameCheatsModal } from './components/InGameCheatsModal';
import { InGameInputMapModal } from './components/InGameInputMapModal';
import { InGameNetplayModal } from './components/InGameNetplayModal';
import { InGameCoreOptionsModal } from './components/InGameCoreOptionsModal';
import { InGameDiscSelectModal } from './components/InGameDiscSelectModal';
import { InGameAchievementsModal } from './components/InGameAchievementsModal';
import { RetroAchievementsService } from './services/retroAchievementsService';
import { PlayerNotification } from './components/PlayerNotification';
import { PlayerPerformanceOverlay } from './components/PlayerPerformanceOverlay';
import { PlayerDebugOverlay } from './components/PlayerDebugOverlay';
import { PlayerBridge } from './services/playerBridge';
import { DosTouchControls } from './components/DosTouchControls';
import { i18n } from '../shared/i18n';
import { VirtualGamepad } from './components/VirtualGamepad';
import { StreamuClient } from './services/streamuClient';

interface PlayerAppProps {
  initialData: PlayerInitialData;
}

const KEYBOARD_PASSTHROUGH_SYSTEMS = new Set([
  'dos',
  'amiga',
  'c64',
  'pc88',
  'x1',
  'thomson',
  'mac',
  'palmos',
  'ti83',
  'bk',
  'galaksija',
  'p2000',
  'scummvm',
  'flash',
  'love',
  'chailove',
  'craft',
  'doom',
  'quake',
  'quake2',
  'ecwolf'
]);

export const PlayerApp: React.FC<PlayerAppProps> = ({ initialData }) => {
  const [supportsCheats, setSupportsCheats] = useState<boolean | undefined>(undefined);
  const [supportsSaveStates, setSupportsSaveStates] = useState<boolean | undefined>(undefined);
  const [supportsSram, setSupportsSram] = useState<boolean | undefined>(undefined);
  const [engineReady, setEngineReady] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const isRetroKit = Boolean(document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]'));
  const [virtualEnabled, setVirtualEnabled] = useState(
    initialData.virtualGamepad === 'true' || initialData.virtualGamepad === '1'
  );
  const [virtualLefty, setVirtualLefty] = useState(
    initialData.virtualGamepadLefty === 'true' || initialData.virtualGamepadLefty === '1'
  );

  useEffect(() => {
    PlayerBridge.init(initialData);

    let booted = false;
    let streamClient: StreamuClient | null = null;
    let activeInstanceId: string | null = null;

    const bootStreamu = async () => {
      if (booted || !initialData.itemId || !initialData.userId) return;
      booted = true;
      try {
        // Preflight check: verify Streamu is configured and at least one host is online
        const statusResp = await fetch(PlayerBridge.getUrl('/jellyemu/stream/status'), {
          headers: PlayerBridge.getAuthHeaders()
        });
        if (statusResp.ok) {
          const status = await statusResp.json();
          if (!status.ready) {
            throw new Error(status.message || 'Streamu is not configured or no Streamu host is online.');
          }
        }

        const launchResp = await fetch(PlayerBridge.getUrl('/jellyemu/stream/launch'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...PlayerBridge.getAuthHeaders()
          },
          body: JSON.stringify({
            userId: initialData.userId,
            itemId: initialData.itemId
          })
        });
        if (!launchResp.ok) {
          let errMsg = `Streamu launch failed (${launchResp.status})`;
          try {
            const errJson = await launchResp.json();
            if (errJson?.error) errMsg = errJson.error;
          } catch { }
          throw new Error(errMsg);
        }
        const launchData = await launchResp.json();
        activeInstanceId = launchData.instanceId;

        const canvas = document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]');
        if (canvas) canvas.style.display = 'none';

        let videoEl = document.getElementById('streamu-video') as HTMLVideoElement | null;
        if (!videoEl) {
          videoEl = document.createElement('video');
          videoEl.id = 'streamu-video';
          videoEl.autoplay = true;
          videoEl.playsInline = true;
          videoEl.style.cssText = 'width:100vw;height:100vh;object-fit:contain;background:#000;outline:none;cursor:crosshair;';
          videoEl.addEventListener('click', () => {
            videoEl?.requestPointerLock?.();
          });
          document.body.insertBefore(videoEl, document.getElementById('jellyemu-player-root'));
        }

        streamClient = new StreamuClient();
        await streamClient.connect({
          instanceId: activeInstanceId!,
          wsTicket: launchData.wsTicket || '',
          iceServers: Array.isArray(launchData.iceServers) ? launchData.iceServers : undefined,
          videoEl,
          onConnected: () => {
            const loader = document.getElementById('je-loader');
            if (loader) loader.classList.add('je-dismiss');
            setEngineReady(true);
            setSupportsCheats(false);
            setSupportsSaveStates(false);
            setSupportsSram(false);
          }
        });
      } catch (err: any) {
        console.error('[PlayerApp] Streamu boot error:', err);
        const loader = document.getElementById('je-loader');
        if (loader) loader.classList.add('je-dismiss');
        setStreamError(err?.message || 'Unable to start Streamu session.');
      }
    };

    const attemptBoot = async () => {
      if (initialData.core === 'streamu') {
        await bootStreamu();
        return;
      }
      if (booted || PlayerBridge.getEngine()) return;
      const canvas = (document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') ||
        document.querySelector('canvas.ejs_canvas') ||
        document.querySelector('#game canvas') ||
        document.querySelector('canvas')) as HTMLCanvasElement | null;

      if (canvas && initialData.romUrl) {
        booted = true;
        try {
          const emu = await PlayerBridge.boot(canvas, initialData);
          setEngineReady(true);
          const caps = emu.capabilities;
          if (caps) {
            setSupportsCheats(caps.cheats);
            setSupportsSaveStates(caps.saveStates);
            setSupportsSram(caps.sram);
          }
        } catch (err) {
          console.error('[PlayerApp] RetroKit boot error:', err);
        }
      }
    };

    const stopStreamu = () => {
      if (streamClient) {
        streamClient.disconnect();
        streamClient = null;
      }
      if (activeInstanceId) {
        const idToStop = activeInstanceId;
        activeInstanceId = null;
        fetch(PlayerBridge.getUrl(`/jellyemu/stream/stop/${idToStop}`), {
          method: 'POST',
          headers: PlayerBridge.getAuthHeaders(),
          keepalive: true
        }).catch(() => {});
      }
    };
    (window as any)._jeStopStreamuInstance = stopStreamu;
    window.addEventListener('pagehide', stopStreamu);
    window.addEventListener('beforeunload', stopStreamu);

    attemptBoot();
    const timer = setTimeout(attemptBoot, 300);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', stopStreamu);
      window.removeEventListener('beforeunload', stopStreamu);
      delete (window as any)._jeStopStreamuInstance;
      stopStreamu();
    };
  }, [initialData]);

  const {
    visible,
    isMinimized,
    setIsMinimized,
    volume,
    setVolume,
    isMuted,
    toggleMute,
    isPaused,
    togglePause,
    isFastForward,
    toggleFastForward,
    isSlowMotion,
    toggleSlowMotion,
    isFullscreen,
    isNetplayActive,
    isVrSupported,
    isArSupported,
    setHasOpenModal
  } = usePlayerHUD();

  // Modals disclosures
  const savesDisclosure = useDisclosure();
  const settingsDisclosure = useDisclosure();
  const cheatsDisclosure = useDisclosure();
  const inputMapDisclosure = useDisclosure();
  const [inputMapTab, setInputMapTab] = useState<string>('p0');
  const netplayDisclosure = useDisclosure();
  const coreOptsDisclosure = useDisclosure();
  const discSelectDisclosure = useDisclosure();
  const achievementsDisclosure = useDisclosure();
  const [hasAchievements, setHasAchievements] = useState(false);

  useEffect(() => {
    return RetroAchievementsService.subscribe((s) => {
      setHasAchievements(s.hasAchievements);
    });
  }, []);

  // Track if any modal is open to keep HUD visible
  const anyModalOpen =
    savesDisclosure.isOpen ||
    settingsDisclosure.isOpen ||
    cheatsDisclosure.isOpen ||
    inputMapDisclosure.isOpen ||
    netplayDisclosure.isOpen ||
    coreOptsDisclosure.isOpen ||
    discSelectDisclosure.isOpen ||
    achievementsDisclosure.isOpen;

  useEffect(() => {
    setHasOpenModal(anyModalOpen);
    if (!anyModalOpen) {
      const canvas = document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') as HTMLElement | null;
      if (canvas) {
        requestAnimationFrame(() => canvas.focus({ preventScroll: true }));
      }
    }
  }, [anyModalOpen, setHasOpenModal]);

  // Ensure clicking/tapping anywhere on the game screen always focuses the RetroKit canvas and blurs any dock/topbar button
  useEffect(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') as HTMLElement | null;
    if (!canvas) return;
    if (!canvas.hasAttribute('tabindex')) {
      canvas.setAttribute('tabindex', '0');
    }
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('header') || target.closest('[data-player-dock]') || target.closest('[role="dialog"]'))) {
        return;
      }
      if (document.activeElement && document.activeElement !== canvas) {
        (document.activeElement as HTMLElement).blur?.();
      }
      canvas.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    canvas.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, []);

  const isPlay = Boolean(
    initialData.isPlay ||
    initialData.core === 'play' ||
    initialData.platformTag?.toLowerCase() === 'ps2' ||
    initialData.systemName?.toLowerCase().includes('playstation 2')
  );

  const isPico8 = Boolean(
    initialData.isPico8 ||
    initialData.core?.toLowerCase() === 'pico8' ||
    initialData.platformTag?.toLowerCase() === 'pico8' ||
    initialData.platformTag?.toLowerCase() === 'p8' ||
    initialData.systemName?.toLowerCase().includes('pico')
  );

  // Center canvas by default; align to top when virtual controls are enabled
  useEffect(() => {
    const alignTop = Boolean(virtualEnabled && !isPlay);
    document.body.style.justifyContent = alignTop ? 'flex-start' : 'center';
    const canvas = (document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') ||
      document.querySelector('canvas.ejs_canvas') ||
      document.querySelector('#game canvas') ||
      document.querySelector('canvas')) as HTMLCanvasElement | null;
    if (canvas) {
      canvas.style.margin = '0 auto';
      canvas.style.objectPosition = alignTop ? 'center top' : 'center center';
    }
  }, [virtualEnabled, engineReady, isPlay]);

  // Auto-pause active gameplay while a modal is open (unless already paused, Play!, or Netplay)
  const modalPausedRef = useRef(false);
  useEffect(() => {
    if (isNetplayActive && modalPausedRef.current) {
      modalPausedRef.current = false;
      if (!isPaused) PlayerBridge.resume();
      return;
    }
    if (anyModalOpen) {
      if (engineReady && !isPlay && !isNetplayActive && !isPaused && !modalPausedRef.current) {
        PlayerBridge.pause();
        modalPausedRef.current = true;
      }
    } else if (modalPausedRef.current) {
      modalPausedRef.current = false;
      if (!isPaused && !isNetplayActive) {
        PlayerBridge.resume();
      }
    }
  }, [anyModalOpen, engineReady, isNetplayActive, isPaused, isPlay]);

  // Global hotkey listener for in-game shortcuts (registered once in capture phase so it stays ahead of RetroKit InputManager)
  const hotkeyCtxRef = useRef({
    isPlay,
    anyModalOpen,
    inputMapDisclosure,
    togglePause,
    toggleMute,
    toggleFastForward,
    toggleSlowMotion,
    initialData
  });
  hotkeyCtxRef.current = {
    isPlay,
    anyModalOpen,
    inputMapDisclosure,
    togglePause,
    toggleMute,
    toggleFastForward,
    toggleSlowMotion,
    initialData
  };

  useEffect(() => {
    let activeRewindHotkey = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e as any)._isRetroKitSynthetic) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      const ctx = hotkeyCtxRef.current;
      if (ctx.anyModalOpen) {
        return;
      }

      // If focus is stuck on a dock/header button (outside a popover/dialog), return focus to the game canvas
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && activeEl.tagName === 'BUTTON' && !activeEl.closest('[role="dialog"]')) {
        activeEl.blur();
        const canvas = document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') as HTMLElement | null;
        canvas?.focus({ preventScroll: true });
      }

      const sysTag = (ctx.initialData.platformTag || '').toLowerCase();
      const isKeyboardPassthrough = KEYBOARD_PASSTHROUGH_SYSTEMS.has(sysTag);
      const isPlainTypingKey =
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        (e.key.length === 1 || e.code === 'Space' || e.code === 'Backspace');

      const hotkeyId =
        isKeyboardPassthrough && isPlainTypingKey
          ? null
          : PlayerBridge.matchHotkey(e);
      if (hotkeyId !== null) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (e.repeat && hotkeyId !== 28) return;

        switch (hotkeyId) {
          case 24: {
            const slot = PlayerBridge.getActiveSlot();
            if (ctx.initialData.itemId && ctx.initialData.userId) {
              PlayerBridge.saveState(ctx.initialData.itemId, ctx.initialData.userId, slot).then((ok) => {
                PlayerBridge.notify({
                  message: ok
                    ? i18n.t('player.notifications.quickSaved', { slot })
                    : i18n.t('player.notifications.quickSaveFailed', { slot }),
                  icon: 'save',
                  variant: ok ? 'success' : 'danger'
                });
              });
            }
            return;
          }
          case 25: {
            const slot = PlayerBridge.getActiveSlot();
            if (ctx.initialData.itemId && ctx.initialData.userId) {
              PlayerBridge.loadState(ctx.initialData.itemId, ctx.initialData.userId, slot).then((ok) => {
                PlayerBridge.notify({
                  message: ok
                    ? i18n.t('player.notifications.quickLoaded', { slot })
                    : i18n.t('player.notifications.noSaveInSlot', { slot }),
                  icon: 'save',
                  variant: ok ? 'success' : 'warning'
                });
              });
            }
            return;
          }
          case 26: {
            const nextSlot = PlayerBridge.cycleActiveSlot();
            PlayerBridge.notify({ message: i18n.t('player.notifications.saveSlot', { slot: nextSlot }), icon: 'save', variant: 'accent' });
            return;
          }
          case 27:
            ctx.toggleFastForward();
            return;
          case 28:
            if (!activeRewindHotkey) {
              activeRewindHotkey = true;
              PlayerBridge.startRewind();
            }
            return;
          case 29:
            ctx.toggleSlowMotion();
            return;
          case 30:
            PlayerBridge.exit();
            return;
          case 31:
            ctx.togglePause();
            return;
          case 32:
            PlayerBridge.restart();
            return;
          case 33:
            ctx.toggleMute();
            return;
          case 34:
            PlayerBridge.takeScreenshot(ctx.initialData.itemId, ctx.initialData.gameName);
            return;
          case 35:
            PlayerBridge.toggleFullscreen();
            return;
        }
      }

      // Hotkeys that shouldn't clash with PS2 or computer/DOS letter keys
      if (!ctx.isPlay && !isKeyboardPassthrough) {
        // H or ? -> Open hotkeys tab in input mapping modal
        if ((e.key === 'h' || e.key === 'H' || e.key === '?') && !e.ctrlKey && !e.altKey && !e.metaKey) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          setInputMapTab('hotkeys');
          ctx.inputMapDisclosure.onOpen();
          PlayerBridge.notify({ message: 'Input Mapping', subtext: 'Hotkeys overview opened', icon: 'gamepad', variant: 'accent' });
          return;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if ((e as any)._isRetroKitSynthetic) return;
      if (activeRewindHotkey) {
        const hotkeyId = PlayerBridge.matchHotkey(e);
        if (hotkeyId === 28) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          activeRewindHotkey = false;
          PlayerBridge.stopRewind();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, []);

  return (
    <HeroUIProvider>
      <div className="dark text-foreground pointer-events-none select-none">
        {/* Real-time Performance HUD Overlay */}
        <PlayerPerformanceOverlay initialMode={initialData.showFps} />
        <PlayerDebugOverlay initialData={initialData} />

        {/* In-game OSD Hotkey & Action Notification Pill */}
        <PlayerNotification topBarVisible={visible} />

        {/* Streamu Preflight / Launch Error Overlay */}
        {streamError && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-6">
            <div className="max-w-md w-full rounded-2xl bg-[#18181b] border border-amber-500/30 p-6 space-y-4 shadow-2xl">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-amber-300">Streamu Not Ready</h2>
                <p className="text-xs text-neutral-300 leading-relaxed">{streamError}</p>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                To stream native games, configure a pairing token in Jellyfin Dashboard → Plugins → JellyEmu → Settings → Streamu and connect a Streamu host or Docker sidecar.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => window.history.length > 1 ? window.history.back() : (window.location.href = '/')}
                  className="px-4 py-2 rounded-lg bg-white text-black text-xs font-semibold hover:bg-neutral-200 cursor-pointer"
                >
                  Back to Jellyfin
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top Bar */}
        <PlayerTopBar
          title={initialData.gameName}
          systemName={initialData.systemName || initialData.platformTag}
          visible={visible && !anyModalOpen}
          isPlay={isPlay}
          isPico8={isPico8}
          isNetplayActive={isPlay || isPico8 ? false : isNetplayActive}
          onOpenNetplay={isPlay || isPico8 ? undefined : netplayDisclosure.onOpen}
          isVrSupported={isVrSupported}
          isArSupported={isArSupported}
        />

        {isRetroKit && engineReady && virtualEnabled && !isPlay && !anyModalOpen && initialData.inputScheme?.id === 'dos' && (
          <DosTouchControls buttons={initialData.inputScheme.buttons} lefty={virtualLefty} />
        )}
        {isRetroKit && engineReady && virtualEnabled && !isPlay && !anyModalOpen && initialData.inputScheme?.id !== 'dos' && (
          <VirtualGamepad
            key={initialData.itemId}
            buttons={initialData.inputScheme?.buttons ?? []}
            schemeId={initialData.inputScheme?.id}
            lefty={virtualLefty}
            arcadePreferenceKey={initialData.inputScheme?.id === 'arcade'
              ? `jellyemu:arcade:${initialData.userId ?? ''}:${initialData.itemId}`
              : undefined}
            onOpenDiscSelect={initialData.isM3u ? discSelectDisclosure.onOpen : undefined}
          />
        )}

        {/* Bottom Dock */}
        <PlayerBottomDock
          visible={visible && !anyModalOpen}
          isMinimized={isMinimized}
          onToggleMinimize={() => setIsMinimized(!isMinimized)}
          volume={volume}
          isMuted={isMuted}
          onVolumeChange={setVolume}
          onToggleMute={toggleMute}
          isPaused={isPaused}
          onTogglePause={togglePause}
          isFastForward={isFastForward}
          onToggleFastForward={toggleFastForward}
          isSlowMotion={isSlowMotion}
          onToggleSlowMotion={toggleSlowMotion}
          isFullscreen={isFullscreen}
          isM3u={initialData.isM3u}
          isPlay={isPlay}
          isPico8={isPico8}
          supportsCheats={supportsCheats}
          supportsSaveStates={supportsSaveStates}
          supportsSram={supportsSram}
          hasAchievements={hasAchievements}
          itemId={initialData.itemId}
          gameName={initialData.gameName}
          onOpenSaves={savesDisclosure.onOpen}
          onOpenSettings={settingsDisclosure.onOpen}
          onOpenCheats={cheatsDisclosure.onOpen}
          onOpenAchievements={achievementsDisclosure.onOpen}
          onOpenInputMap={() => {
            setInputMapTab('p0');
            inputMapDisclosure.onOpen();
          }}
          onOpenNetplay={netplayDisclosure.onOpen}
          onOpenCoreOpts={coreOptsDisclosure.onOpen}
          onOpenDiscSelect={discSelectDisclosure.onOpen}
        />

        {/* Saves & States Modal (Shown whenever core supports saveStates or sram) */}
        {(supportsSaveStates || supportsSram || (!isPlay && !isPico8)) && savesDisclosure.isOpen && (
          <InGameSavesModal
            itemId={initialData.itemId}
            userId={initialData.userId}
            gameName={initialData.gameName}
            supportsSaveStates={supportsSaveStates ?? (!isPlay && !isPico8)}
            supportsSram={supportsSram ?? false}
            isOpen={savesDisclosure.isOpen}
            onOpenChange={savesDisclosure.onOpenChange}
          />
        )}

        {/* RetroAchievements Modal */}
        {hasAchievements && achievementsDisclosure.isOpen && (
          <InGameAchievementsModal
            isOpen={achievementsDisclosure.isOpen}
            onOpenChange={achievementsDisclosure.onOpenChange}
          />
        )}

        {/* Settings Modal */}
        {settingsDisclosure.isOpen && (
          <InGameSettingsModal
            config={initialData}
            isOpen={settingsDisclosure.isOpen}
            onOpenChange={settingsDisclosure.onOpenChange}
          />
        )}

        {/* Cheats Modal (Not supported on PS2 or PICO-8) */}
        {!isPlay && !isPico8 && cheatsDisclosure.isOpen && (
          <InGameCheatsModal
            itemId={initialData.itemId}
            isOpen={cheatsDisclosure.isOpen}
            onOpenChange={cheatsDisclosure.onOpenChange}
          />
        )}

        {/* Input Mapping Modal */}
        {inputMapDisclosure.isOpen && (
          <InGameInputMapModal
            config={initialData}
            isOpen={inputMapDisclosure.isOpen}
            onOpenChange={inputMapDisclosure.onOpenChange}
            initialTab={inputMapTab}
            virtualEnabled={virtualEnabled}
            virtualLefty={virtualLefty}
            onVirtualControlsChange={(enabled, lefty) => {
              setVirtualEnabled(enabled);
              setVirtualLefty(lefty);
              void PlayerBridge.syncVirtualControls(initialData.userId, enabled, lefty);
            }}
          />
        )}

        {/* Netplay Modal (Not supported on PS2 or PICO-8) */}
        {!isPlay && !isPico8 && netplayDisclosure.isOpen && (
          <InGameNetplayModal
            config={initialData}
            isOpen={netplayDisclosure.isOpen}
            onOpenChange={netplayDisclosure.onOpenChange}
          />
        )}

        {/* Core Options Modal (Not supported on PS2 or PICO-8) */}
        {!isPlay && !isPico8 && coreOptsDisclosure.isOpen && (
          <InGameCoreOptionsModal
            isOpen={coreOptsDisclosure.isOpen}
            onOpenChange={coreOptsDisclosure.onOpenChange}
          />
        )}

        {/* Multi-Disc Modal */}
        {discSelectDisclosure.isOpen && (
          <InGameDiscSelectModal
            isOpen={discSelectDisclosure.isOpen}
            onOpenChange={discSelectDisclosure.onOpenChange}
          />
        )}
      </div>
    </HeroUIProvider>
  );
};
