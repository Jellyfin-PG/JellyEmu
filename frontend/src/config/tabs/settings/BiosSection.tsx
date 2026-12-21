import React, { useState } from 'react';
import { Card, CardBody, Input, Button, Chip, Accordion, AccordionItem, Tooltip } from '@heroui/react';
import { FolderGit2, RefreshCw, CheckCircle2, XCircle, HardDrive, Search } from 'lucide-react';
import { motion } from 'framer-motion';
import { PluginConfiguration } from '../../../types/config';
import { useBiosManager } from '../../hooks/useBiosManager';

interface BiosSectionProps {
  config: PluginConfiguration;
  onUpdate: <K extends keyof PluginConfiguration>(field: K, value: PluginConfiguration[K]) => void;
}

export const BiosSection: React.FC<BiosSectionProps> = ({ config, onUpdate }) => {
  const { biosGroups, loading, rescan, activateBios } = useBiosManager();
  const [biosFilter, setBiosFilter] = useState<string>('');
  const [activatingKey, setActivatingKey] = useState<string | null>(null);

  const formatBytes = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const filteredGroups = biosGroups.filter(g =>
    g.system.toLowerCase().includes(biosFilter.toLowerCase()) ||
    (g.rawSystem && g.rawSystem.toLowerCase().includes(biosFilter.toLowerCase())) ||
    g.files.some(f => f.filename.toLowerCase().includes(biosFilter.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <HardDrive className="w-5 h-5 text-primary" />
          Emulation & System BIOS Manager
        </h3>
        <p className="text-sm text-slate-400">
          System firmware validation matrix ({biosGroups.length} systems loaded from database).
        </p>
      </div>

      <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
        <CardBody className="p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-white text-sm flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-primary" />
              BIOS Directory & System Firmware
            </h4>
            <Tooltip content="Rescan Directory">
              <Button
                isIconOnly
                variant="flat"
                color="primary"
                isDisabled={loading}
                onPress={rescan}
                aria-label="Rescan Directory"
                className="w-10 h-10 min-w-10 rounded-xl cursor-pointer"
              >
                <motion.div
                  whileHover={{ rotate: 90 }}
                  whileTap={{ rotate: 180, scale: 0.9 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
                </motion.div>
              </Button>
            </Tooltip>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Custom BIOS Folder Path</label>
            <Input
              size="sm"
              placeholder="e.g. C:\Jellyfin\BIOS or /var/lib/jellyfin/data/bios"
              value={config.BiosPath || ''}
              onValueChange={(val) => onUpdate('BiosPath', val)}
              startContent={<FolderGit2 className="w-4 h-4 text-slate-400" />}
              variant="bordered"
            />
            <p className="text-[11px] text-slate-400">
              Target directory for BIOS files. Defaults to {'{DataPath}'}/jellyemu-bios when left blank.
            </p>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold text-white block">System Firmware Validation Matrix</span>
                <p className="text-[11px] text-slate-400">
                  {filteredGroups.length} platforms matching filter
                </p>
              </div>
              <div className="w-full sm:w-64">
                <Input
                  size="sm"
                  placeholder="Filter systems or BIOS files..."
                  value={biosFilter}
                  onValueChange={setBiosFilter}
                  startContent={<Search className="w-3.5 h-3.5 text-slate-400" />}
                  isClearable
                  variant="bordered"
                />
              </div>
            </div>

            {filteredGroups.length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs bg-white/[0.02] border border-white/5 rounded-xl">
                {loading ? 'Scanning BIOS directory and database...' : 'No matching systems found.'}
              </div>
            ) : (
              <Accordion variant="splitted" className="px-0 gap-2.5">
                {filteredGroups.map((group, groupIdx) => {
                  const files = group.files || [];
                  const foundCount = files.filter(f => f.found).length;
                  const activeCount = files.filter(f => f.found && f.status === 'Verified' && f.isActive).length;
                  const totalCount = files.length;
                  const isComplete = totalCount > 0 && foundCount === totalCount;
                  const itemKey = `${group.system}-${groupIdx}`;

                  return (
                    <AccordionItem
                      key={itemKey}
                      aria-label={group.system}
                      title={
                        <div className="flex items-center justify-between w-full pr-3">
                          <div className="flex items-center gap-2.5">
                            <span className="font-semibold text-sm text-white">{group.system}</span>
                            {group.rawSystem && group.rawSystem !== group.system && (
                              <span className="text-xs text-slate-400 font-normal">({group.rawSystem})</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {activeCount > 0 && (
                              <Chip size="sm" color="success" variant="flat">
                                {activeCount} Active
                              </Chip>
                            )}
                            <Chip
                              size="sm"
                              color={isComplete ? "success" : foundCount > 0 ? "warning" : "danger"}
                              variant="flat"
                              startContent={isComplete ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                            >
                              {foundCount}/{totalCount} Found
                            </Chip>
                          </div>
                        </div>
                      }
                      className="bg-white/[0.03] border border-white/10 rounded-xl overflow-hidden shadow-none"
                    >
                      <div className="space-y-2 py-2">
                        {files.map((file, fileIdx) => {
                          const isVerified = file.found && file.status === 'Verified' && Boolean(file.activePath);
                          const isActivated = isVerified && Boolean(file.isActive);
                          const rowKey = `${group.system}:${file.filename}:${fileIdx}`;

                          return (
                          <div
                            key={`${file.filename}-${fileIdx}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl bg-[#141418] border border-white/10 text-xs gap-2"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-semibold text-white">{file.filename}</span>
                                <span className="text-slate-400">({file.description})</span>
                                {file.size && (
                                  <span className="text-slate-500 font-mono text-[11px]">[{formatBytes(file.size)}]</span>
                                )}
                              </div>
                              {file.md5 && (
                                <p className="font-mono text-[10px] text-slate-500">MD5: {file.md5}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <Chip
                                size="sm"
                                color={file.found ? "success" : "default"}
                                variant="dot"
                              >
                                {file.found ? (file.status || "Verified") : "Missing"}
                              </Chip>
                              <Chip
                                size="sm"
                                variant="flat"
                                className={
                                  isActivated
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-neutral-800/80 text-neutral-400 border border-white/10'
                                }
                              >
                                {isActivated ? 'Activated' : 'Deactivated'}
                              </Chip>
                              <Button
                                size="sm"
                                radius="full"
                                isDisabled={!isVerified}
                                isLoading={activatingKey === rowKey}
                                onPress={async () => {
                                  if (!file.activePath) return;
                                  setActivatingKey(rowKey);
                                  const res = await activateBios(group.system, file.activePath, !isActivated);
                                  if (res.ok && res.biosAssignmentsJson !== undefined) {
                                    onUpdate('BiosAssignmentsJson', res.biosAssignmentsJson);
                                  }
                                  setActivatingKey(null);
                                }}
                                className={`h-6 px-3 text-[11px] font-semibold rounded-full border transition-colors ${
                                  !isVerified
                                    ? 'bg-neutral-800/60 text-neutral-500 border-white/10 opacity-40 cursor-not-allowed'
                                    : isActivated
                                      ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30 cursor-pointer'
                                      : 'bg-neutral-700/70 hover:bg-neutral-600/80 text-neutral-200 border-white/15 cursor-pointer'
                                }`}
                              >
                                {isActivated ? 'Disable' : 'Enable'}
                              </Button>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
};
