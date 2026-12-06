import React, { useEffect, useState } from 'react';
import {
  Button,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Slider,
  Tooltip
} from '@heroui/react';
import {
  Play,
  Pause,
  RotateCcw,
  FastForward,
  Rewind,
  Save,
  Volume2,
  VolumeX,
  Sparkles,
  Gamepad2,
  Globe,
  Camera,
  Video,
  Circle,
  Square,
  Settings,
  Sliders,
  SlidersHorizontal,
  Disc,
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronUp,
  Trophy
} from 'lucide-react';
import { PlayerBridge } from '../services/playerBridge';
import { CLIP_QUALITY_CONFIG, ClipQualityPreset } from '../services/clipRecorder';

interface PlayerBottomDockProps {
  visible: boolean;
  isMinimized: boolean;
  onToggleMinimize: () => void;
  volume: number;
  isMuted: boolean;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  isPaused: boolean;
  onTogglePause: () => void;
  isFastForward: boolean;
  onToggleFastForward: () => void;
  isSlowMotion: boolean;
  onToggleSlowMotion: () => void;
  isFullscreen: boolean;
  isM3u?: boolean;
  isPlay?: boolean;
  isPico8?: boolean;
  supportsCheats?: boolean;
  supportsSaveStates?: boolean;
  supportsSram?: boolean;
  hasAchievements?: boolean;
  itemId?: string;
  gameName?: string;
  onOpenSaves: () => void;
  onOpenSettings: () => void;
  onOpenCheats: () => void;
  onOpenAchievements: () => void;
  onOpenInputMap: () => void;
  onOpenNetplay: () => void;
  onOpenCoreOpts: () => void;
  onOpenDiscSelect: () => void;
}

export const PlayerBottomDock: React.FC<PlayerBottomDockProps> = ({
  visible,
  isMinimized,
  onToggleMinimize,
  volume,
  isMuted,
  onVolumeChange,
  onToggleMute,
  isPaused,
  onTogglePause,
  isFastForward,
  onToggleFastForward,
  isSlowMotion,
  onToggleSlowMotion,
  isFullscreen,
  isM3u = false,
  isPlay = false,
  isPico8 = false,
  supportsCheats,
  supportsSaveStates,
  supportsSram,
  hasAchievements = false,
  itemId = '',
  gameName = '',
  onOpenSaves,
  onOpenSettings,
  onOpenCheats,
  onOpenAchievements,
  onOpenInputMap,
  onOpenNetplay,
  onOpenCoreOpts,
  onOpenDiscSelect
}) => {
  const [recordOpen, setRecordOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isSavingClip, setIsSavingClip] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [clipQuality, setClipQuality] = useState<ClipQualityPreset>('balanced');

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordSeconds(Math.floor(PlayerBridge.getClipElapsedMs() / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const handleToggleRecord = async () => {
    if (isSavingClip) return;
    if (!isRecording) {
      const res = await PlayerBridge.startClipRecording(itemId, clipQuality);
      if (res.ok) {
        setRecordSeconds(0);
        setIsRecording(true);
      }
    } else {
      setIsRecording(false);
      setIsSavingClip(true);
      await PlayerBridge.stopClipRecording(itemId, gameName);
      setIsSavingClip(false);
      setRecordSeconds(0);
    }
  };

  const clipsToLibrary = Boolean(PlayerBridge.getConfig()?.clipsToLibrary);

  return (
    <>
      {/* Minimized 1-Button Restore Dock */}
      {isMinimized && (
        <div
          data-player-dock="true"
          onMouseDown={(e) => {
            if (!(e.target as HTMLElement)?.closest('input, textarea, select')) {
              e.preventDefault();
            }
          }}
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-40 transition-all duration-300 ease-in-out pointer-events-auto ${
            visible ? 'opacity-100' : 'opacity-55 hover:opacity-100'
          }`}
        >
          <Button
            isIconOnly
            size="sm"
            onPress={onToggleMinimize}
            title="Expand Controls"
            aria-label="Expand Controls"
            className="w-10 h-10 rounded-full bg-black/90 hover:bg-neutral-900 border border-white/25 text-white shadow-2xl backdrop-blur-xl transition-all cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </Button>
        </div>
      )}

      {/* Floating Bottom Dock */}
      <div
        data-player-dock="true"
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement)?.closest('input, textarea, select')) {
            e.preventDefault();
          }
        }}
        onClick={(e) => {
          const btn = (e.target as HTMLElement)?.closest('button');
          if (btn && btn.getAttribute('aria-haspopup') !== 'dialog') {
            requestAnimationFrame(() => {
              btn.blur();
              (document.querySelector<HTMLCanvasElement>('#retrokit-canvas, canvas[data-retrokit-canvas]') as HTMLElement | null)?.focus({ preventScroll: true });
            });
          }
        }}
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-40 transition-all duration-300 ease-in-out ${
          visible && !isMinimized
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-16 opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-black/90 backdrop-blur-md border border-white/10 shadow-2xl text-white">
          {/* Play / Pause Toggle */}
          <Tooltip content={isPaused ? 'Resume' : 'Pause'} placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={onTogglePause}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              {isPaused ? <Play className="w-4 h-4 text-emerald-400" /> : <Pause className="w-4 h-4" />}
            </Button>
          </Tooltip>

          {/* Restart */}
          <Tooltip content="Restart Game" placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => PlayerBridge.restart()}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
          </Tooltip>

          {!isPlay && !isPico8 && (
            <>
              {/* Separator */}
              <div className="w-[1px] h-5 bg-white/10 mx-0.5" />

              {/* Slow Motion */}
              <Tooltip content="Slow Motion" placement="top">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  onPress={onToggleSlowMotion}
                  className={`w-9 h-9 min-w-9 rounded-xl transition-colors ${
                    isSlowMotion
                      ? 'bg-white text-black hover:bg-neutral-200'
                      : 'text-neutral-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Rewind className="w-4 h-4" />
                </Button>
              </Tooltip>

              {/* Fast Forward */}
              <Tooltip content="Fast Forward" placement="top">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  onPress={onToggleFastForward}
                  className={`w-9 h-9 min-w-9 rounded-xl transition-colors ${
                    isFastForward
                      ? 'bg-white text-black hover:bg-neutral-200'
                      : 'text-neutral-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <FastForward className="w-4 h-4" />
                </Button>
              </Tooltip>
            </>
          )}

          {/* Separator */}
          <div className="w-[1px] h-5 bg-white/10 mx-0.5" />

          {/* Saves & States */}
          {(supportsSaveStates || supportsSram || (!isPlay && !isPico8)) && (
            <Tooltip content="Saves & States" placement="top">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={onOpenSaves}
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <Save className="w-4 h-4" />
              </Button>
            </Tooltip>
          )}

          {/* Volume Popover */}
          <Popover placement="top" offset={12}>
            <PopoverTrigger>
              <Button
                isIconOnly
                size="sm"
                variant="light"
                title="Audio Volume"
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-neutral-500" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="bg-neutral-900 border border-white/10 p-3 rounded-xl shadow-2xl text-white min-w-[240px]">
              <VolumeMixerPopoverContent
                volume={volume}
                isMuted={isMuted}
                onVolumeChange={onVolumeChange}
                onToggleMute={onToggleMute}
              />
            </PopoverContent>
          </Popover>

          {/* Cheats */}
          {(supportsCheats ?? (!isPlay && !isPico8)) && (
            <Tooltip content="Cheats" placement="top">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={onOpenCheats}
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <Sparkles className="w-4 h-4" />
              </Button>
            </Tooltip>
          )}

          {/* Input Mapping */}
          <Tooltip content="Input Mapping" placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              aria-label="Input Mapping"
              onPress={onOpenInputMap}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              <Gamepad2 className="w-4 h-4" />
            </Button>
          </Tooltip>


          {/* Netplay */}
          {!isPlay && !isPico8 && (
            <Tooltip content="Multiplayer Netplay" placement="top">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={onOpenNetplay}
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <Globe className="w-4 h-4" />
              </Button>
            </Tooltip>
          )}

          {/* Separator */}
          <div className="w-[1px] h-5 bg-white/10 mx-0.5" />

          {/* Screenshot */}
          <Tooltip content="Take Screenshot" placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => PlayerBridge.takeScreenshot(itemId, gameName)}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              <Camera className="w-4 h-4" />
            </Button>
          </Tooltip>

          {/* Record Gameplay Clip */}
          {PlayerBridge.isClipRecordingSupported() && (
            <Popover
              isOpen={recordOpen}
              onOpenChange={setRecordOpen}
              placement="top"
              offset={14}
              classNames={{
                content: 'bg-black/95 border border-white/15 backdrop-blur-2xl rounded-2xl p-3.5 shadow-2xl w-64'
              }}
            >
              <PopoverTrigger>
                <div>
                  <Tooltip content={isRecording ? `Recording (${formatDuration(recordSeconds)})` : 'Record Gameplay Clip'} placement="top">
                    <Button
                      isIconOnly
                      size="sm"
                      variant={isRecording ? 'flat' : 'light'}
                      onPress={() => setRecordOpen((prev) => !prev)}
                      className={`w-9 h-9 min-w-9 rounded-xl relative ${
                        isRecording
                          ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/40'
                          : 'text-neutral-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Video className="w-4 h-4" />
                      {isRecording && (
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                      )}
                    </Button>
                  </Tooltip>
                </div>
              </PopoverTrigger>
              <PopoverContent>
                <div className="w-full space-y-3" data-player-dock="true">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${isRecording ? 'bg-red-500 animate-pulse' : 'bg-neutral-500'}`} />
                      <span className="text-xs font-semibold text-white">Gameplay Clip</span>
                    </div>
                    <span className="text-xs font-mono text-neutral-300 tabular-nums">
                      {formatDuration(recordSeconds)}
                    </span>
                  </div>

                  <p className="text-[11px] text-neutral-400 leading-snug">
                    {clipsToLibrary
                      ? 'Clips stream to your Jellyfin library while you play.'
                      : 'No clips library set; stopping downloads the clip in your browser.'}
                  </p>

                  <div className="grid grid-cols-3 gap-1">
                    {(['compact', 'balanced', 'high'] as ClipQualityPreset[]).map((preset) => {
                      const active = clipQuality === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={isRecording || isSavingClip}
                          onClick={() => setClipQuality(preset)}
                          title={CLIP_QUALITY_CONFIG[preset].hint}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer border ${
                            active
                              ? 'bg-white/15 text-white border-white/30'
                              : 'bg-white/[0.03] text-neutral-400 border-white/10 hover:text-white'
                          } ${(isRecording || isSavingClip) ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          {CLIP_QUALITY_CONFIG[preset].label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-neutral-500 text-center">
                    {CLIP_QUALITY_CONFIG[clipQuality].hint}
                  </div>

                  <Button
                    size="sm"
                    fullWidth
                    isLoading={isSavingClip}
                    color={isRecording ? 'danger' : 'primary'}
                    variant="solid"
                    startContent={
                      !isSavingClip ? (
                        isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Circle className="w-3.5 h-3.5 fill-current" />
                      ) : null
                    }
                    onPress={handleToggleRecord}
                    className="font-semibold text-xs cursor-pointer"
                  >
                    {isSavingClip ? 'Saving Clip...' : isRecording ? 'Stop Recording' : 'Start Recording'}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}

          {/* RetroAchievements (Shown whenever the game has RetroAchievements, even on non-Libretro cores) */}
          {hasAchievements && (
            <Tooltip content="RetroAchievements" placement="top">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={onOpenAchievements}
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <Trophy className="w-4 h-4" />
              </Button>
            </Tooltip>
          )}

          {/* Settings */}
          <Tooltip content="Settings" placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={onOpenSettings}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              <Settings className="w-4 h-4" />
            </Button>
          </Tooltip>

          {/* Core Options */}
          {!isPlay && !isPico8 && (
            <Tooltip content="Core Options" placement="top">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={onOpenCoreOpts}
                className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <Sliders className="w-4 h-4" />
              </Button>
            </Tooltip>
          )}

          {/* Multi-Disc Selector (if m3u/j3u) */}
          {isM3u && (
            <>
              <div className="w-[1px] h-5 bg-white/10 mx-0.5" />
              <Tooltip content="Select Disc" placement="top">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  onPress={onOpenDiscSelect}
                  className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
                >
                  <Disc className="w-4 h-4" />
                </Button>
              </Tooltip>
            </>
          )}

          {/* Separator */}
          <div className="w-[1px] h-5 bg-white/10 mx-0.5" />

          {/* Fullscreen */}
          <Tooltip content={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'} placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => PlayerBridge.toggleFullscreen()}
              className="w-9 h-9 min-w-9 text-neutral-300 hover:text-white hover:bg-white/10 rounded-xl"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </Button>
          </Tooltip>

          {/* Minimize Dock */}
          <Tooltip content="Minimize Controls" placement="top">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={onToggleMinimize}
              className="w-9 h-9 min-w-9 text-neutral-400 hover:text-white hover:bg-white/10 rounded-xl"
            >
              <ChevronDown className="w-4 h-4" />
            </Button>
          </Tooltip>
        </div>
      </div>
    </>
  );
};

const EQ_CHANNELS: Array<{
  key: 'subBass' | 'bass' | 'mid' | 'presence' | 'treble';
  label: string;
  freq: string;
}> = [
  { key: 'subBass', label: 'Sub Bass', freq: '60Hz' },
  { key: 'bass', label: 'Bass', freq: '230Hz' },
  { key: 'mid', label: 'Mid', freq: '910Hz' },
  { key: 'presence', label: 'Presence', freq: '3.6kHz' },
  { key: 'treble', label: 'Treble', freq: '14kHz' }
];

const VolumeMixerPopoverContent: React.FC<{
  volume: number;
  isMuted: boolean;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
}> = ({ volume, isMuted, onVolumeChange, onToggleMute }) => {
  const [showMixer, setShowMixer] = useState(false);
  const [bands, setBands] = useState(() => PlayerBridge.getAudioEqBands());

  const handleBandChange = (key: 'subBass' | 'bass' | 'mid' | 'presence' | 'treble', val: number) => {
    const next = { ...bands, [key]: val };
    setBands(next);
    PlayerBridge.setAudioEqBand(key, val);
    const userId = PlayerBridge.getConfig()?.userId;
    if (userId) PlayerBridge.syncAudioEqToServer(userId, next);
  };

  const handleResetEq = () => {
    const zeroed = { subBass: 0, bass: 0, mid: 0, presence: 0, treble: 0 };
    PlayerBridge.resetAudioEq();
    setBands(zeroed);
    const userId = PlayerBridge.getConfig()?.userId;
    if (userId) PlayerBridge.syncAudioEqToServer(userId, zeroed);
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      <div className="flex items-center justify-between text-xs text-neutral-300 font-medium">
        <span>Audio Volume</span>
        <span>{isMuted ? 'Muted' : `${volume}%`}</span>
      </div>

      <div className="flex items-center gap-2">
        <Slider
          size="sm"
          step={1}
          maxValue={100}
          minValue={0}
          aria-label="Volume Slider"
          value={isMuted ? 0 : volume}
          onChange={(val) => onVolumeChange(val as number)}
          classNames={{
            base: 'flex-1',
            track: 'bg-white/10',
            filler: 'bg-white',
            thumb: 'bg-white shadow-md'
          }}
        />
        <Tooltip content={isMuted ? 'Unmute Audio' : 'Mute Audio'} placement="top">
          <Button
            isIconOnly
            size="sm"
            variant="flat"
            aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            onPress={onToggleMute}
            className={`w-8 h-8 min-w-8 rounded-lg border border-white/10 transition-colors ${
              isMuted
                ? 'bg-white text-black hover:bg-neutral-200'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </Button>
        </Tooltip>
        <Tooltip content="Audio Mixer" placement="top">
          <Button
            isIconOnly
            size="sm"
            variant="flat"
            aria-label="Toggle Audio Mixer"
            onPress={() => setShowMixer((prev) => !prev)}
            className={`w-8 h-8 min-w-8 rounded-lg border border-white/10 transition-colors ${
              showMixer
                ? 'bg-white text-black hover:bg-neutral-200'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </Button>
        </Tooltip>
      </div>

      {showMixer && (
        <div className="flex flex-col gap-2.5 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between text-[11px] text-neutral-400">
            <span className="font-medium text-neutral-300">Frequency Mixer</span>
            <button
              type="button"
              onClick={handleResetEq}
              className="text-[10px] text-neutral-400 hover:text-white transition-colors"
            >
              Reset
            </button>
          </div>
          {EQ_CHANNELS.map(({ key, label, freq }) => {
            const db = bands[key] ?? 0;
            return (
              <div key={key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-neutral-400">
                  <span>
                    {label} <span className="text-neutral-500">({freq})</span>
                  </span>
                  <span className="font-mono text-neutral-300">
                    {db > 0 ? `+${db}` : db} dB
                  </span>
                </div>
                <Slider
                  size="sm"
                  step={1}
                  minValue={-12}
                  maxValue={12}
                  aria-label={`${label} ${freq}`}
                  value={db}
                  onChange={(val) => handleBandChange(key, val as number)}
                  classNames={{
                    track: 'bg-white/10',
                    filler: 'bg-white',
                    thumb: 'bg-white shadow-sm'
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
