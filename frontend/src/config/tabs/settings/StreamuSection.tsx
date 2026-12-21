import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, CardBody, Chip, Input, Textarea, Tooltip } from '@heroui/react';
import { Check, Copy, KeyRound, MonitorPlay, RefreshCw, Terminal } from 'lucide-react';
import { motion } from 'framer-motion';
import { PluginConfiguration } from '../../../types/config';
import { jellyfinApi } from '../../../shared/apiClient';

interface StreamuHostItem {
  hostId: string;
  name: string;
  os: string;
  arch: string;
  maxInstances: number;
  activeInstances: number;
  encoders: string[];
  apps: { id: string; name: string }[];
}

interface StreamuSectionProps {
  config: PluginConfiguration;
  onUpdate: <K extends keyof PluginConfiguration>(field: K, value: PluginConfiguration[K]) => void;
}

export const StreamuSection: React.FC<StreamuSectionProps> = ({ config, onUpdate }) => {
  const [hosts, setHosts] = useState<StreamuHostItem[]>([]);
  const [loadingHosts, setLoadingHosts] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const serverOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8096';
  const hasToken = Boolean(config.StreamuPairingToken && config.StreamuPairingToken.trim().length > 0);
  const pairingToken = config.StreamuPairingToken || 'replace-with-your-pairing-token';

  const setupSnippet = useMemo(() => {
    return [
      'services:',
      '  streamu:',
      '    image: ghcr.io/jellyfin-pg/streamu:latest',
      '    container_name: streamu-sidecar',
      '    restart: unless-stopped',
      '    environment:',
      `      STREAMU_SERVER_URL: "${serverOrigin}"`,
      `      STREAMU_PAIRING_TOKEN: "${pairingToken}"`,
      '      STREAMU_HOST_NAME: "Streamu Sidecar"',
      '      STREAMU_MAX_INSTANCES: "4"',
      '      STREAMU_ALLOWED_ROOTS: "/games"',
      '    volumes:',
      '      - ./games:/games:ro',
    ].join('\n');
  }, [serverOrigin, pairingToken]);

  const handleGenerateToken = () => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    onUpdate('StreamuPairingToken', token);
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(setupSnippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch { }
  };

  const loadHosts = useCallback(async () => {
    setLoadingHosts(true);
    try {
      const resp = await fetch(jellyfinApi.getApiUrl('jellyemu/stream/hosts'), {
        headers: jellyfinApi.getAuthHeaders(),
      });
      if (resp.ok) {
        const data = await resp.json();
        setHosts(Array.isArray(data) ? data : []);
      }
    } catch {
      setHosts([]);
    } finally {
      setLoadingHosts(false);
    }
  }, []);

  useEffect(() => {
    void loadHosts();
    const timer = window.setInterval(() => {
      void loadHosts();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadHosts]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <MonitorPlay className="w-5 h-5 text-primary" />
          Streamu Native Streaming
        </h3>
        <p className="text-sm text-slate-400">
          Connect a self-hosted Streamu Docker sidecar to stream native PC games and applications over the network.
        </p>
      </div>

      <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
        <CardBody className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="font-semibold text-white text-sm flex items-center gap-2">
              <MonitorPlay className="w-4 h-4 text-primary" />
              Connected Streamu Sidecars
            </h4>
            <div className="flex items-center gap-2">
              <Chip
                size="sm"
                color={!hasToken ? 'warning' : hosts.length > 0 ? 'success' : 'warning'}
                variant="flat"
              >
                {!hasToken
                  ? 'Not Configured'
                  : hosts.length > 0
                    ? `${hosts.length} Online`
                    : 'Waiting for Sidecar'}
              </Chip>
              <Tooltip content="Refresh Hosts">
                <Button
                  isIconOnly
                  variant="flat"
                  color="primary"
                  isDisabled={loadingHosts}
                  onPress={loadHosts}
                  aria-label="Refresh Hosts"
                  className="w-8 h-8 min-w-8 rounded-xl cursor-pointer"
                >
                  <motion.div
                    whileHover={{ rotate: 90 }}
                    whileTap={{ rotate: 180, scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingHosts ? 'animate-spin' : ''}`} />
                  </motion.div>
                </Button>
              </Tooltip>
            </div>
          </div>

          <div className="flex items-end gap-2">
            <Input
              label="Streamu Pairing Token (Required)"
              size="sm"
              variant="bordered"
              placeholder="Auto-generated secret token required in Streamu's streamu.toml"
              value={config.StreamuPairingToken || ''}
              onValueChange={(val) => onUpdate('StreamuPairingToken', val)}
              className="flex-1"
            />
            <Button
              size="sm"
              variant="flat"
              onPress={handleGenerateToken}
              className="h-10 shrink-0"
              startContent={<KeyRound className="w-3.5 h-3.5" />}
            >
              Generate
            </Button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Streamu STUN &amp; TURN Server Endpoints</label>
            <Textarea
              placeholder="stun:stun.l.google.com:19302&#10;stun:stun1.l.google.com:19302"
              value={config.StreamuIceServers || ''}
              onValueChange={(val) => onUpdate('StreamuIceServers', val)}
              minRows={3}
              variant="bordered"
            />
            <p className="text-[11px] text-slate-400">
              Dedicated STUN/TURN server URLs (one per line) for Streamu WebRTC video, audio, and raw input streams.
            </p>
          </div>

          {hosts.length === 0 ? (
            <p className="text-xs text-slate-400">
              {!hasToken
                ? 'Generate and save a Pairing Token above, then start the Streamu Docker sidecar below.'
                : 'Auto-checking every 5s… Start the Streamu Docker sidecar below with this pairing token to connect.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {hosts.map((h) => {
                const raw = h as any;
                const hostId = h.hostId ?? raw.HostId ?? '';
                const name = h.name ?? raw.Name ?? hostId;
                const os = h.os ?? raw.Os ?? '';
                const arch = h.arch ?? raw.Arch ?? '';
                const active = h.activeInstances ?? raw.ActiveInstances ?? 0;
                const max = h.maxInstances ?? raw.MaxInstances ?? 0;
                const encoders: string[] = Array.isArray(h.encoders)
                  ? h.encoders
                  : Array.isArray(raw.Encoders)
                    ? raw.Encoders
                    : [];
                const apps: unknown[] = Array.isArray(h.apps)
                  ? h.apps
                  : Array.isArray(raw.Apps)
                    ? raw.Apps
                    : [];
                return (
                  <div key={hostId} className="p-3 rounded-lg bg-black/30 border border-white/10 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">{name}</span>
                      <span className="text-[11px] font-mono text-emerald-400">
                        {active}/{max} slots
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {os}/{arch} • Encoders: {encoders.join(', ') || 'auto'} • Apps: {apps.length}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
        <CardBody className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-semibold text-white text-sm flex items-center gap-2">
                <Terminal className="w-4 h-4 text-primary" />
                Docker Sidecar Setup (<span className="font-mono text-xs text-slate-300">docker-compose.yml</span>)
              </h4>
              <p className="text-[11px] text-slate-400">
                Save your Pairing Token above, paste this into <span className="font-mono">docker-compose.yml</span>, and run <span className="font-mono">docker compose up -d</span>.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="flat"
                onPress={handleCopySnippet}
                startContent={copiedSnippet ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {copiedSnippet ? 'Copied' : 'Copy docker-compose.yml'}
              </Button>
            </div>
          </div>

          <pre className="p-3 rounded-lg bg-black/50 border border-white/10 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
            {setupSnippet}
          </pre>
        </CardBody>
      </Card>
    </div>
  );
};
