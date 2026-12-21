import React, { useState, useEffect } from 'react';
import { Card, CardBody, Input, Switch, Button, Tooltip } from '@heroui/react';
import { Folder, Camera, Video, MonitorPlay, Layers, Cpu, Edit3, ListFilter, RefreshCw } from 'lucide-react';
import { motion } from 'framer-motion';
import { PluginConfiguration } from '../../../types/config';
import { jellyfinApi } from '../../../shared/apiClient';
import { CustomSelect } from '../../../shared/CustomSelect';
import {
  getUiLanguagePreference,
  LANGUAGE_LABELS,
  setUiLanguage,
  SUPPORTED_LANGUAGES,
  useTranslation,
  type SupportedLanguage
} from '../../../shared/i18n';

interface SystemSectionProps {
  config: PluginConfiguration;
  onUpdate: <K extends keyof PluginConfiguration>(field: K, value: PluginConfiguration[K]) => void;
}

interface LibraryFolder {
  name: string;
  path: string;
  type?: string;
}

export const SystemSection: React.FC<SystemSectionProps> = ({ config, onUpdate }) => {
  const { t } = useTranslation();
  const [uiLangPref, setUiLangPref] = useState<'auto' | SupportedLanguage>(() => getUiLanguagePreference());
  const [libraryFolders, setLibraryFolders] = useState<LibraryFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState<boolean>(true);
  const [customGamesPathMode, setCustomGamesPathMode] = useState<boolean>(false);
  const [customScreenshotsMode, setCustomScreenshotsMode] = useState<boolean>(false);
  const [customClipsMode, setCustomClipsMode] = useState<boolean>(false);

  const fetchFolders = async () => {
    setLoadingFolders(true);
    const list: LibraryFolder[] = [];

    // Primary: ApiClient.getVirtualFolders()
    try {
      if ((window as any).ApiClient?.getVirtualFolders) {
        const folders = await (window as any).ApiClient.getVirtualFolders();
        (folders || []).forEach((f: any) => {
          (f.Locations || []).forEach((loc: string) => {
            list.push({
              name: f.Name,
              path: loc,
              type: f.CollectionType
            });
          });
        });
      }
    } catch (err) {
      console.warn('[JellyEmu] ApiClient.getVirtualFolders failed:', err);
    }

    // Fallback: /jellyemu/marketplace/library-folders
    if (list.length === 0) {
      try {
        const url = jellyfinApi.getApiUrl('jellyemu/marketplace/library-folders');
        const res = await fetch(url, {
          headers: {
            'Content-Type': 'application/json',
            ...jellyfinApi.getAuthHeaders()
          }
        });
        if (res.ok) {
          const folders = await res.json();
          (folders || []).forEach((f: any) => {
            (f.paths || f.Locations || []).forEach((loc: string) => {
              list.push({
                name: f.name || f.Name,
                path: loc,
                type: f.type || f.CollectionType
              });
            });
          });
        }
      } catch (err) {
        console.warn('[JellyEmu] Marketplace library-folders failed:', err);
      }
    }

    setLibraryFolders(list);
    setLoadingFolders(false);
  };

  useEffect(() => {
    fetchFolders();
  }, []);

  const currentGamesPath = config.GamesLibraryPath || '';
  const gamesPathMatchesFolder = libraryFolders.some((f) => f.path === currentGamesPath);

  // Compute screenshot options
  const screenshotOptions = libraryFolders.map((f) => {
    const sep = f.path.includes('\\') ? '\\' : '/';
    const mappedPath = `${f.path}${sep}JellyEmu`;
    return {
      name: f.name,
      path: mappedPath,
      display: `${f.name} (${mappedPath})`
    };
  });

  const currentScreenshotsPath = config.ScreenshotsFolder || '';
  const screenshotsPathMatches =
    currentScreenshotsPath === '' || screenshotOptions.some((s) => s.path === currentScreenshotsPath);

  const clipOptions = libraryFolders.map((f) => {
    const sep = f.path.includes('\\') ? '\\' : '/';
    const mappedPath = `${f.path}${sep}JellyEmuClips`;
    return {
      name: f.name,
      path: mappedPath,
      display: `${f.name} (${mappedPath})`
    };
  });

  const currentClipsPath = config.ClipsFolder || '';
  const clipsPathMatches =
    currentClipsPath === '' || clipOptions.some((c) => c.path === currentClipsPath);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <Cpu className="w-5 h-5 text-primary" />
          System, Storage & Core Runtime
        </h3>
        <p className="text-sm text-slate-400">
          Configure library paths, screenshot destination, and UI injectors.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Storage Paths from Jellyfin Virtual Folders */}
        <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
          <CardBody className="p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-white text-sm flex items-center gap-2">
                <Folder className="w-4 h-4 text-primary" />
                Library Storage Locations
              </h4>
              <Tooltip content="Refresh Jellyfin library folders">
                <Button
                  size="sm"
                  variant="light"
                  isIconOnly
                  isDisabled={loadingFolders}
                  onPress={fetchFolders}
                  aria-label="Refresh library folders"
                  className="cursor-pointer"
                >
                  <motion.div
                    whileHover={{ rotate: 90 }}
                    whileTap={{ rotate: 180, scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loadingFolders ? 'animate-spin' : ''}`} />
                  </motion.div>
                </Button>
              </Tooltip>
            </div>

            {/* Games Library Path Dropdown / Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">Games Library Destination</label>
                <button
                  type="button"
                  onClick={() => setCustomGamesPathMode(!customGamesPathMode)}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  {customGamesPathMode ? (
                    <>
                      <ListFilter className="w-3 h-3" /> Select from libraries
                    </>
                  ) : (
                    <>
                      <Edit3 className="w-3 h-3" /> Custom text path
                    </>
                  )}
                </button>
              </div>

              {!customGamesPathMode && libraryFolders.length > 0 ? (
                <CustomSelect
                  value={currentGamesPath}
                  onChange={(val) => onUpdate('GamesLibraryPath', val)}
                  placeholder="-- Select a Jellyfin Library Folder --"
                  options={[
                    { value: '', label: '-- Select a Jellyfin Library Folder --' },
                    ...libraryFolders.map((folder) => ({
                      value: folder.path,
                      label: `${folder.name} (${folder.path})`
                    })),
                    ...(currentGamesPath && !gamesPathMatchesFolder
                      ? [{ value: currentGamesPath, label: `Current: ${currentGamesPath}` }]
                      : [])
                  ]}
                  size="sm"
                />
              ) : (
                <Input
                  size="sm"
                  placeholder="e.g. D:\Games or /media/games"
                  value={config.GamesLibraryPath || ''}
                  onValueChange={(val) => onUpdate('GamesLibraryPath', val)}
                  description="Target directory for downloaded ROM files."
                  variant="bordered"
                />
              )}
              {!customGamesPathMode && (
                <p className="text-[11px] text-slate-400">
                  Target library folder where downloaded ROM files are stored.
                </p>
              )}
            </div>

            {/* Screenshots Folder Dropdown / Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">Screenshots Destination</label>
                <button
                  type="button"
                  onClick={() => setCustomScreenshotsMode(!customScreenshotsMode)}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  {customScreenshotsMode ? (
                    <>
                      <ListFilter className="w-3 h-3" /> Select from libraries
                    </>
                  ) : (
                    <>
                      <Edit3 className="w-3 h-3" /> Custom text path
                    </>
                  )}
                </button>
              </div>

              {!customScreenshotsMode && (screenshotOptions.length > 0 || currentScreenshotsPath) ? (
                <CustomSelect
                  value={currentScreenshotsPath}
                  onChange={(val) => onUpdate('ScreenshotsFolder', val)}
                  placeholder="-- Download in browser (Default) --"
                  options={[
                    { value: '', label: '-- Download in browser (Default) --' },
                    ...screenshotOptions.map((opt) => ({
                      value: opt.path,
                      label: opt.display
                    })),
                    ...(currentScreenshotsPath && !screenshotsPathMatches
                      ? [{ value: currentScreenshotsPath, label: `Current: ${currentScreenshotsPath}` }]
                      : [])
                  ]}
                  size="sm"
                />
              ) : (
                <Input
                  size="sm"
                  placeholder="e.g. D:\Jellyfin\Photos\Screenshots"
                  value={config.ScreenshotsFolder || ''}
                  onValueChange={(val) => onUpdate('ScreenshotsFolder', val)}
                  description="When empty, in-game screenshots download directly in browser."
                  startContent={<Camera className="w-4 h-4 text-slate-400" />}
                  variant="bordered"
                />
              )}
              {!customScreenshotsMode && (
                <p className="text-[11px] text-slate-400">
                  When empty or default, screenshots are downloaded through browser.
                </p>
              )}
            </div>

            {/* Gameplay Clips Folder Dropdown / Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">Gameplay Clips Destination</label>
                <button
                  type="button"
                  onClick={() => setCustomClipsMode(!customClipsMode)}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  {customClipsMode ? (
                    <>
                      <ListFilter className="w-3 h-3" /> Select from libraries
                    </>
                  ) : (
                    <>
                      <Edit3 className="w-3 h-3" /> Custom text path
                    </>
                  )}
                </button>
              </div>

              {!customClipsMode && (clipOptions.length > 0 || currentClipsPath) ? (
                <CustomSelect
                  value={currentClipsPath}
                  onChange={(val) => onUpdate('ClipsFolder', val)}
                  placeholder="-- Download in browser (Default) --"
                  options={[
                    { value: '', label: '-- Download in browser (Default) --' },
                    ...clipOptions.map((opt) => ({
                      value: opt.path,
                      label: opt.display
                    })),
                    ...(currentClipsPath && !clipsPathMatches
                      ? [{ value: currentClipsPath, label: `Current: ${currentClipsPath}` }]
                      : [])
                  ]}
                  size="sm"
                />
              ) : (
                <Input
                  size="sm"
                  placeholder="e.g. D:\Jellyfin\Clips"
                  value={config.ClipsFolder || ''}
                  onValueChange={(val) => onUpdate('ClipsFolder', val)}
                  description="When empty, recorded gameplay clips download directly in browser."
                  startContent={<Video className="w-4 h-4 text-slate-400" />}
                  variant="bordered"
                />
              )}
              {!customClipsMode && (
                <p className="text-[11px] text-slate-400">
                  When empty or default, recorded gameplay clips are downloaded through browser.
                </p>
              )}
            </div>
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <label className="text-xs font-semibold text-slate-300">SRAM Save Filename Template</label>
              <Input
                size="sm"
                placeholder="{rom_name}"
                value={config.SramFilenameTemplate ?? '{rom_name}'}
                onValueChange={(val) => onUpdate('SramFilenameTemplate', val)}
                variant="bordered"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {['{rom_name}', '{game_name}', '{item_id}', '{user_id}', '{platform_short}', '{timestamp}', '{date}'].map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => {
                      const current = config.SramFilenameTemplate ?? '{rom_name}';
                      const sep = current && !current.endsWith('_') && !current.endsWith('-') ? '_' : '';
                      onUpdate('SramFilenameTemplate', current ? `${current}${sep}${token}` : token);
                    }}
                    className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] font-mono text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    + {token}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">
                Stored under <span className="font-mono text-slate-300">jellyemu-saves/{'{userId}'}/{'{itemId}'}/</span>.{' '}
                Preview:{' '}
                <span className="font-mono text-slate-300">
                  {(() => {
                    const tpl = (config.SramFilenameTemplate || '{rom_name}').trim() || '{rom_name}';
                    const preview = tpl
                      .replace(/\{rom_name\}/gi, 'GoldenEye 007 (USA)')
                      .replace(/\{game_name\}/gi, 'GoldenEye 007')
                      .replace(/\{item_id\}/gi, 'f7fd3bcf0a48953fb81eb14c4c632333')
                      .replace(/\{user_id\}/gi, '2999f82e6359450a8885d75fadc93aaa')
                      .replace(/\{platform_short\}/gi, 'N64')
                      .replace(/\{timestamp\}/gi, '20261215-004500')
                      .replace(/\{date\}/gi, '2026-12-15');
                    return preview.toLowerCase().endsWith('.sav') ? preview : `${preview}.sav`;
                  })()}
                </span>
              </p>
            </div>
          </CardBody>
        </Card>

        {/* Runtime & UI Integration */}
        <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
          <CardBody className="p-5 space-y-4">
            <h4 className="font-semibold text-white text-sm flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" />
              Runtime & UI Options
            </h4>

            <div className="space-y-1.5 pb-1">
              <label className="text-xs font-semibold text-slate-300 block">{t('config.settings.languageTitle')}</label>
              <CustomSelect
                value={uiLangPref}
                onChange={(val) => {
                  const next = (val || 'auto') as 'auto' | SupportedLanguage;
                  setUiLangPref(next);
                  setUiLanguage(next);
                }}
                options={[
                  { value: 'auto', label: LANGUAGE_LABELS.auto },
                  ...SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: LANGUAGE_LABELS[code] }))
                ]}
                size="sm"
              />
              <p className="text-[11px] text-slate-400">{t('config.settings.languageDesc')}</p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/5">
                <div className="flex items-center gap-2">
                  <MonitorPlay className="w-4 h-4 text-primary" />
                  <div>
                    <span className="text-xs font-semibold text-white">Open in Vantage Button</span>
                    <p className="text-[11px] text-slate-400">Display the Vantage client launcher on game cards.</p>
                  </div>
                </div>
                <Switch
                  size="sm"
                  color="primary"
                  isSelected={config.VantageEnabled !== false}
                  onValueChange={(val) => onUpdate('VantageEnabled', val)}
                  aria-label="Toggle Vantage button"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/5">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-secondary" />
                  <div>
                    <span className="text-xs font-semibold text-white">Loom Injector Mode</span>
                    <p className="text-[11px] text-slate-400">
                      Use Loom plugin for dynamic memory injection instead of static script patch.
                    </p>
                  </div>
                </div>
                <Switch
                  size="sm"
                  color="secondary"
                  isSelected={!!config.UseLoomInjector}
                  onValueChange={(val) => onUpdate('UseLoomInjector', val)}
                  aria-label="Toggle Loom injector mode"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/5">
                <div className="flex items-center gap-2">
                  <ListFilter className="w-4 h-4 text-warning" />
                  <div>
                    <span className="text-xs font-semibold text-white">Exclude Unsupported Platforms</span>
                    <p className="text-[11px] text-slate-400">
                      Skip systems without online emulation support (e.g. Switch, GameCube, Wii, PS3, Xbox, Windows) during library scans. Re-scan your library after changing.
                    </p>
                  </div>
                </div>
                <Switch
                  size="sm"
                  color="warning"
                  isSelected={!!config.ExcludeUnsupportedPlatforms}
                  onValueChange={(val) => onUpdate('ExcludeUnsupportedPlatforms', val)}
                  aria-label="Toggle exclude unsupported platforms"
                />
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
