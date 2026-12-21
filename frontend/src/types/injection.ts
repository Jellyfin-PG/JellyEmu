export interface SaveStateEntry {
  itemId: string;
  gameName?: string;
  itemName?: string;
  platform?: string;
  region?: string;
  disc?: string;
  slot: number;
  lastModified?: string;
  sizeBytes?: number;
  hasArt?: boolean;
  hasScreenshot?: boolean;
  screenshotUrl?: string;
  downloadUrl?: string;
}

export interface SramSaveEntry {
  itemId: string;
  gameName?: string;
  itemName?: string;
  platform?: string;
  region?: string;
  lastModified?: string;
  sizeBytes?: number;
  hasArt?: boolean;
  filename?: string;
  downloadUrl?: string;
}

export interface CardMeta {
  tags?: string[];
  communityRating?: number | null;
  providerIds?: Record<string, string>;
}

export interface GameDetailsContext {
  itemId: string;
  itemName: string;
  platformTag?: string;
  tags: string[];
  providerIds: Record<string, string>;
  timeToBeat?: {
    main?: string;
    extras?: string;
    completionist?: string;
  };
}

export interface SettingOption {
  id: string | number;
  label: string;
}

export interface SettingOptionsData {
  shaders?: SettingOption[];
  scaling?: SettingOption[];
  rotation?: SettingOption[];
  fastForwardRates?: SettingOption[];
  slowMotionRates?: SettingOption[];
  volume?: SettingOption[];
  mute?: SettingOption[];
  fps?: SettingOption[];
  autosave?: SettingOption[];
  haptics?: SettingOption[];
  virtualGamepad?: SettingOption[];
  virtualGamepadLefty?: SettingOption[];
}

export interface GlobalUserPreferences {
  shader?: string;
  scale?: string;
  videoRotation?: string;
  volume?: string;
  mute?: string;
  showFps?: string;
  showDebugOverlay?: string;
  ffrate?: string;
  smrate?: string;
  autosave?: string;
  haptics?: string;
  virtualGamepad?: string;
  virtualGamepadLefty?: string;
  avatarPreset?: string;
  avatarBorder?: string;
}

export interface SystemUserPreferences {
  core?: string;
}

export interface RetroAchievementsPreferences {
  username?: string;
  token?: string;
  password?: string;
}

export interface SystemCoreInfo {
  id: string;
  name: string;
}

export interface SystemInfo {
  name: string;
  cores: SystemCoreInfo[];
  defaultCore?: string;
}

export interface RetroAchievementsProgress {
  error?: string;
  numUnlocked?: number;
  numTotal?: number;
  progressPercent?: number;
  raGameUrl?: string;
  gameTitle?: string;
}

export interface RetroAchievementItem {
  id: number;
  title: string;
  description: string;
  points: number;
  badgeName?: string | null;
  badgeUrl?: string | null;
  unlocked: boolean;
  unlockedHardcore?: boolean;
  dateEarned?: string | null;
  dateEarnedHardcore?: string | null;
  displayOrder?: number;
  type?: string | null;
}

export interface RetroAchievementsListResponse {
  hasAchievements: boolean;
  requiresAuth?: boolean;
  gameId?: string | null;
  gameName?: string;
  raGameUrl?: string;
  numUnlocked: number;
  numTotal: number;
  progressPercent: number;
  achievements: RetroAchievementItem[];
  error?: string;
}

export interface GameLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  score: number;
  formattedScore: string;
  core?: string;
  updatedAt?: string;
}

export interface GameLeaderboard {
  leaderboardId: number;
  title: string;
  format: string;
  lowerIsBetter: boolean;
  entries: GameLeaderboardEntry[];
}

export interface RetroAchievementsAwardItem {
  awardType: string;
  isMastery: boolean;
  title: string;
  consoleName: string;
  awardedAt?: string | null;
  imageUrl?: string | null;
}

export interface RetroAchievementsRecentItem {
  id: number;
  title: string;
  description: string;
  points: number;
  gameTitle: string;
  dateAwarded?: string | null;
  hardcoreAchieved?: boolean;
  badgeUrl?: string | null;
}

export interface RetroAchievementsProfileResponse {
  connected: boolean;
  username?: string;
  profileUrl?: string;
  userPicUrl?: string | null;
  motto?: string;
  memberSince?: string | null;
  totalPoints?: number;
  totalSoftcorePoints?: number;
  totalTruePoints?: number;
  rank?: number;
  totalRanked?: number;
  masteryCount?: number;
  completedCount?: number;
  totalAwards?: number;
  awards?: RetroAchievementsAwardItem[];
  recentAchievements?: RetroAchievementsRecentItem[];
}

export interface GameGuideData {
  manualUrl?: string | null;
  mapUrl?: string | null;
  guideUrl?: string | null;
  videoUrl?: string | null;
}
