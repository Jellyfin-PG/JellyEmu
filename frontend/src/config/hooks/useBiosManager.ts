import { useState, useEffect, useCallback } from 'react';
import { biosService, SystemBiosGroup } from '../services/biosService';

export function useBiosManager() {
  const [biosGroups, setBiosGroups] = useState<SystemBiosGroup[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const scan = useCallback(async () => {
    try {
      setLoading(true);
      const data = await biosService.scanBiosFiles();
      setBiosGroups(data);
    } catch (err) {
      console.warn('[JellyEmu] Bios scan failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    scan();
  }, [scan]);

  const activateBios = useCallback(async (
    system: string,
    relativePath: string,
    enabled = true
  ): Promise<{ ok: boolean; biosAssignmentsJson?: string }> => {
    const res = await biosService.setActiveBios(system, relativePath, enabled);
    if (res.ok) {
      await scan();
    }
    return res;
  }, [scan]);

  return {
    biosGroups,
    loading,
    rescan: scan,
    activateBios
  };
}
