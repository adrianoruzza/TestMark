import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderPlus,
  HardDriveDownload,
  HardDriveUpload,
  Pencil,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { AppDatabase, SchoolClass } from '../types';
import { evaluateStudent, sortClassesAlphabetically } from '../utils/calculations';
import { exportAllClassesToExcel, exportClassToExcel } from '../utils/excelExport';
import { exportDatabaseBackupJson, parseBackupFile } from '../utils/storage';

interface ArchiveSettingsViewProps {
  db: AppDatabase;
  onCreateClass: () => void;
  onRenameClass: (cls: SchoolClass, newName: string) => void;
  onEditClass: (cls: SchoolClass) => void;
  onRequestDeleteClass: (cls: SchoolClass) => void;
  onOpenClass: (classId: string) => void;
  onRestoreBackup: (backup: AppDatabase, mode: 'replace' | 'merge') => void;
}

export const ArchiveSettingsView: React.FC<ArchiveSettingsViewProps> = ({
  db,
  onCreateClass,
  onRenameClass,
  onEditClass,
  onRequestDeleteClass,
  onOpenClass,
  onRestoreBackup,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingBackup, setPendingBackup] = useState<AppDatabase | null>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [backupError, setBackupError] = useState('');

  const [renamingClassId, setRenamingClassId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState('');

  const sortedClasses = useMemo(
    () => sortClassesAlphabetically(db.classes),
    [db.classes]
  );

  const startInlineRename = (cls: SchoolClass) => {
    setRenamingClassId(cls.id);
    setRenameDraft(cls.name);
    setRenameError('');
  };

  const cancelInlineRename = () => {
    setRenamingClassId(null);
    setRenameDraft('');
    setRenameError('');
  };

  const submitInlineRename = (cls: SchoolClass) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Inserisci un nome valido.');
      return;
    }

    const isDuplicate = db.classes.some(
      (other) =>
        other.id !== cls.id &&
        other.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setRenameError(`Esiste già una classe "${trimmed}".`);
      return;
    }

    if (trimmed !== cls.name) {
      onRenameClass(cls, trimmed);
    }
    cancelInlineRename();
  };

  const handleSelectBackupFile = async (file: File) => {
    setBackupError('');
    try {
      const parsed = await parseBackupFile(file);
      setPendingBackup(parsed);
      setBackupFileName(file.name);
    } catch (err) {
      setPendingBackup(null);
      setBackupError(
        err instanceof Error ? err.message : 'Errore durante la lettura del backup.'
      );
    }
  };

  const formattedLastSaved = (() => {
    try {
      return new Date(db.updatedAt).toLocaleString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '—';
    }
  })();

  const totalStudents = sortedClasses.reduce((sum, c) => sum + c.students.length, 0);
  const totalActivities = sortedClasses.reduce((sum, c) => sum + c.activities.length, 0);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 px-2.5 py-2.5 sm:px-4 sm:py-3">
      {/* Classes Archive Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Archivio classi ({sortedClasses.length})
            </h2>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono text-slate-600 tabular-nums">
              {totalStudents} studenti · {totalActivities} attività
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] text-slate-500">
              Ultimo salvataggio:{' '}
              <span className="font-mono text-slate-700 tabular-nums">
                {formattedLastSaved}
              </span>
            </span>
            <button
              type="button"
              onClick={onCreateClass}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Nuova classe</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[660px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-3.5 py-2">Classe</th>
                <th className="px-3 py-2">Anno</th>
                <th className="px-3 py-2 text-right">Studenti</th>
                <th className="px-3 py-2 text-right">Attività</th>
                <th className="px-3 py-2">Minimi (G/O/P)</th>
                <th className="px-3 py-2">In regola</th>
                <th className="px-3.5 py-2 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedClasses.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    Nessuna classe creata. Clicca su &quot;Nuova classe&quot; per iniziare.
                  </td>
                </tr>
              ) : (
                sortedClasses.map((cls) => {
                  const okCount = cls.students.filter(
                    (s) => evaluateStudent(s, cls).allRequirementsMet
                  ).length;
                  const isRenaming = renamingClassId === cls.id;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2">
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              submitInlineRename(cls);
                            }}
                            className="flex flex-col gap-1"
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => {
                                  setRenameDraft(e.target.value);
                                  setRenameError('');
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelInlineRename();
                                  }
                                }}
                                autoFocus
                                aria-label={`Nuovo nome per la classe ${cls.name}`}
                                className="h-7 w-28 rounded border border-blue-500 bg-white px-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:w-36"
                              />
                              <button
                                type="submit"
                                title="Salva nuovo nome"
                                aria-label="Conferma rinomina classe"
                                className="inline-flex h-7 w-7 items-center justify-center rounded bg-blue-700 text-white hover:bg-blue-800"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={cancelInlineRename}
                                title="Annulla rinomina"
                                aria-label="Annulla rinomina classe"
                                className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {renameError && (
                              <span className="text-[11px] font-medium text-rose-700">
                                {renameError}
                              </span>
                            )}
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenClass(cls.id)}
                            className="font-semibold text-blue-700 hover:underline"
                          >
                            Classe {cls.name}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600 tabular-nums">
                        {cls.schoolYear}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs text-slate-800 tabular-nums">
                        {cls.students.length}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs text-slate-800 tabular-nums">
                        {cls.activities.length}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-700 tabular-nums">
                        {cls.minimums.COMPITO_GRAFICO}/{cls.minimums.INTERROGAZIONE_ORALE}/
                        {cls.minimums.CONSEGNA_PRATICO}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs tabular-nums">
                        <span
                          className={
                            cls.students.length > 0 && okCount === cls.students.length
                              ? 'font-semibold text-emerald-700'
                              : 'text-slate-700'
                          }
                        >
                          {okCount}/{cls.students.length}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startInlineRename(cls)}
                            title={`Rinomina classe ${cls.name}`}
                            aria-label={`Rinomina classe ${cls.name}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="hidden md:inline">Rinomina</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditClass(cls)}
                            title="Impostazioni e minimi"
                            aria-label={`Impostazioni classe ${cls.name}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                            <span className="hidden md:inline">Minimi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => exportClassToExcel(cls)}
                            title={`Esporta classe ${cls.name} in Excel`}
                            aria-label={`Esporta classe ${cls.name} in Excel`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                            <span className="hidden md:inline">Excel</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteClass(cls)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-rose-700 hover:bg-rose-50"
                            title={`Elimina classe ${cls.name}`}
                            aria-label={`Elimina classe ${cls.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Compact Export & Backup Two-Column Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Excel Export */}
        <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Esportazione Excel completa (.xlsx)
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              File multi-foglio con <strong>Resoconto Generale</strong> e una scheda per ciascuna classe, con conteggi per categoria e carenze.
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={db.classes.length === 0}
              onClick={() => exportAllClassesToExcel(db.classes)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Esporta tutte le classi (.xlsx)
            </button>
          </div>
        </section>

        {/* Full JSON Backup & Restore */}
        <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <div className="flex items-center gap-2">
              <HardDriveDownload className="h-4 w-4 text-blue-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Backup e ripristino archivio (.json)
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Copia integrale di classi, studenti, attività, minimi e storico trasferimenti, ripristinabile su qualsiasi browser.
            </p>

            {backupError && (
              <div className="mt-2.5 flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>{backupError}</span>
              </div>
            )}

            {pendingBackup && (
              <div className="mt-3 space-y-2 rounded-md border border-blue-200 bg-blue-50/60 p-3 text-xs text-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-blue-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-blue-700" />
                  Backup: {backupFileName} ({pendingBackup.classes.length} classi)
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreBackup(pendingBackup, 'replace');
                      setPendingBackup(null);
                    }}
                    className="rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    Sostituisci archivio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreBackup(pendingBackup, 'merge');
                      setPendingBackup(null);
                    }}
                    className="rounded-md border border-blue-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 whitespace-nowrap"
                  >
                    Aggiungi classi
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackup(null)}
                    className="rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60"
                  >
                    Annulla
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => exportDatabaseBackupJson(db)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <HardDriveDownload className="h-3.5 w-3.5" />
              Scarica backup (.json)
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectBackupFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              Ripristina
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
