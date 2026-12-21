import React, { useEffect, useMemo, useState } from 'react';
import { Button, Chip, Progress, Spinner } from '@heroui/react';
import { CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Lock, Medal, Search, Settings, Trophy } from 'lucide-react';
import { injectionService } from '../services/injectionService';
import { GameLeaderboard, RetroAchievementsListResponse } from '../../types/injection';

interface GameDetailAchievementsProps {
  itemId: string;
  raGameId: string;
}

const INITIAL_VISIBLE_COUNT = 9;

export const GameDetailAchievements: React.FC<GameDetailAchievementsProps> = ({
  itemId,
  raGameId
}) => {
  const [data, setData] = useState<RetroAchievementsListResponse | null>(null);
  const [leaderboards, setLeaderboards] = useState<GameLeaderboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'achievements' | 'leaderboards'>('achievements');
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const userId = injectionService.getCurrentUserId();
    if (!userId || !itemId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    Promise.all([
      injectionService.getRetroAchievementsList(itemId, userId),
      injectionService.getGameLeaderboards(itemId)
    ]).then(([res, boards]) => {
      if (!cancelled) {
        setData(res);
        setLeaderboards(boards);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [itemId, raGameId]);

  const achievements = data?.achievements || [];
  const isConnected = Boolean(data && !data.requiresAuth);

  const totalPoints = useMemo(
    () => achievements.reduce((sum, a) => sum + (a.points || 0), 0),
    [achievements]
  );

  const earnedPoints = useMemo(
    () => achievements.reduce((sum, a) => sum + (a.unlocked ? (a.points || 0) : 0), 0),
    [achievements]
  );

  const hardcoreCount = useMemo(
    () => achievements.filter((a) => a.unlockedHardcore).length,
    [achievements]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return achievements.filter((a) => {
      if (filter === 'unlocked' && !a.unlocked) return false;
      if (filter === 'locked' && a.unlocked) return false;
      if (q && !a.title.toLowerCase().includes(q) && !a.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [achievements, filter, search]);

  const visibleItems = expanded ? filtered : filtered.slice(0, INITIAL_VISIBLE_COUNT);
  const hasMore = filtered.length > INITIAL_VISIBLE_COUNT;
  const raUrl = data?.raGameUrl || `https://retroachievements.org/game/${encodeURIComponent(raGameId)}`;

  const openRaSettings = () => {
    const userId = injectionService.getCurrentUserId();
    const userParam = userId ? `userId=${encodeURIComponent(userId)}&` : '';
    window.location.hash = `#/jellyemu-settings?${userParam}tab=ra`;
  };

  if (!loading && data && !data.hasAchievements && !data.requiresAuth) {
    return null;
  }

  return (
    <div className="detailSection je-ra-detail-section my-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 text-amber-400" />
          </div>
          <h2 className="sectionTitle sectionTitle-cards m-0 p-0 text-lg font-semibold text-white">
            RetroAchievements
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('achievements')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'achievements'
                  ? 'bg-amber-500 text-black font-semibold'
                  : 'text-neutral-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Achievements</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('leaderboards')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'leaderboards'
                  ? 'bg-amber-500 text-black font-semibold'
                  : 'text-neutral-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Medal className="w-3.5 h-3.5" />
              <span>Leaderboards{leaderboards.length > 0 ? ` (${leaderboards.length})` : ''}</span>
            </button>
          </div>

          <a
            href={raUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="View on RetroAchievements"
            aria-label="View on RetroAchievements"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 hover:text-white transition-colors shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {loading ? (
        <div className="p-6 rounded-xl bg-white/[0.03] border border-white/10 flex items-center gap-3 text-xs text-neutral-400">
          <Spinner size="sm" color="warning" />
          <span>Loading RetroAchievements...</span>
        </div>
      ) : activeTab === 'leaderboards' ? (
        <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
          {leaderboards.length === 0 ? (
            <p className="text-xs text-neutral-400 m-0">
              No server leaderboard scores recorded for this game yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {leaderboards.map((board) => (
                <div key={board.leaderboardId} className="p-3 rounded-xl bg-black/25 border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{board.title}</span>
                    <span className="text-[10px] text-neutral-400 shrink-0">
                      {board.lowerIsBetter ? 'Lowest wins' : 'Highest wins'}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {board.entries.slice(0, 10).map((entry) => (
                      <div key={`${board.leaderboardId}-${entry.userId}`} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-neutral-300 truncate">
                          <span className="text-amber-400 font-semibold mr-1.5">#{entry.rank}</span>
                          {entry.username}
                        </span>
                        <span className="font-mono text-white shrink-0">{entry.formattedScore}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : data?.requiresAuth ? (
        <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-medium text-white">
              Connect your RetroAchievements account
            </div>
            <p className="text-xs text-neutral-400">
              Sign in with your RetroAchievements username and Web API key in JellyEmu Settings to view this game&apos;s achievement list and track your unlock stats.
            </p>
          </div>
          <Button
            size="sm"
            color="warning"
            variant="flat"
            onPress={openRaSettings}
            startContent={<Settings className="w-3.5 h-3.5" />}
            className="shrink-0 font-semibold"
          >
            Connect Account
          </Button>
        </div>
      ) : isConnected && data ? (
        <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-4">
          {/* Stats summary bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 text-neutral-300">
                <span>
                  <strong className="text-white">{data.numUnlocked}</strong> / {data.numTotal} Unlocked
                </span>
                <span className="text-white/25">•</span>
                <span>
                  <strong className="text-amber-300">{earnedPoints}</strong> / {totalPoints} pts
                </span>
                {hardcoreCount > 0 && (
                  <>
                    <span className="text-white/25">•</span>
                    <span className="text-amber-400 font-medium">
                      {hardcoreCount} Hardcore
                    </span>
                  </>
                )}
              </div>
              <span className="text-xs font-semibold text-amber-300">{data.progressPercent}%</span>
            </div>

            <Progress
              value={data.progressPercent}
              color="warning"
              size="sm"
              aria-label="RetroAchievements Progress"
              classNames={{
                track: 'bg-white/10',
                indicator: 'bg-gradient-to-r from-amber-500 to-yellow-400'
              }}
            />
          </div>

          {/* Filter & Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(['all', 'unlocked', 'locked'] as const).map((tab) => (
                <Button
                  key={tab}
                  size="sm"
                  variant={filter === tab ? 'solid' : 'flat'}
                  color={filter === tab ? 'warning' : 'default'}
                  onPress={() => setFilter(tab)}
                  className={`h-7 text-xs capitalize ${
                    filter === tab
                      ? 'text-black font-semibold'
                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  {tab}
                </Button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter achievements..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-amber-400/50"
              />
            </div>
          </div>

          {/* Achievement Grid */}
          {filtered.length === 0 ? (
            <div className="text-center py-6 text-xs text-neutral-400">
              No achievements match your current filter.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {visibleItems.map((ach) => (
                  <div
                    key={ach.id}
                    className={`p-3 rounded-xl border flex items-start gap-3 transition-colors ${
                      ach.unlocked
                        ? 'bg-emerald-500/5 border-emerald-500/25'
                        : 'bg-black/25 border-white/10'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-black/50 border border-white/10 shrink-0">
                      {ach.badgeUrl ? (
                        <img
                          src={ach.badgeUrl}
                          alt={ach.title}
                          loading="lazy"
                          className={`w-full h-full object-cover ${ach.unlocked ? '' : 'grayscale opacity-50'}`}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Trophy className={`w-5 h-5 ${ach.unlocked ? 'text-amber-400' : 'text-neutral-600'}`} />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-white truncate">
                          {ach.title}
                        </span>
                        <Chip
                          size="sm"
                          variant="flat"
                          className="h-4 text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/20"
                        >
                          {ach.points} pts
                        </Chip>
                        {ach.unlockedHardcore && (
                          <Chip
                            size="sm"
                            variant="flat"
                            className="h-4 text-[10px] bg-amber-400/20 text-amber-200 border border-amber-400/30"
                          >
                            Hardcore
                          </Chip>
                        )}
                      </div>

                      {ach.description && (
                        <p className="text-[11px] text-neutral-400 leading-snug line-clamp-2">
                          {ach.description}
                        </p>
                      )}

                      <div className="flex items-center gap-1 text-[10px]">
                        {ach.unlocked ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3 h-3" />
                            {ach.dateEarnedHardcore || ach.dateEarned
                              ? `Unlocked ${new Date((ach.dateEarnedHardcore || ach.dateEarned)!).toLocaleDateString()}`
                              : 'Unlocked'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-neutral-500">
                            <Lock className="w-3 h-3" />
                            Locked
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {hasMore && (
                <div className="flex justify-center pt-1">
                  <Button
                    size="sm"
                    variant="flat"
                    onPress={() => setExpanded((prev) => !prev)}
                    endContent={expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    className="bg-white/5 hover:bg-white/10 text-neutral-200 text-xs font-medium"
                  >
                    {expanded ? 'Show Less' : `Show All (${filtered.length})`}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
};
