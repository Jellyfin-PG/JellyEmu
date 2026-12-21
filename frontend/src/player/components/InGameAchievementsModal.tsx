import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  Button,
  Progress,
  Chip
} from '@heroui/react';
import { Trophy, Unlock, CheckCircle2, ExternalLink, Search, AlertCircle } from 'lucide-react';
import { PlayerBridge } from '../services/playerBridge';
import {
  PlayerAchievementsState,
  RetroAchievementsService
} from '../services/retroAchievementsService';

interface InGameAchievementsModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export const InGameAchievementsModal: React.FC<InGameAchievementsModalProps> = ({
  isOpen,
  onOpenChange
}) => {
  const [state, setState] = useState<PlayerAchievementsState>(() => RetroAchievementsService.getState());
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [search, setSearch] = useState('');
  const [unlockingId, setUnlockingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return RetroAchievementsService.subscribe(setState);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...state.achievements]
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
      .filter((a) => {
        if (filter === 'unlocked' && !a.unlocked) return false;
        if (filter === 'locked' && a.unlocked) return false;
        if (!q) return true;
        return (
          a.title.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q)
        );
      });
  }, [state.achievements, filter, search]);

  const totalPoints = useMemo(
    () => state.achievements.reduce((acc, a) => acc + (a.points || 0), 0),
    [state.achievements]
  );
  const earnedPoints = useMemo(
    () => state.achievements.filter((a) => a.unlocked).reduce((acc, a) => acc + (a.points || 0), 0),
    [state.achievements]
  );

  const handleManualUnlock = async (id: number) => {
    setErrorMsg(null);
    setUnlockingId(id);
    try {
      const res = await PlayerBridge.unlockRetroAchievement(id);
      if (!res.success) {
        setErrorMsg(res.error || 'Failed to unlock achievement.');
      }
    } finally {
      setUnlockingId(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="2xl"
      placement="center"
      scrollBehavior="inside"
      backdrop="blur"
      classNames={{
        base: 'bg-[#121216] border border-white/15 text-white rounded-2xl w-[calc(100vw-1rem)] sm:w-full max-w-2xl mx-2 sm:mx-auto max-h-[85dvh]',
        header: 'border-b border-white/10 px-4 py-3 sm:px-6 sm:py-4',
        body: 'p-4 sm:p-6'
      }}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Trophy className="w-4 h-4 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {state.gameName || 'Achievements'}
                  </div>
                  <div className="text-[11px] text-neutral-400 flex items-center gap-2">
                    <span>
                      {state.numUnlocked} / {state.numTotal} Unlocked ({state.progressPercent}%)
                    </span>
                    <span>•</span>
                    <span>
                      {earnedPoints} / {totalPoints} pts
                    </span>
                    {!state.isLibretroCore && (
                      <>
                        <span>•</span>
                        <span className={state.liveUnlocks ? 'text-emerald-300/90' : 'text-amber-300/90'}>
                          {state.liveUnlocks ? 'Live unlocks (Casual)' : 'List only'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              {state.raGameUrl && (
                <a
                  href={state.raGameUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open on RetroAchievements"
                  aria-label="Open on RetroAchievements"
                  className="mr-8 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 hover:text-white transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </ModalHeader>

            <ModalBody className="space-y-4">
              <Progress
                value={state.progressPercent}
                color="warning"
                size="sm"
                aria-label="RetroAchievements Progress"
                classNames={{
                  track: 'bg-white/10',
                  indicator: 'bg-gradient-to-r from-amber-500 to-yellow-400'
                }}
              />

              {(state.richPresence || Boolean(state.localLeaderboards?.length) || Boolean(state.serverLeaderboards?.length)) && (
                <section className="space-y-2 text-xs text-neutral-300" aria-label="Local game activity">
                  {state.richPresence && <p>{state.richPresence}</p>}
                  {Boolean(state.localLeaderboards?.length) && (
                    <>
                      <p className="font-semibold">Leaderboards (current session)</p>
                      {state.localLeaderboardError ? <p>Results unavailable for this session.</p> :
                        state.localLeaderboards?.filter(board => board.status).map(board => (
                          <p key={board.id}>{board.title}: {board.status === 'finished' ? board.value : board.status}</p>
                        ))}
                    </>
                  )}
                  {Boolean(state.serverLeaderboards?.length) && (
                    <div className="space-y-2 pt-1">
                      <p className="font-semibold text-amber-300">Jellyfin Server Leaderboards</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {state.serverLeaderboards?.map((board) => (
                          <div key={board.leaderboardId} className="p-2.5 rounded-lg bg-white/[0.03] border border-white/10 space-y-1.5">
                            <div className="font-semibold text-white truncate">{board.title}</div>
                            <div className="space-y-1">
                              {board.entries.slice(0, 5).map((entry) => (
                                <div key={`${board.leaderboardId}-${entry.userId}`} className="flex items-center justify-between gap-2 text-[11px]">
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
                    </div>
                  )}
                </section>
              )}

              {state.hardcoreUnavailable && (
                <div role="status" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
                  Hardcore unlocks are not enabled for this core. To earn Casual achievements, turn off
                  Hardcore in JellyEmu Client Settings, then relaunch the game.
                </div>
              )}

              {state.requiresAuth && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    Link your RetroAchievements username and Web API key in JellyEmu Client Settings to view progress and unlock achievements.
                  </span>
                </div>
              )}

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-danger-500/15 border border-danger-500/30 text-danger-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-danger-400" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {!state.requiresAuth && (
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
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
                {filtered.length === 0 ? (
                  <div className="text-center py-8 text-xs text-neutral-400">
                    {state.requiresAuth
                      ? 'RetroAchievements credentials required.'
                      : 'No achievements match your current filter.'}
                  </div>
                ) : (
                  filtered.map((ach) => (
                    <div
                      key={ach.id}
                      className={`p-3 rounded-xl border flex items-center gap-3 transition-colors ${
                        ach.unlocked
                          ? 'bg-emerald-500/5 border-emerald-500/20'
                          : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-black/40 border border-white/10 shrink-0 relative">
                        {ach.badgeUrl ? (
                          <img
                            src={ach.badgeUrl}
                            alt={ach.title}
                            className={`w-full h-full object-cover ${ach.unlocked ? '' : 'grayscale opacity-50'}`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Trophy className={`w-5 h-5 ${ach.unlocked ? 'text-amber-400' : 'text-neutral-600'}`} />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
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
                          {!ach.unlocked && ach.awardSubmission && (
                            <span className={ach.awardSubmission === 'pending' ? 'text-[10px] text-amber-300' : 'text-[10px] text-danger-400'}>
                              {ach.awardSubmission === 'pending' ? 'Earned · awaiting sync' : 'RetroAchievements rejected award'}
                            </span>
                          )}
                          {ach.unlockedHardcore && (
                            <Chip
                              size="sm"
                              variant="flat"
                              className="h-4 text-[10px] bg-amber-400/20 text-amber-200"
                            >
                              Hardcore
                            </Chip>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-400 leading-snug">
                          {ach.description}
                        </p>
                        {!ach.unlocked && ach.progress && ach.progress.max > 0 && (
                          <div className="pt-1 space-y-0.5">
                            <div className="flex justify-between text-[10px] text-neutral-400">
                              <span>Progress</span>
                              <span>
                                {ach.progress.current} / {ach.progress.max}
                              </span>
                            </div>
                            <Progress
                              value={Math.min(100, Math.round((ach.progress.current / ach.progress.max) * 100))}
                              size="sm"
                              color="warning"
                              aria-label={`${ach.title} progress`}
                              classNames={{ track: 'bg-white/10 h-1', indicator: 'bg-amber-400' }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="shrink-0">
                        {ach.unlocked ? (
                          <div className="flex items-center gap-1 text-emerald-400 text-xs font-medium px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Unlocked</span>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="flat"
                            color="warning"
                            isLoading={unlockingId === ach.id}
                            onPress={() => handleManualUnlock(ach.id)}
                            startContent={unlockingId === ach.id ? undefined : <Unlock className="w-3.5 h-3.5" />}
                            className="h-7 text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/30"
                          >
                            Unlock
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </ModalBody>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
