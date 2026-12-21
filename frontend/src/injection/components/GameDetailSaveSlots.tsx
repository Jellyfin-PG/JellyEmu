import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { SaveStateEntry } from '../../types/injection';
import { injectionService } from '../services/injectionService';

interface GameDetailSaveSlotsProps {
  itemId: string;
}

const SLOTS = [1, 2, 3, 4, 5] as const;

export const GameDetailSaveSlots: React.FC<GameDetailSaveSlotsProps> = ({ itemId }) => {
  const [saveSlots, setSaveSlots] = useState<SaveStateEntry[]>([]);
  const [userId] = useState<string>(() => injectionService.getCurrentUserId() || '');

  useEffect(() => {
    if (!userId || !itemId) return;
    let cancelled = false;
    injectionService.getSaveSlots(itemId, userId).then((slots) => {
      if (!cancelled) setSaveSlots(Array.isArray(slots) ? slots : []);
    });
    return () => {
      cancelled = true;
    };
  }, [itemId, userId]);

  const bySlot = new Map<number, SaveStateEntry>();
  for (const s of saveSlots) {
    bySlot.set(s.slot, s);
  }

  return (
    <div className="detailSection mt-5 mb-4 space-y-2.5">
      <div className="flex items-center gap-2">
        <Save className="w-4 h-4 text-blue-400" />
        <h2 className="text-sm sm:text-base font-bold text-white m-0">Save States</h2>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {SLOTS.map((num) => {
          const entry = bySlot.get(num);
          const exists = Boolean(entry);
          const dateLabel = entry?.lastModified
            ? new Date(entry.lastModified).toLocaleDateString()
            : 'Ready';

          return (
            <button
              key={num}
              type="button"
              disabled={!exists}
              onClick={() => {
                if (exists) injectionService.launchEmulator(itemId, num);
              }}
              title={
                exists
                  ? `Slot ${num} (${dateLabel}) — Click to load`
                  : `Slot ${num} — Empty`
              }
              className={`px-2 py-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all text-center ${
                exists
                  ? 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/35 text-blue-200 cursor-pointer shadow-sm'
                  : 'bg-white/[0.02] border-white/10 text-neutral-500 opacity-50 cursor-not-allowed'
              }`}
            >
              <Save className={`w-4 h-4 ${exists ? 'text-blue-400' : 'text-neutral-600'}`} />
              <span className="text-[11px] font-semibold leading-tight">Slot {num}</span>
              <span className="text-[10px] leading-tight truncate max-w-full opacity-80 hidden sm:block">
                {exists ? dateLabel : 'Empty'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
