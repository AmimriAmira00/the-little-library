'use client';

import { AuthGate } from '@frontend/components/auth/AuthGate';
import { startOfflineRuntime } from '@frontend/features/sync/startOfflineRuntime';
import { LibraryPage } from '@frontend/pages/LibraryPage';

/** Client boundary: everything under frontend/src is plain client-side React. */
export default function LibraryClient() {
  startOfflineRuntime();
  return (
    <AuthGate>
      <LibraryPage />
    </AuthGate>
  );
}
