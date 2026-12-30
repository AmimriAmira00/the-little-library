import { useCallback, useEffect, useState } from 'react';
import { assistantApi } from '../services/assistantApi';
import type { PersonalPreferences } from '../types/ai';

/** Loads and updates Version 7 personal preferences, degraded gracefully offline. */
export function usePersonalization() {
  const [preferences, setPreferences] = useState<PersonalPreferences | null>(null);

  const reload = useCallback(() => {
    let cancelled = false;
    assistantApi
      .personalPreferences()
      .then((data) => {
        if (!cancelled) setPreferences(data);
      })
      .catch(() => {
        // Leave the last known preferences in place.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => reload(), [reload]);

  const update = useCallback((next: PersonalPreferences) => setPreferences(next), []);

  return { preferences, update, reload };
}
