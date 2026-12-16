import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  Tabs,
  Tab,
  Button
} from '@heroui/react';
import { Save, Download, Upload, Image as ImageIcon, Check } from 'lucide-react';
import { PlayerBridge } from '../services/playerBridge';
import { SaveSlotInfo } from '../../types/player';

interface InGameSavesModalProps {
  itemId: string;
  userId?: string;
  gameName: string;
  supportsSaveStates?: boolean;
  supportsSram?: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export const InGameSavesModal: React.FC<InGameSavesModalProps> = ({
  itemId,
  userId = '',
  gameName,
  supportsSaveStates = true,
  supportsSram = true,
  isOpen,
  onOpenChange
}) => {
  const [activeTab, setActiveTab] = useState<string>(supportsSaveStates ? 'states' : 'sram');
  const [slots, setSlots] = useState<SaveSlotInfo[]>([
    { slot: 1, hasSave: false },
    { slot: 2, hasSave: false },
    { slot: 3, hasSave: false },
    { slot: 4, hasSave: false },
    { slot: 5, hasSave: false }
  ]);
  const [savingSlot, setSavingSlot] = useState<number | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<number | null>(null);
  const [sramInfo, setSramInfo] = useState<{ hasSram: boolean; sizeBytes?: number; timestamp?: string }>({ hasSram: false });
  const [savingSram, setSavingSram] = useState(false);
  const [loadingSram, setLoadingSram] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const stateFileInputRef = useRef<HTMLInputElement>(null);

  const formatSaveTimestamp = (iso?: string): { label: string; title?: string } => {
    if (!iso) return { label: 'Saved State Available' };
    const date = new Date(iso);
    if (isNaN(date.getTime())) return { label: 'Saved State Available' };

    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const title = date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });

    if (diffMs >= 0 && diffMs < 60_000) return { label: 'Just now', title };
    if (diffMs >= 0 && diffMs < 3_600_000) {
      const mins = Math.floor(diffMs / 60_000);
      return { label: `${mins}m ago`, title };
    }

    const timeStr = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);

    if (dayDiff === 0) return { label: `Today, ${timeStr}`, title };
    if (dayDiff === 1) return { label: `Yesterday, ${timeStr}`, title };
    if (dayDiff > 1 && dayDiff < 7) {
      const weekday = date.toLocaleDateString(undefined, { weekday: 'short' });
      return { label: `${weekday}, ${timeStr}`, title };
    }

    const dateStr = date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
    return { label: `${dateStr} · ${timeStr}`, title };
  };

  const fetchSlotData = useCallback(async () => {
    if (!itemId || !userId) return;
    const [updated, cloudSram] = await Promise.all([
      Promise.all(
        [1, 2, 3, 4, 5].map(async (slot) => {
          const { hasSave, timestamp } = await PlayerBridge.getSlotSaveInfo(itemId, userId, slot);
          let screenshotUrl: string | undefined;
          if (hasSave) {
            screenshotUrl = (await PlayerBridge.getSlotScreenshot(itemId, userId, slot)) || undefined;
          }
          return { slot, hasSave, timestamp, screenshotUrl };
        })
      ),
      supportsSram ? PlayerBridge.getSramInfo(itemId, userId) : Promise.resolve({ hasSram: false })
    ]);
    setSlots(updated);
    setSramInfo(cloudSram);
  }, [itemId, userId, supportsSram]);

  useEffect(() => {
    if (!supportsSram && activeTab === 'sram') {
      setActiveTab('states');
    }
  }, [supportsSram, activeTab]);

  // Fetch slot status and screenshots on open or when saves update
  useEffect(() => {
    if (!isOpen || !itemId || !userId) return;
    void fetchSlotData();

    const onSavesUpdated = () => {
      void fetchSlotData();
    };
    window.addEventListener('jellyemu:saves-updated', onSavesUpdated);
    return () => window.removeEventListener('jellyemu:saves-updated', onSavesUpdated);
  }, [isOpen, itemId, userId, fetchSlotData]);

  const handleSaveState = async (slot: number) => {
    setSavingSlot(slot);
    setStatusMessage('');
    const success = await PlayerBridge.saveState(itemId, userId, slot);
    if (success) {
      await fetchSlotData();
      setStatusMessage(`Slot ${slot} saved successfully`);
    } else {
      setStatusMessage(`Failed to save Slot ${slot}`);
    }
    setSavingSlot(null);
  };

  const handleLoadState = async (slot: number) => {
    setLoadingSlot(slot);
    setStatusMessage('');
    const success = await PlayerBridge.loadState(itemId, userId, slot);
    if (success) {
      onOpenChange(false);
    } else {
      setStatusMessage(`Failed to load Slot ${slot}`);
    }
    setLoadingSlot(null);
  };

  const handleExportState = async () => {
    await PlayerBridge.exportState(gameName);
  };

  const handleStateFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const success = await PlayerBridge.importState(file);
    if (success) {
      onOpenChange(false);
    } else {
      setStatusMessage('Failed to import state file');
    }
  };

  const handleSaveCloudSram = async () => {
    if (!itemId || !userId) return;
    setSavingSram(true);
    setStatusMessage('');
    const res = await PlayerBridge.saveSramToCloud(itemId, userId);
    if (res.ok) {
      await fetchSlotData();
      setStatusMessage('Cloud SRAM saved successfully');
    } else if (res.empty) {
      setStatusMessage('No SRAM save data available yet');
    } else {
      setStatusMessage('Failed to save Cloud SRAM');
    }
    setSavingSram(false);
  };

  const handleLoadCloudSram = async () => {
    if (!itemId || !userId) return;
    setLoadingSram(true);
    setStatusMessage('');
    const ok = await PlayerBridge.loadSramFromCloud(itemId, userId);
    if (ok) {
      onOpenChange(false);
    } else {
      setStatusMessage('Failed to load Cloud SRAM');
    }
    setLoadingSram(false);
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="lg"
      backdrop="blur"
      placement="center"
      scrollBehavior="inside"
      classNames={{
        base: 'bg-[#121216] border border-white/10 text-white shadow-2xl rounded-2xl w-[calc(100vw-1rem)] sm:w-full max-w-lg mx-2 sm:mx-auto max-h-[85dvh]',
        header: 'border-b border-white/10 px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between',
        body: 'p-4 sm:p-6',
        closeButton: 'text-neutral-400 hover:text-white hover:bg-white/10 p-1.5 rounded-lg'
      }}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader>
              <div className="flex items-center gap-2">
                <Save className="w-5 h-5 text-white" />
                <h2 className="text-base font-semibold tracking-wide">Saves &amp; States</h2>
              </div>
            </ModalHeader>

            <ModalBody className="flex flex-col gap-5">
              {/* Tab Navigation */}
              <Tabs
                selectedKey={activeTab}
                onSelectionChange={(key) => setActiveTab(key as string)}
                variant="solid"
                classNames={{
                  tabList: 'bg-black/60 p-1 rounded-xl border border-white/10 w-full',
                  cursor: 'bg-white/15 border border-white/20 rounded-lg shadow-sm',
                  tab: 'h-8 text-xs font-medium text-neutral-400 hover:text-neutral-200 data-[selected=true]:text-white transition-colors',
                  tabContent: 'text-neutral-400 group-data-[selected=true]:text-white font-semibold'
                }}
              >
                <Tab key="states" title="Save States" isDisabled={!supportsSaveStates} />
                <Tab key="sram" title="SRAM" isDisabled={!supportsSram} />
              </Tabs>

              {statusMessage && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>{statusMessage}</span>
                </div>
              )}

              {/* Save States */}
              {activeTab === 'states' && (
                <div className="flex flex-col gap-4">
                  <div className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                    Cloud Save States
                  </div>

                  {/* Slot Cards */}
                  <div className="flex flex-col gap-2.5">
                    {slots.map(({ slot, hasSave, timestamp, screenshotUrl }) => {
                      const timeDisplay = hasSave ? formatSaveTimestamp(timestamp) : null;
                      return (
                      <div
                        key={slot}
                        className="flex items-center justify-between gap-2 p-3 sm:p-3.5 rounded-xl bg-[#16161a] border border-white/10 hover:border-white/20 transition-all"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {/* Screenshot Thumbnail */}
                          <div className="w-14 h-10 rounded-lg bg-[#121216] border border-white/10 overflow-hidden flex items-center justify-center flex-shrink-0">
                            {screenshotUrl ? (
                              <img
                                src={screenshotUrl}
                                alt={`Slot ${slot}`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-4 h-4 text-neutral-600" />
                            )}
                          </div>

                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-semibold text-white">
                              Slot {slot}
                            </span>
                            <span
                              title={timeDisplay?.title}
                              className={`text-[11px] truncate ${
                                hasSave ? 'text-neutral-300' : 'text-neutral-500'
                              }`}
                            >
                              {hasSave ? timeDisplay?.label : 'Empty Slot'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="flat"
                            isLoading={savingSlot === slot}
                            onPress={() => handleSaveState(slot)}
                            className="h-7 px-2.5 sm:px-3 text-xs bg-white/10 hover:bg-white/20 text-white border border-white/10 rounded-lg"
                          >
                            Save
                          </Button>
                          <Button
                            size="sm"
                            variant="solid"
                            isDisabled={!hasSave}
                            isLoading={loadingSlot === slot}
                            onPress={() => handleLoadState(slot)}
                            className="h-7 px-2.5 sm:px-3 text-xs bg-white text-black hover:bg-neutral-200 font-medium rounded-lg disabled:opacity-30"
                          >
                            Load
                          </Button>
                        </div>
                      </div>
                      );
                    })}
                  </div>

                  {/* Local Save State Section */}
                  <div className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mt-2">
                    Local Save State
                  </div>

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="flat"
                      onPress={handleExportState}
                      className="flex-1 h-8 text-xs bg-white/10 hover:bg-white/15 text-white border border-white/10 rounded-xl"
                      startContent={<Download className="w-3.5 h-3.5" />}
                    >
                      Export State (.state)
                    </Button>
                  </div>

                  {/* Dropzone */}
                  <div
                    onClick={() => stateFileInputRef.current?.click()}
                    className="border-2 border-dashed border-white/15 hover:border-white/30 rounded-xl p-5 text-center cursor-pointer transition-colors bg-[#16161a]/60 hover:bg-[#16161a]"
                  >
                    <Upload className="w-6 h-6 text-neutral-500 mx-auto mb-2" />
                    <div className="text-xs font-semibold text-neutral-200">
                      Click or Drop .state File Here
                    </div>
                    <div className="text-[11px] text-neutral-500 mt-0.5">
                      Loads state instantly into the active game
                    </div>
                    <input
                      type="file"
                      ref={stateFileInputRef}
                      onChange={handleStateFileChange}
                      accept=".state"
                      className="hidden"
                    />
                  </div>
                </div>
              )}

              {/* SRAM (Cloud Sync) */}
              {activeTab === 'sram' && supportsSram && (
                <div className="flex flex-col gap-4">
                  <div className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                    Cloud SRAM Sync
                  </div>

                  {(() => {
                    const timeDisplay = sramInfo.hasSram ? formatSaveTimestamp(sramInfo.timestamp) : null;
                    const sizeLabel = sramInfo.sizeBytes
                      ? `${(sramInfo.sizeBytes / 1024).toFixed(1)} KB`
                      : null;
                    return (
                      <div className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-[#16161a] border border-white/10">
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-semibold text-white">
                            Battery Save (SRAM)
                          </span>
                          <span
                            title={timeDisplay?.title}
                            className={`text-[11px] truncate ${
                              sramInfo.hasSram ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {sramInfo.hasSram
                              ? `${timeDisplay?.label || 'Saved'}${sizeLabel ? ` · ${sizeLabel}` : ''}`
                              : 'No Cloud SRAM Saved'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="flat"
                            isLoading={savingSram}
                            onPress={handleSaveCloudSram}
                            className="h-7 px-2.5 sm:px-3 text-xs bg-white/10 hover:bg-white/20 text-white border border-white/10 rounded-lg"
                          >
                            Save SRAM
                          </Button>
                          <Button
                            size="sm"
                            variant="solid"
                            isDisabled={!sramInfo.hasSram}
                            isLoading={loadingSram}
                            onPress={handleLoadCloudSram}
                            className="h-7 px-2.5 sm:px-3 text-xs bg-white text-black hover:bg-neutral-200 font-medium rounded-lg disabled:opacity-30"
                          >
                            Load SRAM
                          </Button>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="p-3.5 rounded-xl bg-[#16161a]/70 border border-white/10 text-[11px] text-neutral-400 leading-relaxed space-y-1">
                    <div>
                      <span className="text-neutral-200 font-medium">Auto-Save SRAM:</span>{' '}
                      {PlayerBridge.isSramAutosaveEnabled() ? 'Enabled' : 'Disabled'}{' '}
                      (configurable in Global Settings).
                    </div>
                    <div>
                      Downloading, uploading, and deleting SRAM files is available in the <span className="text-neutral-200 font-medium">JellyEmu State Browser</span>.
                    </div>
                  </div>
                </div>
              )}
            </ModalBody>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
