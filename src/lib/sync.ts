import { StudyTubeBackup, SyncProvider, SyncStatus } from '../types/models';

/**
 * Default local-only sync adapter.
 * Cloud adapters (e.g. Firebase/Firestore, Supabase, or self-hosted REST API)
 * can implement SyncProvider without changing any UI or database code.
 */
export class LocalOnlySyncProvider implements SyncProvider {
  readonly id = 'local';
  readonly name = 'Local Device Storage (IndexedDB)';

  async getStatus(): Promise<SyncStatus> {
    return {
      providerName: this.name,
      connected: false,
      message: 'All data stays private on this device. Export JSON or a share link anytime.',
    };
  }

  async push(_snapshot: StudyTubeBackup): Promise<void> {
    throw new Error('Cloud sync adapter is not connected yet.');
  }

  async pull(): Promise<StudyTubeBackup | null> {
    return null;
  }
}

export const activeSyncProvider: SyncProvider = new LocalOnlySyncProvider();
