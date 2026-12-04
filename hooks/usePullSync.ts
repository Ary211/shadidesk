/** Pull-to-refresh = "sync now". Returns nothing when this phone isn't syncing (local-only mode). */
import { useCallback, useState } from 'react';
import { useSync } from '@/store/useSync';

export function usePullSync(): { refreshing: boolean; onRefresh: () => void } | undefined {
  const status = useSync((s) => s.status);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void useSync
      .getState()
      .syncNow()
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, []);
  return status === 'off' ? undefined : { refreshing, onRefresh };
}
