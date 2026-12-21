import React, { useEffect, useRef, useState } from 'react';
import {
  Button,
  Spinner,
  Card,
  CardBody,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Tabs,
  Tab
} from '@heroui/react';
import {
  ArrowLeft,
  Save,
  Play,
  Trash2,
  Calendar,
  HardDrive,
  Gamepad2,
  Image as ImageIcon,
  Search,
  Download,
  Upload,
  Globe,
  RefreshCw,
  Share2,
  Copy,
  Check,
  ShieldOff,
  Link2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { CoreRegistry } from '@grimmdev/retrokit';
import { injectionService } from '../services/injectionService';
import { jellyfinApi } from '../../shared/apiClient';
import { CustomSelect } from '../../shared/CustomSelect';
import { SaveStateEntry, SramSaveEntry } from '../../types/injection';

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04
    }
  }
};

const cardVariants = {
  hidden: { opacity: 0, y: 15, scale: 0.95 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 400, damping: 24 }
  },
  exit: {
    opacity: 0,
    scale: 0.8,
    y: -10,
    transition: { duration: 0.2 }
  }
};

export const GlobalSaveBrowserPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'states' | 'sram'>('states');
  const [saves, setSaves] = useState<SaveStateEntry[]>([]);
  const [srams, setSrams] = useState<SramSaveEntry[]>([]);
  const [screenshots, setScreenshots] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [filterQuery, setFilterQuery] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [selectedPlatform, setSelectedPlatform] = useState<string>('');
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const replaceSramInputRef = useRef<HTMLInputElement>(null);
  const [replaceTargetItemId, setReplaceTargetItemId] = useState<string | null>(null);

  // Upload New SRAM Modal State
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [libraryGames, setLibraryGames] = useState<Array<{ id: string; name: string; platform: string }>>([]);
  const [loadingGames, setLoadingGames] = useState(false);
  const [uploadGameId, setUploadGameId] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);

  // Share Modal State
  const [shareTarget, setShareTarget] = useState<SaveStateEntry | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareActive, setShareActive] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);

  const buildPublicShareUrl = (token?: string, fallbackUrl?: string) => {
    const raw = token
      ? jellyfinApi.getApiUrl(`jellyemu/save/shared/${token}`)
      : (fallbackUrl || '');
    if (!raw) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    return `${window.location.origin}${raw.startsWith('/') ? '' : '/'}${raw}`;
  };

  const openShareModal = async (entry: SaveStateEntry) => {
    const uid = injectionService.getCurrentUserId();
    if (!uid) return;
    setShareTarget(entry);
    setShareLoading(true);
    setShareActive(false);
    setShareUrl('');
    setCopiedShare(false);

    const status = await injectionService.getSaveShareStatus(entry.itemId, uid, entry.slot);
    setShareActive(Boolean(status.active));
    if (status.active && (status.token || status.shareUrl)) {
      setShareUrl(buildPublicShareUrl(status.token, status.shareUrl));
    }
    setShareLoading(false);
  };

  const handleCreateShare = async () => {
    if (!shareTarget) return;
    const uid = injectionService.getCurrentUserId();
    if (!uid) return;
    setShareBusy(true);
    const res = await injectionService.createSaveShare(shareTarget.itemId, uid, shareTarget.slot);
    if (res.active && (res.token || res.shareUrl)) {
      setShareActive(true);
      setShareUrl(buildPublicShareUrl(res.token, res.shareUrl));
      injectionService.toast('Public save share link created');
    } else {
      injectionService.toast('Failed to create share link');
    }
    setShareBusy(false);
  };

  const handleRevokeShare = async () => {
    if (!shareTarget) return;
    const uid = injectionService.getCurrentUserId();
    if (!uid) return;
    setShareBusy(true);
    const ok = await injectionService.revokeSaveShare(shareTarget.itemId, uid, shareTarget.slot);
    if (ok) {
      setShareActive(false);
      setShareUrl('');
      setCopiedShare(false);
      injectionService.toast('Save share link revoked');
    } else {
      injectionService.toast('Failed to revoke share link');
    }
    setShareBusy(false);
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      injectionService.toast('Copy failed — select and copy manually');
    }
  };

  const loadSaves = async () => {
    setLoading(true);
    const userId = injectionService.getCurrentUserId();
    if (userId) {
      const [data, sramData] = await Promise.all([
        injectionService.getAllUserSaves(userId),
        injectionService.getAllUserSrams(userId)
      ]);
      setSaves(data);
      setSrams(sramData);

      data.forEach(s => {
        if (s.hasScreenshot) {
          const key = `${s.itemId}-${s.slot}`;
          injectionService.getSaveScreenshot(s.itemId, userId, s.slot).then(dataUrl => {
            if (dataUrl) {
              setScreenshots(prev => ({ ...prev, [key]: dataUrl }));
            }
          });
        }
      });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSaves();

    const handleRefresh = () => {
      loadSaves();
    };
    window.addEventListener('jellyemu-saves-refresh', handleRefresh);
    window.addEventListener('hashchange', handleRefresh);

    return () => {
      window.removeEventListener('jellyemu-saves-refresh', handleRefresh);
      window.removeEventListener('hashchange', handleRefresh);
    };
  }, []);

  const handleDelete = async (itemId: string, slot: number) => {
    if (!window.confirm(`Are you sure you want to delete save slot ${slot}?`)) return;
    const userId = injectionService.getCurrentUserId();
    if (!userId) return;

    const ok = await injectionService.deleteSaveSlot(itemId, userId, slot);
    if (ok) {
      setSaves(prev => prev.filter(s => !(s.itemId === itemId && s.slot === slot)));
      injectionService.toast(`Save slot ${slot} deleted`);
    } else {
      injectionService.toast('Failed to delete save slot');
    }
  };

  const handleDeleteSram = async (itemId: string, title: string) => {
    if (!window.confirm(`Are you sure you want to delete the SRAM save for "${title}"?`)) return;
    const userId = injectionService.getCurrentUserId();
    if (!userId) return;

    const ok = await injectionService.deleteSram(itemId, userId);
    if (ok) {
      setSrams(prev => prev.filter(s => s.itemId !== itemId));
      injectionService.toast('SRAM save deleted');
    } else {
      injectionService.toast('Failed to delete SRAM save');
    }
  };

  const triggerReplaceSram = (itemId: string) => {
    setReplaceTargetItemId(itemId);
    replaceSramInputRef.current?.click();
  };

  const handleReplaceSramFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetItemId;
    e.target.value = '';
    if (!file || !targetId) return;

    const uid = injectionService.getCurrentUserId();
    if (!uid) return;

    setUploadingItemId(targetId);
    const ok = await injectionService.uploadSram(targetId, uid, file);
    if (ok) {
      injectionService.toast('SRAM save uploaded');
      await loadSaves();
    } else {
      injectionService.toast('Failed to upload SRAM save (minimum 8 bytes)');
    }
    setUploadingItemId(null);
    setReplaceTargetItemId(null);
  };

  const isPlatformSramSupported = (platformTag: string): boolean => {
    if (!platformTag) return true;
    const lower = platformTag.trim().toLowerCase();
    const coreEntry = CoreRegistry.getCore(lower) || CoreRegistry.getCoresForSystem(lower)[0];
    if (coreEntry) return coreEntry.capabilities?.sram !== false;
    return true;
  };

  const openUploadNewSramModal = async () => {
    setUploadModalOpen(true);
    setUploadFile(null);
    setUploadGameId('');
    const uid = injectionService.getCurrentUserId();
    if (!uid || libraryGames.length > 0) return;

    setLoadingGames(true);
    const games = await injectionService.getUserGames(uid);
    const ignoredTags = new Set(['jellyemu', 'game', 'unsupported', 'usa', 'europe', 'japan', 'world', 'australia', 'brazil', 'canada', 'china', 'france', 'germany', 'italy', 'korea', 'netherlands', 'russia', 'spain', 'sweden', 'asia', 'scandinavia', 'unlicensed', 'prototype', 'demo', 'sample']);
    const mapped = games
      .map(g => {
        const platform = g.tags.find(t => !ignoredTags.has(t.toLowerCase())) || '';
        return { id: g.id, name: g.name, platform };
      })
      .filter(g => isPlatformSramSupported(g.platform))
      .sort((a, b) => a.name.localeCompare(b.name));
    setLibraryGames(mapped);
    if (mapped.length > 0) setUploadGameId(mapped[0].id);
    setLoadingGames(false);
  };

  const handleUploadNewSram = async () => {
    const uid = injectionService.getCurrentUserId();
    if (!uid || !uploadGameId || !uploadFile) return;
    setUploadBusy(true);
    const ok = await injectionService.uploadSram(uploadGameId, uid, uploadFile);
    setUploadBusy(false);
    if (ok) {
      injectionService.toast('SRAM save uploaded');
      setUploadModalOpen(false);
      await loadSaves();
    } else {
      injectionService.toast('Failed to upload SRAM save (minimum 8 bytes)');
    }
  };

  const formatDateTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  const handleDownloadFile = (url: string, filename?: string) => {
    const sep = url.includes('?') ? '&' : '?';
    const filenameParam = filename ? `filename=${encodeURIComponent(filename)}&` : '';
    const downloadHref = `${url}${sep}${filenameParam}_t=${Date.now()}`;
    const a = document.createElement('a');
    a.href = downloadHref;
    if (filename) a.download = filename;
    a.style.display = 'none';
    a.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const formatSize = (bytes?: number) => {
    if (!bytes) return '0 KB';
    return (bytes / 1024).toFixed(1) + ' KB';
  };

  const genericNonPlatformTags = new Set(['game', 'jellyemu', 'unsupported', 'unknown']);
  const activeList = activeTab === 'states' ? saves : srams;
  const platforms = Array.from(
    new Set(
      activeList
        .map(s => s.platform)
        .filter((p): p is string => Boolean(p && !genericNonPlatformTags.has(p.trim().toLowerCase())))
    )
  ).sort();

  const filtered = saves.filter(s => {
    const title = s.gameName || s.itemName || s.itemId;
    const matchesQuery =
      title.toLowerCase().includes(filterQuery.toLowerCase()) ||
      (s.platform || '').toLowerCase().includes(filterQuery.toLowerCase());
    const matchesSlot = selectedSlot ? String(s.slot) === selectedSlot : true;
    const matchesPlatform = selectedPlatform ? s.platform === selectedPlatform : true;
    return matchesQuery && matchesSlot && matchesPlatform;
  });

  const filteredSrams = srams.filter(s => {
    const title = s.gameName || s.itemName || s.itemId;
    const matchesQuery =
      title.toLowerCase().includes(filterQuery.toLowerCase()) ||
      (s.platform || '').toLowerCase().includes(filterQuery.toLowerCase());
    const matchesPlatform = selectedPlatform ? s.platform === selectedPlatform : true;
    return matchesQuery && matchesPlatform;
  });


  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 space-y-3">
        <Spinner size="lg" color="primary" />
        <p className="text-xs text-default-400">Loading user save states...</p>
      </div>
    );
  }

  const userId = injectionService.getCurrentUserId() || '';

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-20 sm:pt-24 pb-8 space-y-6"
    >
      {/* Header Bar */}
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
            <Save className="w-5 h-5" />
          </motion.div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
              JellyEmu Save Browser
            </h1>
            <p className="hidden sm:block text-xs sm:text-sm text-default-400">
              Manage, download, upload, and launch saves across your retro collection
            </p>
          </div>
        </div>

        <Button
          variant="flat"
          isIconOnly
          isDisabled={loading}
          onPress={async () => {
            setLoading(true);
            try {
              await loadSaves();
            } finally {
              setLoading(false);
            }
          }}
          title="Refresh Saves"
          aria-label="Refresh Saves"
          className="w-10 h-10 min-w-10 rounded-xl bg-white/10 text-white hover:bg-white/20 border border-white/15 shadow-md cursor-pointer shrink-0"
        >
          <motion.div
            whileHover={{ rotate: 90 }}
            whileTap={{ rotate: 180, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </motion.div>
        </Button>
      </div>

      {/* Save Type Tabs + Per-Tab Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(key) => {
            setActiveTab(key as 'states' | 'sram');
            setSelectedPlatform('');
          }}
          variant="solid"
          classNames={{
            tabList: 'bg-black/60 p-1 rounded-xl border border-white/10 w-full sm:w-auto',
            cursor: 'bg-white/15 border border-white/20 rounded-lg shadow-sm',
            tab: 'h-8 px-4 text-xs font-medium text-neutral-400 hover:text-neutral-200 data-[selected=true]:text-white transition-colors',
            tabContent: 'text-neutral-400 group-data-[selected=true]:text-white font-semibold'
          }}
        >
          <Tab key="states" title={`Save States (${saves.length})`} />
          <Tab key="sram" title={`SRAM Saves (${srams.length})`} />
        </Tabs>

        {/* Active Tab Filters & Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab === 'states' && (
            <div
              className="inline-flex items-center rounded-xl bg-black/60 border border-white/10 p-1 shrink-0"
              role="group"
              aria-label="Filter by save slot"
            >
              <span className="px-2.5 text-[11px] font-semibold text-neutral-400 select-none">
                Slot
              </span>
              {[
                { value: '', label: 'All' },
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '3', label: '3' },
                { value: '4', label: '4' },
                { value: '5', label: '5' }
              ].map((opt) => {
                const isSelected = selectedSlot === opt.value;
                return (
                  <button
                    key={opt.value || 'all'}
                    type="button"
                    onClick={() => setSelectedSlot(opt.value)}
                    className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      isSelected
                        ? 'bg-white text-black shadow-sm'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {platforms.length > 0 && (
            <div className="w-40 shrink-0">
              <CustomSelect
                value={selectedPlatform}
                onChange={val => setSelectedPlatform(val)}
                options={[
                  { value: '', label: 'All Platforms' },
                  ...platforms.map(p => ({ value: p, label: p }))
                ]}
                size="sm"
              />
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search games..."
              value={filterQuery}
              onChange={e => setFilterQuery(e.target.value)}
              className="pl-8 pr-3 h-9 rounded-xl bg-[#16161a] border border-white/15 text-xs text-white placeholder-neutral-400 focus:outline-none focus:border-white/50 focus:ring-1 focus:ring-white/25 w-44 sm:w-56 transition-colors"
            />
          </div>

          {activeTab === 'sram' && (
            <Button
              size="sm"
              variant="solid"
              onPress={openUploadNewSramModal}
              startContent={<Upload className="w-3.5 h-3.5" />}
              className="h-9 px-3.5 rounded-xl text-xs font-semibold bg-white text-black hover:bg-neutral-200 cursor-pointer shrink-0"
            >
              Upload SRAM
            </Button>
          )}
        </div>
      </div>

      <input
        ref={replaceSramInputRef}
        type="file"
        accept=".sav,.srm,.json"
        onChange={handleReplaceSramFileChange}
        className="hidden"
      />

      {/* Save States Grid */}
      {activeTab === 'states' && (filtered.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center py-24 space-y-3 bg-white/5 rounded-2xl border border-white/10"
        >
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-white mx-auto shadow-inner border border-white/10">
            <HardDrive className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-white">No Save States Found</p>
          <p className="text-xs text-neutral-400 max-w-sm mx-auto">
            Save states created in EmulatorJS during gameplay will automatically appear here.
          </p>
        </motion.div>
      ) : (
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5"
        >
          <AnimatePresence mode="popLayout">
            {filtered.map(s => {
              const key = `${s.itemId}-${s.slot}`;
              const title = s.gameName || s.itemName || s.itemId;
              const ssUrl = screenshots[key];
              const primaryArtUrl = s.hasArt
                ? jellyfinApi.getApiUrl(`Items/${s.itemId}/Images/Primary?maxHeight=420&quality=90`)
                : null;
              const downloadUrl = s.downloadUrl || jellyfinApi.getApiUrl(`jellyemu/save/${s.itemId}/${userId}?slot=${s.slot}`);

              return (
                <motion.div
                  key={key}
                  variants={cardVariants}
                  layout
                  whileHover={{ y: -4, scale: 1.01 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 25 }}
                >
                  <Card className="bg-[#121216]/90 border border-white/10 shadow-md hover:border-white/30 hover:shadow-xl transition-all duration-200 group">
                    <CardBody className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs sm:text-sm font-semibold text-white truncate" title={title}>
                            {title}
                          </h3>
                          {s.platform && (
                            <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5">
                              <Gamepad2 className="w-3 h-3 text-white shrink-0" />
                              <span className="truncate">{s.platform}</span>
                            </p>
                          )}
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold text-white shrink-0">
                          Slot {s.slot}
                        </span>
                      </div>

                      {/* Screenshot / Cover Art Preview */}
                      <div className="aspect-video w-full rounded-xl overflow-hidden bg-black/60 border border-white/10 relative flex items-center justify-center">
                        {ssUrl ? (
                          <img
                            src={ssUrl}
                            alt={`Slot ${s.slot}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : primaryArtUrl ? (
                          <img
                            src={primaryArtUrl}
                            alt={title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="flex items-center justify-center text-neutral-500">
                            <ImageIcon className="w-8 h-8 opacity-30" />
                          </div>
                        )}

                        {/* Badges Overlay */}
                        <div className="absolute bottom-2 left-2 flex flex-wrap gap-1 pointer-events-none">
                          {s.region && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/80 border border-white/20 text-white text-[9px] font-bold backdrop-blur-md shadow">
                              <Globe className="w-2.5 h-2.5" />
                              {s.region}
                            </span>
                          )}
                          {s.disc && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-black/80 border border-white/20 text-white text-[9px] font-bold backdrop-blur-md shadow">
                              {s.disc}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Metadata line */}
                      <div className="flex items-center justify-between text-xs text-neutral-400 pt-1">
                        {s.lastModified && (
                          <span className="flex items-center gap-1 text-[11px]">
                            <Calendar className="w-3 h-3 text-neutral-400" />
                            {new Date(s.lastModified).toLocaleDateString()}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-neutral-400">{formatSize(s.sizeBytes)}</span>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center gap-1.5 pt-2 border-t border-white/10">
                        <motion.div whileTap={{ scale: 0.94 }} className="flex-1 min-w-0">
                          <Button
                            size="sm"
                            variant="solid"
                            startContent={<Play className="w-3.5 h-3.5 fill-black text-black shrink-0" />}
                            className="w-full px-2.5 font-semibold text-xs bg-white hover:bg-neutral-200 active:bg-neutral-300 text-black border border-white/40 shadow-sm cursor-pointer"
                            onPress={() => injectionService.launchEmulator(s.itemId, s.slot)}
                          >
                            Play Slot
                          </Button>
                        </motion.div>
                        <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }}>
                          <Button
                            size="sm"
                            variant="flat"
                            isIconOnly
                            onPress={() => openShareModal(s)}
                            title="Share Save Slot"
                            className="bg-white/5 hover:bg-cyan-500/20 text-neutral-300 hover:text-cyan-300 border border-white/10 cursor-pointer shrink-0"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </Button>
                        </motion.div>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadFile(
                              downloadUrl,
                              `${title.replace(/[^a-zA-Z0-9 _-]/g, '_')}_slot${s.slot}.state`
                            )
                          }
                          title="Download Save State"
                          className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-300 hover:text-white border border-white/10 transition-all hover:scale-105 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }}>
                          <Button
                            size="sm"
                            variant="light"
                            isIconOnly
                            onPress={() => handleDelete(s.itemId, s.slot)}
                            title="Delete Save Slot"
                            className="text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </motion.div>
                      </div>
                    </CardBody>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      ))}

      {/* SRAM Saves Grid */}
      {activeTab === 'sram' && (filteredSrams.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center py-24 space-y-3 bg-white/5 rounded-2xl border border-white/10"
        >
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-white mx-auto shadow-inner border border-white/10">
            <HardDrive className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-white">No SRAM Saves Found</p>
          <p className="text-xs text-neutral-400 max-w-sm mx-auto">
            Cloud battery saves synced from supported games or uploaded here will appear in this tab (1 per title).
          </p>
        </motion.div>
      ) : (
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5"
        >
          <AnimatePresence mode="popLayout">
            {filteredSrams.map(s => {
              const title = s.gameName || s.itemName || s.itemId;
              const downloadUrl = s.downloadUrl || jellyfinApi.getApiUrl(`jellyemu/sram/${s.itemId}/${userId}`);

              return (
                <motion.div
                  key={s.itemId}
                  variants={cardVariants}
                  layout
                  whileHover={{ y: -4, scale: 1.01 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 25 }}
                >
                  <Card className="bg-[#121216]/90 border border-white/10 shadow-md hover:border-white/30 hover:shadow-xl transition-all duration-200 group">
                    <CardBody className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs sm:text-sm font-semibold text-white truncate" title={title}>
                            {title}
                          </h3>
                          {s.platform && (
                            <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5">
                              <Gamepad2 className="w-3 h-3 text-white shrink-0" />
                              <span className="truncate">{s.platform}</span>
                            </p>
                          )}
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold text-white shrink-0">
                          SRAM
                        </span>
                      </div>

                      {s.region && (
                        <div className="flex flex-wrap gap-1">
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-neutral-300 text-[10px] font-medium">
                            <Globe className="w-2.5 h-2.5" />
                            {s.region}
                          </span>
                        </div>
                      )}

                      {/* Date/Time & Size */}
                      <div className="flex items-center justify-between text-xs text-neutral-400 pt-1">
                        {s.lastModified && (
                          <span className="flex items-center gap-1 text-[11px] truncate" title={formatDateTime(s.lastModified)}>
                            <Calendar className="w-3 h-3 text-neutral-400 shrink-0" />
                            <span className="truncate">{formatDateTime(s.lastModified)}</span>
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-neutral-400 shrink-0">{formatSize(s.sizeBytes)}</span>
                      </div>

                      {/* Action Buttons: Download, Upload, Delete */}
                      <div className="flex items-center gap-1.5 pt-2 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadFile(
                              downloadUrl,
                              s.filename
                            )
                          }
                          title="Download SRAM (.sav)"
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/10 transition-all hover:scale-[1.02] active:scale-[0.97] flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>Download</span>
                        </button>
                        <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.94 }}>
                          <Button
                            size="sm"
                            variant="flat"
                            isIconOnly
                            isLoading={uploadingItemId === s.itemId}
                            onPress={() => triggerReplaceSram(s.itemId)}
                            title="Upload / Replace SRAM (.sav / .srm)"
                            className="bg-white/5 hover:bg-white/15 text-neutral-300 hover:text-white border border-white/10 cursor-pointer shrink-0"
                          >
                            <Upload className="w-3.5 h-3.5" />
                          </Button>
                        </motion.div>
                        <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }}>
                          <Button
                            size="sm"
                            variant="light"
                            isIconOnly
                            onPress={() => handleDeleteSram(s.itemId, title)}
                            title="Delete SRAM Save"
                            className="text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </motion.div>
                      </div>
                    </CardBody>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      ))}

      {/* Upload New SRAM Modal */}
      <Modal
        isOpen={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        size="md"
        backdrop="blur"
        placement="center"
        classNames={{
          base: 'bg-[#121216] border border-white/15 text-white shadow-2xl rounded-2xl',
          header: 'border-b border-white/10 px-5 py-4',
          body: 'px-5 py-5 space-y-4',
          footer: 'border-t border-white/10 px-5 py-3.5',
          closeButton: 'text-neutral-400 hover:text-white hover:bg-white/10'
        }}
      >
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="flex items-center gap-2 text-sm font-semibold">
                <Upload className="w-4 h-4 text-white" />
                <span>Upload SRAM Save</span>
              </ModalHeader>
              <ModalBody>
                {loadingGames ? (
                  <div className="flex items-center justify-center py-6">
                    <Spinner size="sm" color="primary" />
                  </div>
                ) : (
                  <>
                    <CustomSelect
                      label="Game (SRAM-Supported Systems)"
                      value={uploadGameId}
                      onChange={val => setUploadGameId(val)}
                      options={libraryGames.map(g => ({
                        value: g.id,
                        label: g.platform ? `${g.name} (${g.platform})` : g.name
                      }))}
                      size="sm"
                    />
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-neutral-300 block">
                        SRAM File (.sav, .srm, .json)
                      </label>
                      <input
                        type="file"
                        accept=".sav,.srm,.json"
                        onChange={e => setUploadFile(e.target.files?.[0] || null)}
                        className="w-full text-xs text-neutral-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-white/15 file:text-xs file:font-semibold file:bg-white/10 file:text-white hover:file:bg-white/20 cursor-pointer"
                      />
                      <p className="text-[11px] text-neutral-400">
                        Each title stores 1 cloud SRAM save. Uploading replaces any existing SRAM for that game.
                      </p>
                    </div>
                  </>
                )}
              </ModalBody>
              <ModalFooter>
                <Button
                  size="sm"
                  variant="flat"
                  onPress={() => setUploadModalOpen(false)}
                  className="bg-white/5 hover:bg-white/10 text-neutral-300 border border-white/10 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="solid"
                  isDisabled={!uploadGameId || !uploadFile}
                  isLoading={uploadBusy}
                  onPress={handleUploadNewSram}
                  className="bg-white text-black hover:bg-neutral-200 font-semibold cursor-pointer"
                >
                  Upload SRAM
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Public Save Share Modal */}
      <Modal
        isOpen={Boolean(shareTarget)}
        onOpenChange={(open) => { if (!open) setShareTarget(null); }}
        size="md"
        backdrop="blur"
        placement="center"
        classNames={{
          base: 'bg-[#121216] border border-white/15 text-white shadow-2xl rounded-2xl',
          header: 'border-b border-white/10 px-5 py-4',
          body: 'px-5 py-5 space-y-4',
          footer: 'border-t border-white/10 px-5 py-3.5',
          closeButton: 'text-neutral-400 hover:text-white hover:bg-white/10'
        }}
      >
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="flex items-center gap-2.5">
                <Share2 className="w-4 h-4 text-cyan-400" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    Share Save Slot {shareTarget?.slot}
                  </div>
                  <div className="text-xs font-normal text-neutral-400 truncate">
                    {shareTarget?.gameName || shareTarget?.itemName || shareTarget?.itemId}
                  </div>
                </div>
              </ModalHeader>

              <ModalBody>
                {shareLoading ? (
                  <div className="flex items-center justify-center py-6">
                    <Spinner size="sm" color="primary" />
                  </div>
                ) : shareActive ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
                      <Globe className="w-4 h-4 shrink-0" />
                      <span>Active Public Share — anyone with this link can download this save slot.</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0 bg-black/50 border border-white/15 rounded-xl px-3 py-2">
                        <Link2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        <input
                          type="text"
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full bg-transparent text-xs font-mono text-neutral-200 focus:outline-none"
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="flat"
                        onPress={handleCopyShareUrl}
                        className="bg-white/10 hover:bg-white/20 text-white border border-white/15 cursor-pointer shrink-0"
                        startContent={copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      >
                        {copiedShare ? 'Copied' : 'Copy'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-xs text-neutral-300 bg-white/[0.03] border border-white/10 rounded-xl p-3.5">
                    <p className="font-medium text-white">This save slot is currently private.</p>
                    <p className="text-neutral-400">
                      Create a public share link to let others download this save state. You can revoke access at any time.
                    </p>
                  </div>
                )}
              </ModalBody>

              <ModalFooter className="flex items-center justify-between gap-2">
                {shareActive ? (
                  <Button
                    size="sm"
                    variant="flat"
                    color="danger"
                    isLoading={shareBusy}
                    onPress={handleRevokeShare}
                    startContent={<ShieldOff className="w-3.5 h-3.5" />}
                    className="bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/25 cursor-pointer"
                  >
                    Revoke Share
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="solid"
                    isLoading={shareBusy}
                    isDisabled={shareLoading}
                    onPress={handleCreateShare}
                    startContent={<Share2 className="w-3.5 h-3.5" />}
                    className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold cursor-pointer"
                  >
                    Create Public Share Link
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="light"
                  onPress={() => setShareTarget(null)}
                  className="text-neutral-400 hover:text-white cursor-pointer"
                >
                  Close
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </motion.div>
  );
};
