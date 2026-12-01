import { AppDatabase } from '../types';
import {
  FileSystemDirectoryHandleLike,
  FileSystemFileHandleLike,
  clearBackupDirectoryHandle,
  readBackupDirectoryHandle,
  writeBackupDirectoryHandle,
} from './indexedDbStorage';
import {
  MAX_BACKUP_FILE_BYTES,
  ParsedBackupFileResult,
  PersistedUiState,
  parseBackupFileWithMeta,
} from './storage';

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandleLike>;
}

export type DiskBackupResult =
  | {
      status: 'saved_to_folder';
      folderName: string;
      fileName: string;
      timestamp: string;
    }
  | {
      status: 'downloaded_fallback';
      fileName: string;
      timestamp: string;
      reason: 'unsupported_browser' | 'iframe_restricted';
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'permission_or_folder_error';
      folderName?: string;
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export type FolderLatestBackupResult =
  | {
      status: 'found';
      parsed: ParsedBackupFileResult;
      folderName?: string;
      effectiveTimestampMs: number;
      timestampSource: 'filename' | 'metadata' | 'file_mtime';
      scannedCount: number;
      skippedCount: number;
    }
  | {
      status: 'empty_folder';
      folderName?: string;
    }
  | {
      status: 'no_valid_backups';
      folderName?: string;
      scannedCount: number;
      skippedCount: number;
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'fallback_needed';
      reason: 'unsupported_browser' | 'iframe_restricted';
    }
  | {
      status: 'error';
      message: string;
    };

const CANONICAL_BACKUP_REGEX =
  /^TestMark_Backup_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?: \(\d+\))?\.json$/i;
const LEGACY_BACKUP_REGEX =
  /^registro-prove-backup-(\d{4})-(\d{2})-(\d{2})(?: \(\d+\))?\.json$/i;
const IGNORED_TEMP_EXTENSIONS = [
  '.tmp',
  '.temp',
  '.part',
  '.crdownload',
  '.download',
  '.bak',
  '.swp',
];
const MAX_FOLDER_JSON_CANDIDATES = 250;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildBackupFilename(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = pad2(now.getMonth() + 1);
  const day = pad2(now.getDate());
  const hours = pad2(now.getHours());
  const minutes = pad2(now.getMinutes());
  const seconds = pad2(now.getSeconds());
  return `TestMark_Backup_${year}-${month}-${day}_${hours}-${minutes}-${seconds}.json`;
}

export function formatBackupDateTime(now: Date = new Date()): string {
  const day = pad2(now.getDate());
  const month = pad2(now.getMonth() + 1);
  const year = now.getFullYear();
  const hours = pad2(now.getHours());
  const minutes = pad2(now.getMinutes());
  const seconds = pad2(now.getSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

export function buildFullBackupJson(
  db: AppDatabase,
  uiState: PersistedUiState,
  now: Date = new Date()
): string {
  return JSON.stringify(
    {
      ...db,
      uiState,
      exportedAt: now.toISOString(),
      application: 'TestMark',
    },
    null,
    2
  );
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
  );
}

/**
 * Returns true if the filename represents a hidden, temporary, partial,
 * or non-JSON file that must be ignored when scanning a backup folder.
 */
export function isIgnoredBackupFolderEntry(fileName: string): boolean {
  const trimmed = fileName.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('.') || trimmed.startsWith('~$')) return true;
  const lower = trimmed.toLowerCase();
  if (IGNORED_TEMP_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return true;
  }
  return !lower.endsWith('.json');
}

/**
 * Extracts a reliable local timestamp (ms since epoch) encoded in a TestMark
 * backup filename (`TestMark_Backup_AAAA-MM-GG_HH-MM-SS.json` or legacy
 * `registro-prove-backup-AAAA-MM-GG.json`). Returns null if the filename does
 * not carry a valid encoded date.
 */
export function extractTimestampFromBackupFilename(fileName: string): number | null {
  const canonical = CANONICAL_BACKUP_REGEX.exec(fileName.trim());
  if (canonical) {
    const year = Number(canonical[1]);
    const month = Number(canonical[2]);
    const day = Number(canonical[3]);
    const hour = Number(canonical[4]);
    const minute = Number(canonical[5]);
    const second = Number(canonical[6]);
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return null;
    }
    const d = new Date(year, month - 1, day, hour, minute, second, 0);
    if (
      d.getFullYear() !== year ||
      d.getMonth() !== month - 1 ||
      d.getDate() !== day
    ) {
      return null;
    }
    return d.getTime();
  }

  const legacy = LEGACY_BACKUP_REGEX.exec(fileName.trim());
  if (legacy) {
    const year = Number(legacy[1]);
    const month = Number(legacy[2]);
    const day = Number(legacy[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (
      d.getFullYear() !== year ||
      d.getMonth() !== month - 1 ||
      d.getDate() !== day
    ) {
      return null;
    }
    return d.getTime();
  }

  return null;
}

function parseReliableIsoTimestamp(raw: string | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  // Sanity bounds: year 2000 to year 2100
  if (ms < 946684800000 || ms > 4102444800000) return null;
  return ms;
}

/**
 * Automatically scans a list of files (from `showDirectoryPicker` or a folder
 * `<input webkitdirectory>` fallback), ignores temporary/corrupted/incompatible
 * files, and returns the most recent valid TestMark backup.
 */
export async function selectLatestBackupFromFiles(
  files: Iterable<File> | FileList,
  folderName?: string
): Promise<FolderLatestBackupResult> {
  const allFiles = Array.from(files);
  if (allFiles.length === 0) {
    return { status: 'empty_folder', folderName };
  }

  const candidates: {
    file: File;
    filenameTimestamp: number | null;
    preSortScore: number;
  }[] = [];

  let skippedCount = 0;

  for (const file of allFiles) {
    // When webkitdirectory is used, ignore files nested inside deeper subdirectories
    // (webkitRelativePath is "Folder/file.json" for direct children, "Folder/Sub/file.json" for nested)
    const relPath = (file as File & { webkitRelativePath?: string })
      .webkitRelativePath;
    if (relPath) {
      const depth = relPath.split('/').filter(Boolean).length;
      if (depth > 2) {
        skippedCount += 1;
        continue;
      }
    }

    if (
      isIgnoredBackupFolderEntry(file.name) ||
      file.size === 0 ||
      file.size > MAX_BACKUP_FILE_BYTES
    ) {
      skippedCount += 1;
      continue;
    }

    const filenameTimestamp = extractTimestampFromBackupFilename(file.name);
    const mtime =
      typeof file.lastModified === 'number' && Number.isFinite(file.lastModified)
        ? file.lastModified
        : 0;

    candidates.push({
      file,
      filenameTimestamp,
      preSortScore: filenameTimestamp ?? mtime,
    });
  }

  if (candidates.length === 0) {
    return {
      status: 'no_valid_backups',
      folderName,
      scannedCount: allFiles.length,
      skippedCount,
    };
  }

  // Pre-sort newest candidates first and cap total JSON parses for safety
  candidates.sort((a, b) => {
    if (b.preSortScore !== a.preSortScore) {
      return b.preSortScore - a.preSortScore;
    }
    return b.file.name.localeCompare(a.file.name);
  });

  const bounded = candidates.slice(0, MAX_FOLDER_JSON_CANDIDATES);
  skippedCount += candidates.length - bounded.length;

  let best: {
    parsed: ParsedBackupFileResult;
    effectiveTimestampMs: number;
    metadataTimestampMs: number;
    fileMtimeMs: number;
    timestampSource: 'filename' | 'metadata' | 'file_mtime';
  } | null = null;

  for (const candidate of bounded) {
    let parsed: ParsedBackupFileResult;
    try {
      parsed = await parseBackupFileWithMeta(candidate.file);
    } catch {
      skippedCount += 1;
      continue;
    }

    const metadataMs =
      parseReliableIsoTimestamp(parsed.exportedAt) ??
      parseReliableIsoTimestamp(parsed.db.updatedAt);
    const fileMtimeMs =
      typeof candidate.file.lastModified === 'number' &&
      Number.isFinite(candidate.file.lastModified)
        ? candidate.file.lastModified
        : 0;

    let effectiveTimestampMs: number;
    let timestampSource: 'filename' | 'metadata' | 'file_mtime';

    if (candidate.filenameTimestamp !== null) {
      effectiveTimestampMs = candidate.filenameTimestamp;
      timestampSource = 'filename';
    } else if (metadataMs !== null) {
      effectiveTimestampMs = metadataMs;
      timestampSource = 'metadata';
    } else {
      effectiveTimestampMs = fileMtimeMs;
      timestampSource = 'file_mtime';
    }

    const isBetter =
      best === null ||
      effectiveTimestampMs > best.effectiveTimestampMs ||
      (effectiveTimestampMs === best.effectiveTimestampMs &&
        (metadataMs ?? 0) > best.metadataTimestampMs) ||
      (effectiveTimestampMs === best.effectiveTimestampMs &&
        (metadataMs ?? 0) === best.metadataTimestampMs &&
        fileMtimeMs > best.fileMtimeMs) ||
      (effectiveTimestampMs === best.effectiveTimestampMs &&
        (metadataMs ?? 0) === best.metadataTimestampMs &&
        fileMtimeMs === best.fileMtimeMs &&
        parsed.fileName.localeCompare(best.parsed.fileName) > 0);

    if (isBetter) {
      best = {
        parsed,
        effectiveTimestampMs,
        metadataTimestampMs: metadataMs ?? 0,
        fileMtimeMs,
        timestampSource,
      };
    }
  }

  if (!best) {
    return {
      status: 'no_valid_backups',
      folderName,
      scannedCount: allFiles.length,
      skippedCount,
    };
  }

  return {
    status: 'found',
    parsed: best.parsed,
    folderName,
    effectiveTimestampMs: best.effectiveTimestampMs,
    timestampSource: best.timestampSource,
    scannedCount: allFiles.length,
    skippedCount,
  };
}

/**
 * Opens the device's native folder picker (`showDirectoryPicker`) in read-only mode,
 * scans the selected folder, and automatically identifies the most recent valid
 * TestMark backup without asking the user to pick an individual file.
 */
export async function pickLatestBackupFromFolder(): Promise<FolderLatestBackupResult> {
  if (!supportsDirectoryPicker()) {
    return { status: 'fallback_needed', reason: 'unsupported_browser' };
  }

  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker!;
  let dirHandle: FileSystemDirectoryHandleLike;
  try {
    dirHandle = await picker({
      id: 'testmark-backups',
      mode: 'read',
    });
  } catch (err) {
    const name = getErrorName(err);
    if (name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (name === 'SecurityError') {
      return { status: 'fallback_needed', reason: 'iframe_restricted' };
    }
    return {
      status: 'error',
      message: `Impossibile aprire la cartella selezionata: ${getErrorMessage(err)}`,
    };
  }

  if (typeof dirHandle.values !== 'function') {
    return { status: 'fallback_needed', reason: 'unsupported_browser' };
  }

  const files: File[] = [];
  let totalEntries = 0;

  try {
    for await (const entry of dirHandle.values()) {
      if (entry.kind !== 'file') continue;
      totalEntries += 1;
      const fileEntry = entry as FileSystemFileHandleLike;
      if (isIgnoredBackupFolderEntry(fileEntry.name)) continue;
      if (typeof fileEntry.getFile !== 'function') continue;
      try {
        const file = await fileEntry.getFile();
        files.push(file);
      } catch {
        // Ignore unreadable/locked files inside the folder
      }
    }
  } catch (err) {
    return {
      status: 'error',
      message: `Errore durante la lettura della cartella "${dirHandle.name}": ${getErrorMessage(err)}`,
    };
  }

  if (totalEntries === 0) {
    return { status: 'empty_folder', folderName: dirHandle.name };
  }

  const result = await selectLatestBackupFromFiles(files, dirHandle.name);
  if (result.status === 'empty_folder') {
    return {
      status: 'no_valid_backups',
      folderName: dirHandle.name,
      scannedCount: totalEntries,
      skippedCount: totalEntries,
    };
  }
  if (result.status === 'no_valid_backups' || result.status === 'found') {
    const extraSkipped = Math.max(0, totalEntries - files.length);
    return {
      ...result,
      scannedCount: totalEntries,
      skippedCount: result.skippedCount + extraSkipped,
    };
  }
  return result;
}

function triggerClassicDownload(jsonContent: string, fileName: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function ensureReadWritePermission(
  handle: FileSystemDirectoryHandleLike
): Promise<boolean> {
  const options = { mode: 'readwrite' as const };
  if (typeof handle.queryPermission === 'function') {
    const current = await handle.queryPermission(options);
    if (current === 'granted') {
      return true;
    }
  }
  if (typeof handle.requestPermission === 'function') {
    const requested = await handle.requestPermission(options);
    return requested === 'granted';
  }
  // If browser omits permission query/request helpers, proceed and let write verify access
  return true;
}

async function writeFileToDirectory(
  handle: FileSystemDirectoryHandleLike,
  fileName: string,
  jsonContent: string
): Promise<void> {
  const fileHandle = await handle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(jsonContent);
  } finally {
    await writable.close();
  }
}

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name: unknown }).name);
  }
  return '';
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Saves a complete JSON backup directly to the user's chosen local disk folder
 * via the File System Access API, remembering the FileSystemDirectoryHandle in
 * IndexedDB for one-click automatic backups on subsequent clicks.
 *
 * Falls back to classic `<a download>` when `window.showDirectoryPicker` is not
 * supported (e.g. Firefox / Safari).
 */
export async function saveBackupToDisk(
  db: AppDatabase,
  uiState: PersistedUiState,
  options?: { forcePickDirectory?: boolean }
): Promise<DiskBackupResult> {
  const now = new Date();
  const fileName = buildBackupFilename(now);
  const timestamp = formatBackupDateTime(now);
  const jsonContent = buildFullBackupJson(db, uiState, now);

  if (!supportsDirectoryPicker()) {
    try {
      triggerClassicDownload(jsonContent, fileName);
      return {
        status: 'downloaded_fallback',
        fileName,
        timestamp,
        reason: 'unsupported_browser',
      };
    } catch (err) {
      return {
        status: 'error',
        message: `Impossibile scaricare il backup: ${getErrorMessage(err)}`,
      };
    }
  }

  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker!;
  let dirHandle: FileSystemDirectoryHandleLike | null = null;
  let pickedNow = false;

  if (!options?.forcePickDirectory) {
    try {
      dirHandle = await readBackupDirectoryHandle();
    } catch {
      dirHandle = null;
    }
  }

  // First time (or explicit folder re-selection): ask user to choose the folder
  if (!dirHandle) {
    try {
      dirHandle = await picker({
        id: 'testmark-backups',
        mode: 'readwrite',
      });
      pickedNow = true;
    } catch (err) {
      const name = getErrorName(err);
      if (name === 'AbortError') {
        return { status: 'cancelled' };
      }
      if (name === 'SecurityError') {
        // Cross-origin iframe restriction (e.g. embedded preview): fall back to download
        try {
          triggerClassicDownload(jsonContent, fileName);
          return {
            status: 'downloaded_fallback',
            fileName,
            timestamp,
            reason: 'iframe_restricted',
          };
        } catch (dlErr) {
          return {
            status: 'error',
            message: `Accesso alla cartella bloccato e download fallito: ${getErrorMessage(dlErr)}`,
          };
        }
      }
      return {
        status: 'error',
        message: `Impossibile selezionare la cartella di backup: ${getErrorMessage(err)}`,
      };
    }

    // Store handle in IndexedDB so subsequent clicks save automatically
    try {
      await writeBackupDirectoryHandle(dirHandle);
    } catch {
      // Non-fatal: still complete this backup write even if handle persistence fails
    }
  } else {
    // Subsequent clicks: verify permission without opening the folder picker
    try {
      const granted = await ensureReadWritePermission(dirHandle);
      if (!granted) {
        return {
          status: 'permission_or_folder_error',
          folderName: dirHandle.name,
          message: `Permesso di scrittura negato o revocato per la cartella "${dirHandle.name}". Scegli di nuovo la cartella di backup.`,
        };
      }
    } catch (err) {
      const name = getErrorName(err);
      if (
        name === 'NotFoundError' ||
        name === 'NotAllowedError' ||
        name === 'InvalidStateError'
      ) {
        await clearBackupDirectoryHandle().catch(() => {});
        return {
          status: 'permission_or_folder_error',
          folderName: dirHandle.name,
          message: `La cartella "${dirHandle.name}" non è più accessibile (${getErrorMessage(err)}). Scegli di nuovo la cartella.`,
        };
      }
      return {
        status: 'error',
        message: `Errore verifica permessi sulla cartella "${dirHandle.name}": ${getErrorMessage(err)}`,
      };
    }
  }

  // Write the actual backup file to disk
  try {
    await writeFileToDirectory(dirHandle, fileName, jsonContent);
    return {
      status: 'saved_to_folder',
      folderName: dirHandle.name,
      fileName,
      timestamp,
    };
  } catch (err) {
    const name = getErrorName(err);
    if (
      !pickedNow &&
      (name === 'NotFoundError' ||
        name === 'NotAllowedError' ||
        name === 'InvalidStateError')
    ) {
      await clearBackupDirectoryHandle().catch(() => {});
      return {
        status: 'permission_or_folder_error',
        folderName: dirHandle.name,
        message: `La cartella "${dirHandle.name}" non è più disponibile o i permessi sono stati revocati. Scegli di nuovo la cartella.`,
      };
    }
    return {
      status: 'error',
      message: `Errore durante la scrittura del backup in "${dirHandle.name}": ${getErrorMessage(err)}`,
    };
  }
}
