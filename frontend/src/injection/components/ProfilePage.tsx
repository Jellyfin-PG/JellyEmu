import React, { useEffect, useState } from 'react';
import { Button, Card, CardBody, Chip, Spinner } from '@heroui/react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Award,
  Check,
  Clock,
  ExternalLink,
  Gamepad2,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  Trophy,
  User
} from 'lucide-react';
import {
  AVATAR_BORDERS,
  AVATAR_PRESETS,
  AvatarPreset,
  getAvatarBorder,
  getAvatarPreset,
  loadRemoteCosmeticsCatalog
} from '../../shared/avatarCatalog';
import { jellyfinApi } from '../../shared/apiClient';
import {
  getCurrentAppearance,
  saveCachedAppearance
} from '../services/avatarDecorator';
import { injectionService } from '../services/injectionService';

async function syncJellyfinPrimaryImage(userId: string, preset: AvatarPreset): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(userId)) return;
  try {
    const url = jellyfinApi.getApiUrl(`Users/${encodeURIComponent(userId)}/Images/Primary`);
    if (preset.id === 'default' || !preset.svg) {
      await fetch(url, {
        method: 'DELETE',
        headers: { ...jellyfinApi.getAuthHeaders() }
      });
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const hexColors = preset.bg.match(/#[0-9a-fA-F]{3,8}/g);
    if (hexColors && hexColors.length >= 2) {
      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, hexColors[0]);
      grad.addColorStop(1, hexColors[hexColors.length - 1]);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = hexColors?.[0] || '#18181b';
    }
    ctx.fillRect(0, 0, 256, 256);

    const sizedSvg = preset.svg.replace('<svg ', '<svg width="256" height="256" ');
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sizedSvg)}`;

    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 23, 23, 210, 210);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = svgDataUrl;
    });

    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    if (!base64) return;

    await fetch(url, {
      method: 'POST',
      headers: {
        ...jellyfinApi.getAuthHeaders(),
        'Content-Type': 'image/png'
      },
      body: base64
    });
  } catch {
    // Non-fatal if user lacks profile image permissions
  }
}
import { RetroAchievementsProfileResponse } from '../../types/injection';

function formatTotalPlaytime(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  return days === 1 ? '1d ago' : `${days}d ago`;
}

interface RecentGameItem {
  itemId: string;
  itemName: string;
  seconds: number;
  lastPlayedUtc?: string | null;
  platform?: string;
  hasArt?: boolean;
}

export const ProfilePage: React.FC = () => {
  const [userId] = useState<string>(() => injectionService.getCurrentUserId() || '');
  const [avatarPreset, setAvatarPreset] = useState<string>(() => getCurrentAppearance().avatarPreset);
  const [avatarBorder, setAvatarBorder] = useState<string>(() => getCurrentAppearance().avatarBorder);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [raProfile, setRaProfile] = useState<RetroAchievementsProfileResponse | null>(null);
  const [playtimeSec, setPlaytimeSec] = useState<number>(0);
  const [gamesPlayed, setGamesPlayed] = useState<number>(0);
  const [recentGames, setRecentGames] = useState<RecentGameItem[]>([]);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [, setCatalogRev] = useState(0);

  const handleRefreshCatalog = async () => {
    setRefreshingCatalog(true);
    try {
      await loadRemoteCosmeticsCatalog(jellyfinApi.getApiUrl('jellyemu/avatars/catalog'), true);
      setCatalogRev((v) => v + 1);
    } finally {
      setRefreshingCatalog(false);
    }
  };

  useEffect(() => {
    void loadRemoteCosmeticsCatalog(jellyfinApi.getApiUrl('jellyemu/avatars/catalog')).then((changed) => {
      if (changed) setCatalogRev((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);

    Promise.all([
      injectionService.getScopedPrefs(userId, 'global'),
      injectionService.getRetroAchievementsProfile(userId),
      fetch(
        (window as any).ApiClient?.getUrl?.(`jellyemu/playtime/${encodeURIComponent(userId)}`) || `/jellyemu/playtime/${encodeURIComponent(userId)}`,
        { headers: injectionService.getAuthHeaders() }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    ]).then(([prefs, ra, pt]) => {
      if (cancelled) return;
      if (prefs) {
        if (typeof prefs.avatarPreset === 'string') setAvatarPreset(prefs.avatarPreset);
        if (typeof prefs.avatarBorder === 'string') setAvatarBorder(prefs.avatarBorder);
      }
      setRaProfile(ra);
      if (pt && typeof pt.totalSeconds === 'number') {
        setPlaytimeSec(pt.totalSeconds);
      }
      if (pt && Array.isArray(pt.games)) {
        setGamesPlayed(pt.games.length);
        setRecentGames(pt.games.slice(0, 6));
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleSave = async () => {
    if (!userId) return;
    setSaving(true);
    setSaved(false);
    try {
      const existing = (await injectionService.getScopedPrefs(userId, 'global')) || {};
      const ok = await injectionService.saveScopedPrefs(userId, 'global', {
        ...existing,
        avatarPreset,
        avatarBorder
      });
      if (ok) {
        saveCachedAppearance(userId, { avatarPreset, avatarBorder });
        void syncJellyfinPrimaryImage(userId, getAvatarPreset(avatarPreset));
        window.dispatchEvent(
          new CustomEvent('jellyemu:profile-updated', {
            detail: { avatarPreset, avatarBorder }
          })
        );
        setSaved(true);
        injectionService.toast('JellyEmu Profile saved!');
        setTimeout(() => setSaved(false), 2500);
      } else {
        injectionService.toast('Failed to save profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  const selectedPresetObj = getAvatarPreset(avatarPreset);
  const selectedBorderObj = getAvatarBorder(avatarBorder);
  const borderClass = avatarBorder && avatarBorder !== 'none' ? `je-avatar-border-${avatarBorder}` : '';

  return (
    <div className="dark text-foreground min-h-screen w-full px-4 sm:px-6 lg:px-8 py-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <Button
            isIconOnly
            variant="flat"
            onPress={() => window.history.back()}
            aria-label="Back"
            className="w-10 h-10 min-w-10 rounded-xl bg-white/10 text-white hover:bg-white/20 border border-white/15 shadow-md shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <motion.div
            initial={{ scale: 0.8, rotate: -10 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
            className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white shadow-md shrink-0"
          >
            <User className="w-5 h-5" />
          </motion.div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
              JellyEmu Profile
            </h1>
            <p className="hidden sm:block text-xs sm:text-sm text-default-400">
              Customize your JellyEmu profile and view your game stats.
            </p>
          </div>
        </div>

        <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.96 }}>
          <Button
            isIconOnly
            color={saved ? 'success' : 'primary'}
            variant="shadow"
            isLoading={saving}
            onPress={handleSave}
            title={saved ? 'Saved' : 'Save Profile'}
            aria-label={saved ? 'Saved' : 'Save Profile'}
            className="w-10 h-10 min-w-10 rounded-xl cursor-pointer"
          >
            {!saving && (saved ? <Check className="w-5 h-5" /> : <Save className="w-5 h-5" />)}
          </Button>
        </motion.div>
      </div>

      {/* Top Overview: Live Avatar Preview + Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
          <CardBody className="p-6 flex flex-col items-center text-center gap-4">
            <div
              className={`relative w-24 h-24 rounded-full flex items-center justify-center bg-neutral-800 ${borderClass}`}
              style={
                selectedPresetObj.id !== 'default'
                  ? { background: selectedPresetObj.bg }
                  : undefined
              }
            >
              {selectedPresetObj.id !== 'default' ? (
                <div
                  className="w-[82%] h-[82%] flex items-center justify-center"
                  dangerouslySetInnerHTML={{ __html: selectedPresetObj.svg }}
                />
              ) : (
                <User className="w-10 h-10 text-neutral-400" />
              )}
              {selectedBorderObj.id !== 'none' && selectedBorderObj.svg && (
                <div
                  className="je-avatar-frame"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: selectedBorderObj.svg }}
                />
              )}
            </div>

            <div>
              <div className="text-base font-bold text-white">
                {raProfile?.connected && raProfile.username ? raProfile.username : 'Jellyfin Player'}
              </div>
              <div className="text-xs text-neutral-400 mt-0.5">
                Applies to your Jellyfin header avatar &amp; profile
              </div>
            </div>

            <div className="w-full grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-xs">
              <div className="p-2.5 rounded-xl bg-black/30 border border-white/10">
                <div className="text-neutral-400 flex items-center justify-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Playtime</span>
                </div>
                <div className="text-sm font-bold text-white mt-0.5">
                  {formatTotalPlaytime(playtimeSec)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/30 border border-white/10">
                <div className="text-neutral-400 flex items-center justify-center gap-1">
                  <Gamepad2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Games</span>
                </div>
                <div className="text-sm font-bold text-white mt-0.5">{gamesPlayed}</div>
              </div>
            </div>
          </CardBody>
        </Card>

        {/* RetroAchievements Account Summary */}
        <Card className="lg:col-span-2 bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
          <CardBody className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                RetroAchievements Stats
              </h2>
              {raProfile?.connected && raProfile.profileUrl && (
                <a
                  href={raProfile.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open RetroAchievements Profile"
                  aria-label="Open RetroAchievements Profile"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 hover:text-white transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {loading ? (
              <div className="py-8 flex items-center gap-3 text-xs text-neutral-400">
                <Spinner size="sm" color="warning" />
                <span>Loading RetroAchievements profile...</span>
              </div>
            ) : !raProfile?.connected ? (
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-white">
                    RetroAchievements Not Connected
                  </div>
                  <p className="text-xs text-neutral-400">
                    Connect your RetroAchievements account in JellyEmu Settings to display your total points, global rank, and mastery awards here.
                  </p>
                </div>
                <Button
                  size="sm"
                  color="warning"
                  variant="flat"
                  onPress={() => {
                    window.location.hash = `#/jellyemu-settings?${userId ? `userId=${encodeURIComponent(userId)}&` : ''}tab=ra`;
                  }}
                  startContent={<Settings className="w-3.5 h-3.5" />}
                  className="shrink-0 font-semibold"
                >
                  Connect Account
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {raProfile.motto && (
                  <p className="text-xs italic text-neutral-400">&ldquo;{raProfile.motto}&rdquo;</p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                    <div className="text-[11px] text-neutral-400">Points</div>
                    <div className="text-lg font-bold text-amber-300">
                      {(raProfile.totalSoftcorePoints ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                    <div className="text-[11px] text-neutral-400">True Points</div>
                    <div className="text-lg font-bold text-sky-300">
                      {(raProfile.totalTruePoints ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                    <div className="text-[11px] text-neutral-400">Awards</div>
                    <div className="text-lg font-bold text-emerald-300">
                      {raProfile.totalAwards ?? 0}
                    </div>
                  </div>
                </div>
                {Boolean(raProfile.rank && raProfile.rank > 0) && (
                  <div className="text-xs text-neutral-300">
                    Global Rank:{' '}
                    <strong className="text-white">#{raProfile.rank?.toLocaleString()}</strong>
                    {raProfile.totalRanked ? ` / ${raProfile.totalRanked.toLocaleString()}` : ''}
                    {raProfile.masteryCount ? ` • ${raProfile.masteryCount} Mastered` : ''}
                    {raProfile.completedCount ? ` • ${raProfile.completedCount} Completed` : ''}
                  </div>
                )}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Recently Played Games (Current User Only) */}
      <Card className="bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
        <CardBody className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-cyan-400" />
            Recently Played
          </h2>
          {recentGames.length === 0 ? (
            <p className="text-xs text-neutral-400 py-4 text-center">
              No recently played games yet. Launch a game to start tracking your history.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {recentGames.map((g) => {
                const rel = formatRelativeTime(g.lastPlayedUtc);
                const artUrl = g.hasArt
                  ? jellyfinApi.getApiUrl(`Items/${g.itemId}/Images/Primary?maxWidth=120&quality=85`)
                  : '';
                return (
                  <a
                    key={g.itemId}
                    href={`#/details?id=${encodeURIComponent(g.itemId)}`}
                    className="p-2.5 rounded-xl bg-black/30 border border-white/10 hover:bg-white/5 hover:border-white/20 transition-all flex items-center gap-3 no-underline"
                  >
                    {artUrl ? (
                      <img
                        src={artUrl}
                        alt={g.itemName}
                        className="w-11 h-14 rounded-lg object-cover border border-white/10 shrink-0 bg-neutral-900"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-11 h-14 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                        <Gamepad2 className="w-5 h-5 text-neutral-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate" title={g.itemName}>
                        {g.itemName}
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {g.platform ? `${g.platform} • ` : ''}
                        {formatTotalPlaytime(g.seconds)}
                        {rel ? ` • ${rel}` : ''}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Avatar & Frame Selectors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
          <CardBody className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                Avatar
              </h2>
              <Button
                isIconOnly
                size="sm"
                variant="flat"
                isDisabled={refreshingCatalog}
                onPress={handleRefreshCatalog}
                title="Refresh Avatars"
                aria-label="Refresh Avatars"
                className="w-8 h-8 min-w-8 rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingCatalog ? 'animate-spin' : ''}`} />
              </Button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {AVATAR_PRESETS.map((preset) => {
                const selected = avatarPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAvatarPreset(preset.id)}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-2 transition-all cursor-pointer ${
                      selected
                        ? 'bg-primary/15 border-primary text-white shadow-md'
                        : 'bg-black/30 border-white/10 text-neutral-300 hover:bg-white/5'
                    }`}
                  >
                    <div
                      className="w-12 h-12 rounded-full flex items-center justify-center bg-neutral-800 border border-white/15"
                      style={preset.id !== 'default' ? { background: preset.bg } : undefined}
                    >
                      {preset.id !== 'default' ? (
                        <div
                          className="w-[82%] h-[82%] flex items-center justify-center"
                          dangerouslySetInnerHTML={{ __html: preset.svg }}
                        />
                      ) : (
                        <User className="w-5 h-5 text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-center leading-tight">
                      {preset.label}
                    </span>
                    {preset.animated && (
                      <Chip size="sm" variant="flat" className="h-4 text-[9px] bg-primary/20 text-primary">
                        Animated
                      </Chip>
                    )}
                  </button>
                );
              })}
            </div>
          </CardBody>
        </Card>

        <Card className="bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
          <CardBody className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-400" />
                Frame
              </h2>
              <Button
                isIconOnly
                size="sm"
                variant="flat"
                isDisabled={refreshingCatalog}
                onPress={handleRefreshCatalog}
                title="Refresh Frames"
                aria-label="Refresh Frames"
                className="w-8 h-8 min-w-8 rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingCatalog ? 'animate-spin' : ''}`} />
              </Button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {AVATAR_BORDERS.map((border) => {
                const selected = avatarBorder === border.id;
                const cls = border.id !== 'none' ? `je-avatar-border-${border.id}` : 'border-2 border-white/20';
                return (
                  <button
                    key={border.id}
                    type="button"
                    onClick={() => setAvatarBorder(border.id)}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-2 transition-all cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400 text-white shadow-md'
                        : 'bg-black/30 border-white/10 text-neutral-300 hover:bg-white/5'
                    }`}
                  >
                    <div className={`relative w-12 h-12 my-1.5 rounded-full bg-neutral-900 flex items-center justify-center ${cls}`}>
                      <User className="w-5 h-5 text-neutral-500" />
                      {border.id !== 'none' && border.svg && (
                        <div
                          className="je-avatar-frame"
                          aria-hidden="true"
                          dangerouslySetInnerHTML={{ __html: border.svg }}
                        />
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-center leading-tight">
                      {border.label}
                    </span>
                    {border.animated && (
                      <Chip size="sm" variant="flat" className="h-4 text-[9px] bg-amber-500/20 text-amber-300">
                        Animated
                      </Chip>
                    )}
                  </button>
                );
              })}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* RetroAchievements Awards & Recent Unlocks */}
      {raProfile?.connected && Boolean(raProfile.awards?.length) && (
        <Card className="bg-[#121216]/90 border border-white/10 shadow-2xl backdrop-blur-md">
          <CardBody className="p-5 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              Mastery &amp; Awards ({raProfile.totalAwards})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {raProfile.awards?.map((aw, idx) => (
                <div
                  key={`${aw.title}-${idx}`}
                  className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-center gap-3"
                >
                  {aw.imageUrl ? (
                    <img
                      src={aw.imageUrl}
                      alt={aw.title}
                      className="w-11 h-11 rounded-lg object-cover border border-amber-400/30 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
                      <Trophy className="w-5 h-5 text-amber-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{aw.title}</div>
                    <div className="text-[11px] text-neutral-400 truncate">
                      {aw.consoleName} • {aw.isMastery ? 'Mastered' : aw.awardType}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
};
