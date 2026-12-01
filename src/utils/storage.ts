import { createSeedDatabase } from '../data/seedData';
import {
  Activity,
  ActivityCategory,
  AppDatabase,
  AppView,
  ArchivedActivityEntry,
  CATEGORY_ORDER,
  CompletionStatus,
  RecordedStatus,
  SchoolClass,
  Student,
} from '../types';
import { sortClassesAlphabetically } from './calculations';
import {
  MainDatabaseSnapshot,
  readMainDatabaseSnapshotFromIndexedDB,
  readPreviousDatabaseSnapshotFromIndexedDB,
  requestPersistentStorage,
  writeMainDatabaseSnapshotToIndexedDB,
} from './indexedDbStorage';

const STORAGE_KEY = 'registro_prove_app_db_v1';
const UI_STATE_STORAGE_KEY = 'testmark_ui_state_v1';

export const MAX_BACKUP_FILE_BYTES = 15 * 1024 * 1024; // 15 MB safety cap

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_COMPLETION_STATUSES = new Set<CompletionStatus>([
  'SVOLTO',
  'ASSENTE',
  'NON_SVOLTO',
  'PENDENTE',
]);

const VALID_RECORDED_STATUSES = new Set<RecordedStatus>([
  'SVOLTO',
  'ASSENTE',
  'NON_SVOLTO',
]);

export interface PersistedUiState {
  view: AppView;
  searchQuery: string;
  categoryFilter: ActivityCategory | 'ALL';
}

export const DEFAULT_UI_STATE: PersistedUiState = {
  view: 'registro',
  searchQuery: '',
  categoryFilter: 'ALL',
};

/**
 * Safely parses JSON while stripping prototype-pollution keys (`__proto__`,
 * `constructor`, `prototype`) at every nesting level.
 */
export function safeJsonParse(text: string): unknown {
  return JSON.parse(text, (key, value) => {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return undefined;
    }
    return value;
  });
}

function sanitizeUiState(raw: unknown): PersistedUiState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_UI_STATE };
  }

  const candidate = raw as Partial<PersistedUiState>;
  const validViews: AppView[] = ['registro', 'resoconto', 'archivio'];
  const view: AppView =
    typeof candidate.view === 'string' &&
    validViews.includes(candidate.view as AppView)
      ? (candidate.view as AppView)
      : DEFAULT_UI_STATE.view;

  const searchQuery =
    typeof candidate.searchQuery === 'string'
      ? candidate.searchQuery.slice(0, 200)
      : '';

  const categoryFilter: ActivityCategory | 'ALL' =
    candidate.categoryFilter === 'ALL' ||
    (typeof candidate.categoryFilter === 'string' &&
      CATEGORY_ORDER.includes(candidate.categoryFilter as ActivityCategory))
      ? (candidate.categoryFilter as ActivityCategory | 'ALL')
      : 'ALL';

  return {
    view,
    searchQuery,
    categoryFilter,
  };
}

function sanitizeRecords(rawRecords: unknown): Record<string, CompletionStatus> {
  const clean: Record<string, CompletionStatus> = {};
  if (!rawRecords || typeof rawRecords !== 'object' || Array.isArray(rawRecords)) {
    return clean;
  }

  for (const [key, value] of Object.entries(rawRecords as Record<string, unknown>)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !key) continue;
    if (
      typeof value === 'string' &&
      VALID_COMPLETION_STATUSES.has(value as CompletionStatus)
    ) {
      clean[key] = value as CompletionStatus;
    }
  }
  return clean;
}

function sanitizeArchivedHistory(rawHistory: unknown): ArchivedActivityEntry[] {
  if (!Array.isArray(rawHistory)) return [];
  const result: ArchivedActivityEntry[] = [];

  for (const item of rawHistory) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id !== 'string' ||
      !entry.id.trim() ||
      typeof entry.sourceClassName !== 'string' ||
      typeof entry.activityId !== 'string' ||
      typeof entry.activityTitle !== 'string' ||
      typeof entry.category !== 'string' ||
      !CATEGORY_ORDER.includes(entry.category as ActivityCategory) ||
      typeof entry.status !== 'string' ||
      !VALID_RECORDED_STATUSES.has(entry.status as RecordedStatus)
    ) {
      continue;
    }

    result.push({
      id: entry.id,
      sourceClassName: entry.sourceClassName,
      activityId: entry.activityId,
      activityTitle: entry.activityTitle,
      category: entry.category as ActivityCategory,
      date: typeof entry.date === 'string' ? entry.date : '',
      status: entry.status as RecordedStatus,
      notes: typeof entry.notes === 'string' ? entry.notes : undefined,
      archivedAt:
        typeof entry.archivedAt === 'string'
          ? entry.archivedAt
          : new Date().toISOString(),
    });
  }

  return result;
}

function sanitizeActivities(rawActivities: unknown): Activity[] {
  if (!Array.isArray(rawActivities)) return [];
  const result: Activity[] = [];

  for (const item of rawActivities) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const act = item as Record<string, unknown>;
    if (
      typeof act.id !== 'string' ||
      !act.id.trim() ||
      typeof act.title !== 'string' ||
      typeof act.category !== 'string' ||
      !CATEGORY_ORDER.includes(act.category as ActivityCategory)
    ) {
      continue;
    }

    result.push({
      id: act.id,
      title: act.title,
      category: act.category as ActivityCategory,
      date: typeof act.date === 'string' ? act.date : '',
      notes: typeof act.notes === 'string' ? act.notes : undefined,
      createdAt:
        typeof act.createdAt === 'string'
          ? act.createdAt
          : new Date().toISOString(),
    });
  }

  return result;
}

function sanitizeStudents(rawStudents: unknown): Student[] {
  if (!Array.isArray(rawStudents)) return [];
  const result: Student[] = [];

  for (const item of rawStudents) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const stu = item as Record<string, unknown>;
    if (
      typeof stu.id !== 'string' ||
      !stu.id.trim() ||
      (typeof stu.lastName !== 'string' && typeof stu.firstName !== 'string')
    ) {
      continue;
    }

    result.push({
      id: stu.id,
      lastName: typeof stu.lastName === 'string' ? stu.lastName : '',
      firstName: typeof stu.firstName === 'string' ? stu.firstName : '',
      notes: typeof stu.notes === 'string' ? stu.notes : undefined,
      records: sanitizeRecords(stu.records),
      archivedHistory: sanitizeArchivedHistory(stu.archivedHistory),
      createdAt:
        typeof stu.createdAt === 'string'
          ? stu.createdAt
          : new Date().toISOString(),
    });
  }

  return result;
}

function sanitizeClass(raw: unknown): SchoolClass | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const cls = raw as Record<string, unknown>;
  if (typeof cls.id !== 'string' || !cls.id.trim() || typeof cls.name !== 'string') {
    return null;
  }

  // Note: legacy `minimums` fields in older stored databases or backups are
  // intentionally ignored here so existing user archives remain 100% compatible.
  return {
    id: cls.id,
    name: cls.name.trim() || 'Classe senza nome',
    schoolYear:
      typeof cls.schoolYear === 'string' && cls.schoolYear.trim()
        ? cls.schoolYear.trim()
        : '2026/2027',
    includeArchivedInCount:
      typeof cls.includeArchivedInCount === 'boolean'
        ? cls.includeArchivedInCount
        : true,
    activities: sanitizeActivities(cls.activities),
    students: sanitizeStudents(cls.students),
    createdAt:
      typeof cls.createdAt === 'string' ? cls.createdAt : new Date().toISOString(),
  };
}

export function validateDatabase(raw: unknown): AppDatabase | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<AppDatabase>;
  if (!Array.isArray(candidate.classes)) return null;

  const classes = sortClassesAlphabetically(
    candidate.classes
      .map((c) => sanitizeClass(c))
      .filter((c): c is SchoolClass => c !== null)
  );

  const activeClassId =
    candidate.activeClassId && classes.some((c) => c.id === candidate.activeClassId)
      ? candidate.activeClassId
      : classes[0]?.id ?? null;

  return {
    version: 1,
    updatedAt:
      typeof candidate.updatedAt === 'string'
        ? candidate.updatedAt
        : new Date().toISOString(),
    activeClassId,
    classes,
  };
}

interface LocalStorageMirrorSnapshot {
  db: AppDatabase;
  revision: number | null;
  isSeed: boolean;
}

function readLocalStorageMirrorSnapshot(): LocalStorageMirrorSnapshot | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = safeJsonParse(raw) as Record<string, unknown> | null;
    const validated = validateDatabase(parsed);
    if (!validated) return null;
    const rawRev = parsed?._revision;
    const revision =
      typeof rawRev === 'number' && Number.isFinite(rawRev) ? rawRev : null;
    const isSeed = Boolean(parsed?._isSeed);
    return { db: validated, revision, isSeed };
  } catch {
    return null;
  }
}

/**
 * Reads a previously saved database from localStorage without ever overwriting
 * or mutating storage. Used strictly for legacy migration and emergency recovery.
 */
export function readLegacyLocalStorageDatabase(): AppDatabase | null {
  return readLocalStorageMirrorSnapshot()?.db ?? null;
}

/**
 * Best-effort synchronous mirror to localStorage used strictly as a crash/beforeunload
 * safety net alongside IndexedDB. Includes the monotonic revision counter so recovery
 * never relies on unreliable device wall-clock timestamps.
 */
export function saveDatabase(
  db: AppDatabase,
  revision = 1,
  isSeed = false
): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...db,
        _revision: revision,
        _isSeed: isSeed,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function readUiStateFromLocalStorage(): PersistedUiState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_UI_STATE };
    }
    const raw = window.localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UI_STATE };
    return sanitizeUiState(safeJsonParse(raw));
  } catch {
    return { ...DEFAULT_UI_STATE };
  }
}

export function saveUiStateToLocalStorage(uiState: PersistedUiState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      UI_STATE_STORAGE_KEY,
      JSON.stringify(sanitizeUiState(uiState))
    );
  } catch {
    // Ignore localStorage quota errors for UI preferences
  }
}

export interface InitialLoadResult {
  db: AppDatabase;
  revision: number;
  uiState: PersistedUiState;
  isFirstLaunch: boolean;
}

function validateSnapshot(
  snapshot: MainDatabaseSnapshot | null
): MainDatabaseSnapshot | null {
  if (!snapshot) return null;
  const validated = validateDatabase(snapshot.db);
  if (!validated) return null;
  return {
    ...snapshot,
    db: validated,
  };
}

/**
 * Startup loading sequence:
 * 1. Requests durable browser storage permission (best-effort)
 * 2. Reads main database snapshot from IndexedDB (falling back to atomic previous snapshot
 *    if main record was ever corrupted; throws on IndexedDB open/read error without deleting data)
 * 3. Uses revision-guarded reconciliation with localStorage mirror (NEVER compares wall-clock
 *    timestamps, preventing stale future-dated seed snapshots from overwriting user data)
 * 4. Creates demo seed data ONLY when zero valid saved data exists anywhere
 */
export async function loadInitialAppState(): Promise<InitialLoadResult> {
  void requestPersistentStorage();

  const rawIdbSnapshot = await readMainDatabaseSnapshotFromIndexedDB();
  let idbSnapshot = validateSnapshot(rawIdbSnapshot);

  // If main record existed in IndexedDB but failed validation, try atomic previous snapshot
  if (rawIdbSnapshot && !idbSnapshot) {
    const previousSnapshot = validateSnapshot(
      await readPreviousDatabaseSnapshotFromIndexedDB().catch(() => null)
    );
    if (previousSnapshot) {
      idbSnapshot = previousSnapshot;
    } else {
      throw new Error(
        'I dati trovati in IndexedDB hanno una struttura non valida. Nessun dato è stato eliminato o sovrascritto.'
      );
    }
  }

  const lsMirror = readLocalStorageMirrorSnapshot();
  const uiState = readUiStateFromLocalStorage();

  // Case 1: Both IndexedDB and localStorage mirror exist
  if (idbSnapshot && lsMirror) {
    // Promote localStorage ONLY if it carries a strictly higher monotonic revision
    // (e.g. an emergency synchronous beforeunload save completed milliseconds before tab close)
    const mirrorIsStrictlyNewer =
      lsMirror.revision !== null &&
      !lsMirror.isSeed &&
      lsMirror.revision > idbSnapshot.revision;

    if (mirrorIsStrictlyNewer && lsMirror.revision !== null) {
      const committed = await writeMainDatabaseSnapshotToIndexedDB(
        lsMirror.db,
        lsMirror.revision,
        { isSeed: false, allowSameRevision: true }
      );
      return {
        db: committed.db,
        revision: committed.revision,
        uiState,
        isFirstLaunch: false,
      };
    }

    // IndexedDB is primary source of truth — refresh localStorage mirror so stale data cannot linger
    saveDatabase(idbSnapshot.db, idbSnapshot.revision, idbSnapshot.isSeed);
    return {
      db: idbSnapshot.db,
      revision: idbSnapshot.revision,
      uiState,
      isFirstLaunch: false,
    };
  }

  // Case 2: Saved data exists in IndexedDB (primary archive)
  if (idbSnapshot) {
    saveDatabase(idbSnapshot.db, idbSnapshot.revision, idbSnapshot.isSeed);
    return {
      db: idbSnapshot.db,
      revision: idbSnapshot.revision,
      uiState,
      isFirstLaunch: false,
    };
  }

  // Case 3: Existing user migrating from earlier localStorage-only version or recovering after IDB wipe
  if (lsMirror) {
    const targetRev = lsMirror.revision !== null ? Math.max(1, lsMirror.revision) : 1;
    const committed = await writeMainDatabaseSnapshotToIndexedDB(
      lsMirror.db,
      targetRev,
      { isSeed: lsMirror.isSeed, allowSameRevision: true }
    );
    saveDatabase(committed.db, committed.revision, committed.isSeed);
    return {
      db: committed.db,
      revision: committed.revision,
      uiState,
      isFirstLaunch: false,
    };
  }

  // Case 4: Very first launch ever (zero saved data anywhere) — initialize once with default data
  const seed = createSeedDatabase();
  const committed = await writeMainDatabaseSnapshotToIndexedDB(seed, 0, {
    isSeed: true,
    allowSameRevision: true,
  });
  saveDatabase(committed.db, committed.revision, true);
  saveUiStateToLocalStorage(uiState);
  return {
    db: committed.db,
    revision: committed.revision,
    uiState,
    isFirstLaunch: true,
  };
}

/**
 * Persists the full database immediately to IndexedDB (primary archive)
 * with monotonic revision protection, and updates the synchronous localStorage mirror.
 */
export function persistDatabaseImmediately(
  db: AppDatabase,
  revision: number
): Promise<MainDatabaseSnapshot> {
  saveDatabase(db, revision, false);
  return writeMainDatabaseSnapshotToIndexedDB(db, revision, { isSeed: false });
}

/**
 * Reads the latest committed snapshot from IndexedDB (used for cross-tab sync).
 */
export async function readLatestCommittedDatabase(): Promise<{
  db: AppDatabase;
  revision: number;
} | null> {
  const snapshot = validateSnapshot(
    await readMainDatabaseSnapshotFromIndexedDB().catch(() => null)
  );
  if (!snapshot) return null;
  return { db: snapshot.db, revision: snapshot.revision };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function exportDatabaseBackupJson(db: AppDatabase): void {
  const now = new Date();
  const exportedAt = now.toISOString();
  const payload = JSON.stringify(
    {
      ...db,
      exportedAt,
      application: 'TestMark',
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const fileName = `TestMark_Backup_${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}.json`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ParsedBackupFileResult {
  db: AppDatabase;
  fileName: string;
  exportedAt: string;
}

function validateStrictBackupPayload(raw: unknown): ParsedBackupFileResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;

  if (candidate.version !== undefined && candidate.version !== 1) {
    throw new Error(
      'Versione del backup non compatibile con questa versione di TestMark.'
    );
  }

  if (
    candidate.application !== undefined &&
    candidate.application !== 'TestMark'
  ) {
    return null;
  }

  if (!Array.isArray(candidate.classes)) return null;

  // Reject unrelated empty JSON objects that happen to have { classes: [] }
  if (
    candidate.classes.length === 0 &&
    candidate.version !== 1 &&
    candidate.application !== 'TestMark'
  ) {
    return null;
  }

  // Verify every class entry has valid core structure (never silently drop corrupted classes)
  for (const clsRaw of candidate.classes) {
    if (!clsRaw || typeof clsRaw !== 'object' || Array.isArray(clsRaw)) {
      return null;
    }
    const cls = clsRaw as Record<string, unknown>;
    if (
      typeof cls.id !== 'string' ||
      !cls.id.trim() ||
      typeof cls.name !== 'string' ||
      !cls.name.trim()
    ) {
      return null;
    }
    if (cls.activities !== undefined) {
      if (!Array.isArray(cls.activities)) return null;
      for (const actRaw of cls.activities) {
        if (!actRaw || typeof actRaw !== 'object' || Array.isArray(actRaw)) {
          return null;
        }
        const act = actRaw as Record<string, unknown>;
        if (
          typeof act.id !== 'string' ||
          !act.id.trim() ||
          typeof act.title !== 'string' ||
          typeof act.category !== 'string' ||
          !CATEGORY_ORDER.includes(act.category as ActivityCategory)
        ) {
          return null;
        }
      }
    }
    if (cls.students !== undefined) {
      if (!Array.isArray(cls.students)) return null;
      for (const stuRaw of cls.students) {
        if (!stuRaw || typeof stuRaw !== 'object' || Array.isArray(stuRaw)) {
          return null;
        }
        const stu = stuRaw as Record<string, unknown>;
        if (
          typeof stu.id !== 'string' ||
          !stu.id.trim() ||
          (typeof stu.lastName !== 'string' && typeof stu.firstName !== 'string')
        ) {
          return null;
        }
        if (stu.records !== undefined) {
          if (
            !stu.records ||
            typeof stu.records !== 'object' ||
            Array.isArray(stu.records)
          ) {
            return null;
          }
          for (const [recKey, recVal] of Object.entries(
            stu.records as Record<string, unknown>
          )) {
            if (FORBIDDEN_OBJECT_KEYS.has(recKey)) return null;
            if (
              typeof recVal !== 'string' ||
              !VALID_COMPLETION_STATUSES.has(recVal as CompletionStatus)
            ) {
              return null;
            }
          }
        }
        if (stu.archivedHistory !== undefined) {
          if (!Array.isArray(stu.archivedHistory)) return null;
          for (const histRaw of stu.archivedHistory) {
            if (!histRaw || typeof histRaw !== 'object' || Array.isArray(histRaw)) {
              return null;
            }
            const hist = histRaw as Record<string, unknown>;
            if (
              typeof hist.id !== 'string' ||
              !hist.id.trim() ||
              typeof hist.sourceClassName !== 'string' ||
              typeof hist.activityId !== 'string' ||
              typeof hist.activityTitle !== 'string' ||
              typeof hist.category !== 'string' ||
              !CATEGORY_ORDER.includes(hist.category as ActivityCategory) ||
              typeof hist.status !== 'string' ||
              !VALID_RECORDED_STATUSES.has(hist.status as RecordedStatus)
            ) {
              return null;
            }
          }
        }
      }
    }
  }

  const validated = validateDatabase(raw);
  if (!validated) return null;

  const exportedAt =
    typeof candidate.exportedAt === 'string' && candidate.exportedAt.trim()
      ? candidate.exportedAt
      : validated.updatedAt;

  return {
    db: validated,
    fileName: '',
    exportedAt,
  };
}

export async function parseBackupFileWithMeta(
  file: File
): Promise<ParsedBackupFileResult> {
  if (file.name && !file.name.toLowerCase().endsWith('.json')) {
    throw new Error(
      'Formato non supportato. Seleziona un file di backup TestMark in formato .json.'
    );
  }

  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      'Il file di backup supera la dimensione massima consentita (15 MB).'
    );
  }

  const text = await file.text();
  if (!text.trim()) {
    throw new Error('Il file selezionato è vuoto.');
  }

  let parsed: unknown;
  try {
    parsed = safeJsonParse(text);
  } catch {
    throw new Error(
      'Il file selezionato non è un file JSON valido oppure è danneggiato.'
    );
  }

  const result = validateStrictBackupPayload(parsed);
  if (!result) {
    throw new Error(
      'Struttura del backup non riconosciuta o non compatibile. Seleziona un file esportato da TestMark.'
    );
  }

  return {
    ...result,
    fileName: file.name,
  };
}

export async function parseBackupFile(file: File): Promise<AppDatabase> {
  const result = await parseBackupFileWithMeta(file);
  return result.db;
}
