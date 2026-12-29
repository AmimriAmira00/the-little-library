import { registerServiceWorker } from '../pwa/pwa';
import { startSyncListeners } from './syncEngine';

let started = false;

/** Boots the service worker and offline sync listeners once per host. */
export function startOfflineRuntime(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  void registerServiceWorker();
  startSyncListeners();
}
