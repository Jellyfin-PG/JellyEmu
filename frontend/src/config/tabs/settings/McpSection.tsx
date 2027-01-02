import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardBody, Switch, Input, Button, Chip, Tooltip } from '@heroui/react';
import { Bot, Copy, Check, KeyRound, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { PluginConfiguration } from '../../../types/config';
import { jellyfinApi } from '../../../shared/apiClient';

interface McpSectionProps {
  config: PluginConfiguration;
  onUpdate: <K extends keyof PluginConfiguration>(field: K, value: PluginConfiguration[K]) => void;
}

interface McpTokenSummary {
  id: string;
  name: string;
  userId: string;
  tokenPrefix: string;
  allowedTiers: string[];
  disabledTools: string[];
  createdAt: string;
  lastUsedAt?: string | null;
  revoked: boolean;
}

interface McpToolInfo {
  name: string;
  tier: string;
  description: string;
}

export const McpSection: React.FC<McpSectionProps> = ({ config, onUpdate }) => {
  const [tokens, setTokens] = useState<McpTokenSummary[]>([]);
  const [tools, setTools] = useState<McpToolInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [selectedTiers, setSelectedTiers] = useState<string[]>(['read']);
  const [disabledTools, setDisabledTools] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  const endpointUrl = (() => {
    const raw = jellyfinApi.getApiUrl('jellyemu/mcp');
    try {
      return new URL(raw, window.location.origin).toString();
    } catch {
      return raw;
    }
  })();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const headers = jellyfinApi.getAuthHeaders();
      const [tokRes, toolRes] = await Promise.all([
        fetch(jellyfinApi.getApiUrl('jellyemu/mcp/tokens'), { headers, cache: 'no-store' }),
        fetch(jellyfinApi.getApiUrl('jellyemu/mcp/tools'), { headers, cache: 'no-store' }),
      ]);
      if (tokRes.ok) {
        const d = await tokRes.json();
        setTokens(Array.isArray(d?.tokens) ? d.tokens : []);
      }
      if (toolRes.ok) {
        const d = await toolRes.json();
        setTools(Array.isArray(d?.tools) ? d.tools : []);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCopy = async (text: string, which: 'url' | 'token') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  const toggleTier = (tier: string) => {
    setSelectedTiers(prev => {
      if (prev.includes(tier)) {
        const next = prev.filter(t => t !== tier);
        return next.length > 0 ? next : ['read'];
      }
      return [...prev, tier];
    });
  };

  const toggleDisabledTool = (toolName: string) => {
    setDisabledTools(prev =>
      prev.includes(toolName) ? prev.filter(t => t !== toolName) : [...prev, toolName]
    );
  };

  const tierColor = (tier: string): 'primary' | 'warning' | 'danger' =>
    tier === 'admin' ? 'danger' : tier === 'user_write' ? 'warning' : 'primary';

  const handleCreateToken = async () => {
    const cleanName = tokenName.trim() || 'AI Assistant';
    setCreating(true);
    try {
      const userId = window.ApiClient?.getCurrentUserId?.() || '';
      const res = await fetch(jellyfinApi.getApiUrl('jellyemu/mcp/tokens'), {
        method: 'POST',
        headers: {
          ...jellyfinApi.getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: cleanName,
          userId,
          allowedTiers: selectedTiers,
          disabledTools,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.token === 'string') {
          setNewToken(data.token);
        }
        setTokenName('');
        setDisabledTools([]);
        await loadData();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    const res = await fetch(jellyfinApi.getApiUrl(`jellyemu/mcp/tokens/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      headers: jellyfinApi.getAuthHeaders(),
    });
    if (res.ok) {
      await loadData();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <Bot className="w-5 h-5 text-primary" />
          MCP Server (AI Tool Access)
        </h3>
        <p className="text-sm text-slate-400">
          Expose read-only JellyEmu tools over Streamable HTTP so AI assistants can diagnose games, check BIOS status, and query library stats.
        </p>
      </div>

      <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
        <CardBody className="p-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-white">Enable MCP Server</span>
                <Chip size="sm" color={config.EnableMcpServer ? 'success' : 'default'} variant="flat">
                  {config.EnableMcpServer ? 'Enabled' : 'Disabled'}
                </Chip>
              </div>
              <p className="text-xs text-slate-400">
                Off by default. Click Save after toggling to apply. Requests are rejected with 403 while disabled.
              </p>
            </div>
            <Switch
              isSelected={Boolean(config.EnableMcpServer)}
              onValueChange={(val) => onUpdate('EnableMcpServer', val)}
              color="primary"
              aria-label="Enable MCP Server"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">MCP Endpoint URL</label>
            <div className="flex items-center gap-2">
              <Input
                size="sm"
                isReadOnly
                value={endpointUrl}
                variant="bordered"
                className="font-mono text-xs"
              />
              <Tooltip content={copiedUrl ? 'Copied' : 'Copy Endpoint URL'}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="flat"
                  color={copiedUrl ? 'success' : 'default'}
                  onPress={() => void handleCopy(endpointUrl, 'url')}
                  aria-label="Copy MCP Endpoint URL"
                >
                  {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </Button>
              </Tooltip>
            </div>
          </div>

          {/* Token Creation */}
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" />
                Access Tokens &amp; Permission Tiers
              </h4>
              <Tooltip content="Refresh Tokens">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  isDisabled={loading}
                  onPress={() => void loadData()}
                  aria-label="Refresh MCP Tokens"
                >
                  <motion.div
                    whileHover={{ rotate: 90 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </motion.div>
                </Button>
              </Tooltip>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                size="sm"
                placeholder="Token label (e.g. Claude Desktop)"
                value={tokenName}
                onValueChange={setTokenName}
                variant="bordered"
                className="flex-1"
              />
              <Button
                size="sm"
                color="primary"
                isLoading={creating}
                startContent={!creating ? <Plus className="w-4 h-4" /> : undefined}
                onPress={() => void handleCreateToken()}
              >
                Create Token
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-400">Allowed Tiers:</span>
              {(['read', 'user_write', 'admin'] as const).map((tier) => {
                const active = selectedTiers.includes(tier);
                return (
                  <Button
                    key={tier}
                    size="sm"
                    variant={active ? 'solid' : 'flat'}
                    color={active ? tierColor(tier) : 'default'}
                    onPress={() => toggleTier(tier)}
                    className="h-6 min-w-0 px-2.5 text-[11px] font-semibold"
                  >
                    {tier}
                  </Button>
                );
              })}
            </div>

            {newToken && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Copy this token now. It will not be shown again.</span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    size="sm"
                    isReadOnly
                    value={newToken}
                    variant="bordered"
                    className="font-mono text-xs"
                  />
                  <Button
                    isIconOnly
                    size="sm"
                    color={copiedToken ? 'success' : 'warning'}
                    variant="flat"
                    onPress={() => void handleCopy(newToken, 'token')}
                    aria-label="Copy new MCP token"
                  >
                    {copiedToken ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
            )}

            {tokens.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">No MCP tokens created yet.</p>
            ) : (
              <div className="space-y-2">
                {tokens.map((tok) => (
                  <div
                    key={tok.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white truncate">{tok.name}</span>
                        <span className="text-[10px] font-mono text-slate-400">{tok.tokenPrefix}</span>
                        {tok.revoked ? (
                          <Chip size="sm" color="danger" variant="flat" className="h-5 text-[10px]">Revoked</Chip>
                        ) : (
                          tok.allowedTiers.map((tier) => (
                            <Chip key={tier} size="sm" color="primary" variant="flat" className="h-5 text-[10px]">
                              {tier}
                            </Chip>
                          ))
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Created {new Date(tok.createdAt).toLocaleDateString()}
                        {tok.lastUsedAt ? ` · Last used ${new Date(tok.lastUsedAt).toLocaleString()}` : ' · Never used'}
                      </p>
                    </div>
                    {!tok.revoked && (
                      <Tooltip content="Revoke Token">
                        <Button
                          isIconOnly
                          size="sm"
                          color="danger"
                          variant="light"
                          onPress={() => void handleRevoke(tok.id)}
                          aria-label={`Revoke ${tok.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {tools.length > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-300">
                  Available Tools ({tools.length})
                </h4>
                <span className="text-[10px] text-slate-400">
                  Click a tool to exclude it from the next created token
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {tools.map((tool) => {
                  const isExcluded = disabledTools.includes(tool.name);
                  const tierEnabled = selectedTiers.includes(tool.tier);
                  return (
                    <button
                      type="button"
                      key={tool.name}
                      onClick={() => toggleDisabledTool(tool.name)}
                      className={`text-left p-2.5 rounded-lg border transition-colors ${
                        isExcluded
                          ? 'bg-danger/10 border-danger/30 opacity-60'
                          : tierEnabled
                          ? 'bg-white/[0.04] border-white/15 hover:bg-white/[0.07]'
                          : 'bg-white/[0.01] border-white/5 opacity-55 hover:opacity-80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-mono text-white ${isExcluded ? 'line-through' : ''}`}>
                          {tool.name}
                        </span>
                        <div className="flex items-center gap-1">
                          {isExcluded && (
                            <Chip size="sm" color="danger" variant="flat" className="h-4 text-[10px]">
                              off
                            </Chip>
                          )}
                          <Chip size="sm" color={tierColor(tool.tier)} variant="flat" className="h-4 text-[10px]">
                            {tool.tier}
                          </Chip>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{tool.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
};
