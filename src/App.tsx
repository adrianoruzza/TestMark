import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  FolderOpen,
  FolderSync,
  Loader2,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import { ActivityModal } from './components/ActivityModal';
import { ArchiveSettingsView } from './components/ArchiveSettingsView';
import { ClassSettingsModal } from './components/ClassSettingsModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { MoveCopyStudentModal } from './components/MoveCopyStudentModal';
import { PWAInstallButton, PWAStatusOverlay } from './components/PWAControls';
import { RegisterTable } from './components/RegisterTable';
import { ResocontoView } from './components/ResocontoView';
import { StudentHistoryModal } from './components/StudentHistoryModal';
import { StudentModal } from './components/StudentModal';
import { useUndoableDatabase } from './hooks/useUndoableDatabase';
import {
  Activity,
  ActivityCategory,
  AppDatabase,
  AppView,
  CATEGORY_META,
  CATEGORY_ORDER,
  CategoryMinimums,
  CompletionStatus,
  STATUS_META,
  SchoolClass,
  Student,
  generateId,
} from './types';
import {
  buildArchivedEntriesFromClass,
  evaluateStudent,
  sortClassesAlphabetically,
} from './utils/calculations';
import { saveBackupToDisk } from './utils/diskBackup';
import { exportClassToExcel } from './utils/excelExport';
import {
  PersistedUiState,
  parseBackupFileWithMeta,
  readUiStateFromLocalStorage,
  saveUiStateToLocalStorage,
} from './utils/storage';

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'danger' | 'primary';
  onConfirm: () => void;
}

interface ToastNotification {
  message: string;
  variant: 'success' | 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

const APP_ICON_URL = `${import.meta.env.BASE_URL}testmark-icon-192-v3.png?v=4`;

export default function App() {
  const initialUiRef = useRef<PersistedUiState | null>(null);
  if (initialUiRef.current === null) {
    initialUiRef.current = readUiStateFromLocalStorage();
  }

  const [view, setView] = useState<AppView>(initialUiRef.current.view);

  // Register filters
  const [searchQuery, setSearchQuery] = useState(initialUiRef.current.searchQuery);
  const [categoryFilter, setCategoryFilter] = useState<ActivityCategory | 'ALL'>(
    initialUiRef.current.categoryFilter
  );
  const [requirementFilter, setRequirementFilter] = useState<
    'ALL' | 'OK' | 'CARENZA'
  >(initialUiRef.current.requirementFilter);

  const uiStateRef = useRef<PersistedUiState>({
    view,
    searchQuery,
    categoryFilter,
    requirementFilter,
  });
  uiStateRef.current = {
    view,
    searchQuery,
    categoryFilter,
    requirementFilter,
  };

  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isLoadingBackup, setIsLoadingBackup] = useState(false);
  const quickBackupInputRef = useRef<HTMLInputElement>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback(
    (
      message: string,
      options?: {
        variant?: 'success' | 'info' | 'error';
        actionLabel?: string;
        onAction?: () => void;
      }
    ) => {
      setToast({
        message,
        variant: options?.variant ?? 'success',
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
    },
    []
  );

  const handlePersistError = useCallback(
    (message: string) => {
      showToast(message, { variant: 'error' });
    },
    [showToast]
  );

  const {
    status: dbStatus,
    loadError: dbLoadError,
    hasEmergencyFallback,
    retryLoad,
    recoverFromLocalFallback,
    saveStatus,
    lastSavedAt,
    saveError,
    retrySave,
    db,
    canUndo,
    canRedo,
    nextUndoLabel,
    nextRedoLabel,
    commitChange,
    setActiveClassId,
    undo,
    redo,
  } = useUndoableDatabase({
    getUiState: () => uiStateRef.current,
    onPersistError: handlePersistError,
  });

  // Persist view & filters in localStorage immediately when changed
  useEffect(() => {
    if (dbStatus !== 'ready') return;
    saveUiStateToLocalStorage({
      view,
      searchQuery,
      categoryFilter,
      requirementFilter,
    });
  }, [dbStatus, view, searchQuery, categoryFilter, requirementFilter]);

  const formattedLastSavedTime = useMemo(() => {
    if (!lastSavedAt) return '';
    try {
      return new Date(lastSavedAt).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  }, [lastSavedAt]);

  // Modals state
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);

  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [studentModalTab, setStudentModalTab] = useState<'manual' | 'import'>('manual');

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [classModalMode, setClassModalMode] = useState<'create' | 'edit'>('create');
  const [editingClassTarget, setEditingClassTarget] = useState<SchoolClass | null>(null);

  const [moveCopyOpen, setMoveCopyOpen] = useState(false);
  const [moveCopyStudentId, setMoveCopyStudentId] = useState<string | null>(null);

  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const duration =
      toast.actionLabel || toast.variant === 'error' ? 9000 : 4200;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        filterMenuRef.current &&
        !filterMenuRef.current.contains(e.target as Node)
      ) {
        setFilterMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [filterMenuOpen]);

  const handleQuickDiskBackup = useCallback(
    async (forcePickDirectory = false) => {
      if (isBackingUp || dbStatus !== 'ready') return;
      setIsBackingUp(true);
      try {
        const result = await saveBackupToDisk(db, uiStateRef.current, {
          forcePickDirectory,
        });

        switch (result.status) {
          case 'saved_to_folder':
            showToast(
              `Backup salvato in ${result.folderName} (${result.timestamp})`,
              { variant: 'success' }
            );
            break;
          case 'downloaded_fallback':
            showToast(
              result.reason === 'unsupported_browser'
                ? `Backup scaricato (${result.fileName}). Questo browser non supporta la cartella automatica: dovrai scegliere la cartella manualmente ogni volta.`
                : `Backup scaricato (${result.fileName}). In questa finestra il salvataggio diretto in cartella è bloccato dal browser: apri l’app direttamente nella propria scheda per la cartella automatica.`,
              { variant: 'info' }
            );
            break;
          case 'cancelled':
            showToast('Selezione cartella annullata.', { variant: 'info' });
            break;
          case 'permission_or_folder_error':
            showToast(result.message, {
              variant: 'error',
              actionLabel: 'Scegli cartella',
              onAction: () => {
                setToast(null);
                void handleQuickDiskBackup(true);
              },
            });
            break;
          case 'error':
            showToast(result.message, { variant: 'error' });
            break;
        }
      } finally {
        setIsBackingUp(false);
      }
    },
    [db, dbStatus, isBackingUp, showToast]
  );

  const handleOpenBackupFilePicker = useCallback(() => {
    if (isLoadingBackup || isBackingUp || dbStatus !== 'ready') return;
    quickBackupInputRef.current?.click();
  }, [dbStatus, isBackingUp, isLoadingBackup]);

  const handleQuickBackupFileSelected = useCallback(
    async (file: File) => {
      if (isLoadingBackup || dbStatus !== 'ready') return;
      setIsLoadingBackup(true);
      try {
        const parsed = await parseBackupFileWithMeta(file);
        const backupClasses = sortClassesAlphabetically(parsed.db.classes);
        const totalStudents = backupClasses.reduce(
          (sum, c) => sum + c.students.length,
          0
        );
        const totalActivities = backupClasses.reduce(
          (sum, c) => sum + c.activities.length,
          0
        );
        const formattedBackupDate = (() => {
          try {
            return new Date(parsed.exportedAt).toLocaleString('it-IT', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
          } catch {
            return '';
          }
        })();

        const applyBackup = () => {
          commitChange(`Ripristino backup (${parsed.fileName})`, () => ({
            ...parsed.db,
            classes: backupClasses,
            activeClassId:
              parsed.db.activeClassId &&
              backupClasses.some((c) => c.id === parsed.db.activeClassId)
                ? parsed.db.activeClassId
                : backupClasses[0]?.id ?? null,
            updatedAt: new Date().toISOString(),
          }));
          setSearchQuery('');
          setCategoryFilter('ALL');
          setRequirementFilter('ALL');
          setFilterMenuOpen(false);
          setHistoryStudentId(null);
          setActivityModalOpen(false);
          setEditingActivity(null);
          setStudentModalOpen(false);
          setClassModalOpen(false);
          setEditingClassTarget(null);
          setMoveCopyOpen(false);
          setMoveCopyStudentId(null);
          setConfirmState(null);
          showToast(`Backup "${parsed.fileName}" importato e salvato correttamente.`, {
            variant: 'success',
          });
        };

        const datePart = formattedBackupDate ? ` del ${formattedBackupDate}` : '';
        setConfirmState({
          title: 'Ripristinare il backup selezionato?',
          description: `I dati attualmente presenti in TestMark verranno sostituiti con "${parsed.fileName}"${datePart} (${backupClasses.length} classi, ${totalStudents} studenti, ${totalActivities} attività). Potrai comunque annullare con UNDO.`,
          confirmLabel: 'Ripristina backup',
          variant: 'danger',
          onConfirm: applyBackup,
        });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Il file selezionato non è un backup valido di TestMark. Nessun dato è stato modificato.',
          { variant: 'error' }
        );
      } finally {
        setIsLoadingBackup(false);
      }
    },
    [commitChange, dbStatus, isLoadingBackup, showToast]
  );

  const anyModalOpen =
    activityModalOpen ||
    studentModalOpen ||
    classModalOpen ||
    moveCopyOpen ||
    Boolean(historyStudentId) ||
    Boolean(confirmState);

  const handleUndo = useCallback(() => {
    const label = undo();
    if (label) {
      showToast(`Annullato: ${label}`);
    }
  }, [undo, showToast]);

  const handleRedo = useCallback(() => {
    const label = redo();
    if (label) {
      showToast(`Ripristinato: ${label}`);
    }
  }, [redo, showToast]);

  // Global keyboard shortcuts: Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [anyModalOpen, handleUndo, handleRedo]);

  const sortedClasses = useMemo(
    () => sortClassesAlphabetically(db.classes),
    [db.classes]
  );

  const activeClass = useMemo<SchoolClass | null>(() => {
    if (sortedClasses.length === 0) return null;
    return sortedClasses.find((c) => c.id === db.activeClassId) ?? sortedClasses[0];
  }, [sortedClasses, db.activeClassId]);

  const activeFilterCount =
    (categoryFilter !== 'ALL' ? 1 : 0) + (requirementFilter !== 'ALL' ? 1 : 0);

  const historyStudent = useMemo<Student | null>(() => {
    if (!activeClass || !historyStudentId) return null;
    return activeClass.students.find((s) => s.id === historyStudentId) ?? null;
  }, [activeClass, historyStudentId]);

  const activeClassStats = useMemo(() => {
    if (!activeClass) return { total: 0, ok: 0, carenze: 0 };
    const total = activeClass.students.length;
    const ok = activeClass.students.filter(
      (s) => evaluateStudent(s, activeClass).allRequirementsMet
    ).length;
    return { total, ok, carenze: total - ok };
  }, [activeClass]);

  const globalCarenzeCount = useMemo(() => {
    let count = 0;
    for (const cls of db.classes) {
      for (const stu of cls.students) {
        if (!evaluateStudent(stu, cls).allRequirementsMet) {
          count += 1;
        }
      }
    }
    return count;
  }, [db.classes]);

  const commitClassUpdate = useCallback(
    (classId: string, label: string, updater: (cls: SchoolClass) => SchoolClass) => {
      commitChange(label, (prev) => ({
        ...prev,
        classes: prev.classes.map((c) => (c.id === classId ? updater(c) : c)),
      }));
    },
    [commitChange]
  );

  // Class navigation (excluded from UNDO/REDO history)
  const handleSelectClass = (classId: string) => {
    setActiveClassId(classId);
    setSearchQuery('');
    setCategoryFilter('ALL');
    setRequirementFilter('ALL');
  };

  const handleOpenClassFromView = (classId: string) => {
    handleSelectClass(classId);
    setView('registro');
  };

  // Helper to update a class name while keeping archivedHistory references consistent
  const applyClassRenameAndSort = useCallback(
    (
      classes: SchoolClass[],
      targetClassId: string,
      oldName: string,
      updater: (cls: SchoolClass) => SchoolClass
    ): SchoolClass[] => {
      const updated = classes.map((c) => (c.id === targetClassId ? updater(c) : c));
      const renamedClass = updated.find((c) => c.id === targetClassId);
      const newName = renamedClass?.name ?? oldName;
      const oldLower = oldName.trim().toLowerCase();
      const nameChanged = oldLower !== newName.trim().toLowerCase();

      const withUpdatedReferences = nameChanged
        ? updated.map((cls) => ({
            ...cls,
            students: cls.students.map((stu) => {
              if (!stu.archivedHistory?.length) return stu;
              let touched = false;
              const nextHistory = stu.archivedHistory.map((entry) => {
                if (entry.sourceClassName.trim().toLowerCase() === oldLower) {
                  touched = true;
                  return { ...entry, sourceClassName: newName };
                }
                return entry;
              });
              return touched ? { ...stu, archivedHistory: nextHistory } : stu;
            }),
          }))
        : updated;

      return sortClassesAlphabetically(withUpdatedReferences);
    },
    []
  );

  // Class CRUD (recorded in UNDO/REDO history)
  const handleSaveClassSettings = (payload: {
    name: string;
    schoolYear: string;
    minimums: CategoryMinimums;
    includeArchivedInCount: boolean;
  }) => {
    if (classModalMode === 'create') {
      const newClass: SchoolClass = {
        id: generateId('cls'),
        name: payload.name,
        schoolYear: payload.schoolYear,
        minimums: payload.minimums,
        includeArchivedInCount: payload.includeArchivedInCount,
        activities: [],
        students: [],
        createdAt: new Date().toISOString(),
      };
      commitChange(`Classe ${newClass.name} creata`, (prev) => ({
        ...prev,
        activeClassId: newClass.id,
        classes: sortClassesAlphabetically([...prev.classes, newClass]),
      }));
      setView('registro');
      showToast(`Classe ${newClass.name} creata.`);
    } else if (editingClassTarget) {
      const oldName = editingClassTarget.name;
      commitChange(`Impostazioni classe ${payload.name}`, (prev) => ({
        ...prev,
        classes: applyClassRenameAndSort(
          prev.classes,
          editingClassTarget.id,
          oldName,
          (cls) => ({
            ...cls,
            name: payload.name,
            schoolYear: payload.schoolYear,
            minimums: payload.minimums,
            includeArchivedInCount: payload.includeArchivedInCount,
          })
        ),
      }));
      showToast(
        oldName !== payload.name
          ? `Classe rinominata da ${oldName} a ${payload.name}.`
          : `Impostazioni classe ${payload.name} aggiornate.`
      );
    }
    setClassModalOpen(false);
    setEditingClassTarget(null);
  };

  const handleRenameClass = (cls: SchoolClass, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === cls.name) return;
    const isDuplicate = db.classes.some(
      (other) =>
        other.id !== cls.id &&
        other.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      showToast(`Esiste già una classe chiamata "${trimmed}".`, {
        variant: 'error',
      });
      return;
    }

    commitChange(`Rinomina classe ${cls.name} → ${trimmed}`, (prev) => ({
      ...prev,
      classes: applyClassRenameAndSort(
        prev.classes,
        cls.id,
        cls.name,
        (target) => ({
          ...target,
          name: trimmed,
        })
      ),
    }));
    showToast(`Classe rinominata da ${cls.name} a ${trimmed}.`);
  };

  const handleRequestDeleteClass = (cls: SchoolClass) => {
    setConfirmState({
      title: `Eliminare la classe ${cls.name}?`,
      description: `Verranno rimossi ${cls.students.length} studenti e ${cls.activities.length} attività della classe ${cls.name}. Potrai comunque annullare con UNDO.`,
      confirmLabel: 'Elimina classe',
      variant: 'danger',
      onConfirm: () => {
        commitChange(`Eliminazione classe ${cls.name}`, (prev) => {
          const remaining = prev.classes.filter((c) => c.id !== cls.id);
          return {
            ...prev,
            classes: remaining,
            activeClassId:
              prev.activeClassId === cls.id
                ? remaining[0]?.id ?? null
                : prev.activeClassId,
          };
        });
        setClassModalOpen(false);
        setEditingClassTarget(null);
        setConfirmState(null);
        showToast(`Classe ${cls.name} eliminata.`);
      },
    });
  };

  // Activity CRUD
  const handleSaveActivity = (payload: {
    title: string;
    category: ActivityCategory;
    date: string;
    notes: string;
  }) => {
    if (!activeClass) return;

    if (editingActivity) {
      commitClassUpdate(
        activeClass.id,
        `Modifica attività "${payload.title}"`,
        (cls) => ({
          ...cls,
          activities: cls.activities.map((a) =>
            a.id === editingActivity.id
              ? {
                  ...a,
                  title: payload.title,
                  category: payload.category,
                  date: payload.date,
                  notes: payload.notes || undefined,
                }
              : a
          ),
        })
      );
      showToast(`Attività "${payload.title}" aggiornata.`);
    } else {
      const newActivity: Activity = {
        id: generateId('act'),
        title: payload.title,
        category: payload.category,
        date: payload.date,
        notes: payload.notes || undefined,
        createdAt: new Date().toISOString(),
      };
      commitClassUpdate(
        activeClass.id,
        `Nuova attività "${payload.title}"`,
        (cls) => ({
          ...cls,
          activities: [...cls.activities, newActivity],
        })
      );
      showToast(`Attività "${payload.title}" aggiunta.`);
    }
    setActivityModalOpen(false);
    setEditingActivity(null);
  };

  const handleRequestDeleteActivity = (activity: Activity) => {
    if (!activeClass) return;
    setConfirmState({
      title: `Eliminare l'attività "${activity.title}"?`,
      description: `Verrà rimossa la colonna "${activity.title}" e tutte le relative registrazioni nella classe ${activeClass.name}.`,
      confirmLabel: 'Elimina attività',
      variant: 'danger',
      onConfirm: () => {
        commitClassUpdate(
          activeClass.id,
          `Eliminazione attività "${activity.title}"`,
          (cls) => ({
            ...cls,
            activities: cls.activities.filter((a) => a.id !== activity.id),
            students: cls.students.map((stu) => {
              const nextRecords = { ...stu.records };
              delete nextRecords[activity.id];
              return { ...stu, records: nextRecords };
            }),
          })
        );
        setActivityModalOpen(false);
        setEditingActivity(null);
        setConfirmState(null);
        showToast(`Attività "${activity.title}" eliminata.`);
      },
    });
  };

  // Cell Status Update
  const handleUpdateStatus = useCallback(
    (studentId: string, activityId: string, status: CompletionStatus) => {
      if (!activeClass) return;
      const stu = activeClass.students.find((s) => s.id === studentId);
      const currentStatus = stu?.records[activityId] ?? 'PENDENTE';
      if (currentStatus === status) return;

      const label = stu
        ? `${stu.lastName} → ${STATUS_META[status].label}`
        : `Stato → ${STATUS_META[status].label}`;

      commitClassUpdate(activeClass.id, label, (cls) => ({
        ...cls,
        students: cls.students.map((s) => {
          if (s.id !== studentId) return s;
          const nextRecords = { ...s.records };
          if (status === 'PENDENTE') {
            delete nextRecords[activityId];
          } else {
            nextRecords[activityId] = status;
          }
          return { ...s, records: nextRecords };
        }),
      }));
    },
    [activeClass, commitClassUpdate]
  );

  const handleBulkSetActivityStatus = useCallback(
    (activityId: string, status: CompletionStatus, onlyPending: boolean) => {
      if (!activeClass) return;
      const act = activeClass.activities.find((a) => a.id === activityId);
      const label =
        status === 'SVOLTO'
          ? `Pendenti svolti (${act?.title || 'attività'})`
          : `Azzeramento colonna (${act?.title || 'attività'})`;

      commitClassUpdate(activeClass.id, label, (cls) => ({
        ...cls,
        students: cls.students.map((stu) => {
          const current = stu.records[activityId] ?? 'PENDENTE';
          if (onlyPending && current !== 'PENDENTE') return stu;
          const nextRecords = { ...stu.records };
          if (status === 'PENDENTE') {
            delete nextRecords[activityId];
          } else {
            nextRecords[activityId] = status;
          }
          return { ...stu, records: nextRecords };
        }),
      }));
      showToast(
        status === 'SVOLTO'
          ? 'Studenti pendenti segnati come Svolti.'
          : 'Colonna ripristinata a Non registrato.'
      );
    },
    [activeClass, commitClassUpdate, showToast]
  );

  // Student CRUD
  const handleAddStudents = (
    entries: { lastName: string; firstName: string; notes?: string }[]
  ) => {
    if (!activeClass || entries.length === 0) return;
    const now = new Date().toISOString();
    const created: Student[] = entries.map((e) => ({
      id: generateId('stu'),
      lastName: e.lastName,
      firstName: e.firstName,
      notes: e.notes,
      records: {},
      archivedHistory: [],
      createdAt: now,
    }));

    const label =
      created.length === 1
        ? `Aggiunto ${created[0].lastName} ${created[0].firstName}`
        : `Importati ${created.length} studenti in ${activeClass.name}`;

    commitClassUpdate(activeClass.id, label, (cls) => ({
      ...cls,
      students: [...cls.students, ...created],
    }));

    showToast(
      created.length === 1
        ? `Studente ${created[0].lastName} ${created[0].firstName} aggiunto.`
        : `${created.length} studenti aggiunti alla classe ${activeClass.name}.`
    );
  };

  const handleUpdateStudent = (
    studentId: string,
    payload: { lastName: string; firstName: string; notes: string }
  ) => {
    if (!activeClass) return;
    commitClassUpdate(
      activeClass.id,
      `Modifica studente ${payload.lastName} ${payload.firstName}`,
      (cls) => ({
        ...cls,
        students: cls.students.map((s) =>
          s.id === studentId
            ? {
                ...s,
                lastName: payload.lastName,
                firstName: payload.firstName,
                notes: payload.notes || undefined,
              }
            : s
        ),
      })
    );
    showToast('Dati dello studente aggiornati.');
  };

  const handleDeleteArchivedEntry = (studentId: string, archivedEntryId: string) => {
    if (!activeClass) return;
    commitClassUpdate(activeClass.id, 'Rimozione voce storico studente', (cls) => ({
      ...cls,
      students: cls.students.map((s) =>
        s.id === studentId
          ? {
              ...s,
              archivedHistory: s.archivedHistory.filter(
                (h) => h.id !== archivedEntryId
              ),
            }
          : s
      ),
    }));
  };

  const handleRequestDeleteStudent = (student: Student) => {
    if (!activeClass) return;
    setConfirmState({
      title: `Eliminare ${student.lastName} ${student.firstName}?`,
      description: `Lo studente e tutte le sue registrazioni nella classe ${activeClass.name} verranno rimossi.`,
      confirmLabel: 'Elimina studente',
      variant: 'danger',
      onConfirm: () => {
        commitClassUpdate(
          activeClass.id,
          `Eliminazione ${student.lastName} ${student.firstName}`,
          (cls) => ({
            ...cls,
            students: cls.students.filter((s) => s.id !== student.id),
          })
        );
        setHistoryStudentId(null);
        setConfirmState(null);
        showToast(`${student.lastName} ${student.firstName} eliminato.`);
      },
    });
  };

  // Move / Copy Student between classes preserving historical records
  const handleMoveCopyStudent = ({
    studentId,
    targetClassId,
    operation,
  }: {
    studentId: string;
    targetClassId: string;
    operation: 'move' | 'copy';
  }) => {
    if (!activeClass) return;
    const student = activeClass.students.find((s) => s.id === studentId);
    const targetClass = db.classes.find((c) => c.id === targetClassId);
    if (!student || !targetClass) return;

    const preservedHistory = buildArchivedEntriesFromClass(student, activeClass);

    const transferredStudent: Student = {
      id: operation === 'move' ? student.id : generateId('stu'),
      lastName: student.lastName,
      firstName: student.firstName,
      notes: student.notes,
      records: {},
      archivedHistory: preservedHistory,
      createdAt: student.createdAt,
    };

    const actionLabel =
      operation === 'move'
        ? `Spostato ${student.lastName} in ${targetClass.name}`
        : `Copiato ${student.lastName} in ${targetClass.name}`;

    commitChange(actionLabel, (prev) => ({
      ...prev,
      classes: prev.classes.map((cls) => {
        if (cls.id === activeClass.id && operation === 'move') {
          return {
            ...cls,
            students: cls.students.filter((s) => s.id !== student.id),
          };
        }
        if (cls.id === targetClassId) {
          return {
            ...cls,
            students: [...cls.students, transferredStudent],
          };
        }
        return cls;
      }),
    }));

    setMoveCopyOpen(false);
    setMoveCopyStudentId(null);
    showToast(
      operation === 'move'
        ? `${student.lastName} ${student.firstName} spostato in ${targetClass.name}.`
        : `${student.lastName} ${student.firstName} copiato in ${targetClass.name}.`
    );
  };

  // Backup restore
  const handleRestoreBackup = (backup: AppDatabase, mode: 'replace' | 'merge') => {
    if (mode === 'replace') {
      setConfirmState({
        title: 'Sostituire l’archivio attuale con il backup?',
        description: `Tutti i dati attuali verranno sostituiti con le ${backup.classes.length} classi del backup selezionato.`,
        confirmLabel: 'Sostituisci archivio',
        variant: 'danger',
        onConfirm: () => {
          const sortedBackupClasses = sortClassesAlphabetically(backup.classes);
          commitChange('Ripristino backup completo', () => ({
            ...backup,
            classes: sortedBackupClasses,
            activeClassId:
              backup.activeClassId &&
              sortedBackupClasses.some((c) => c.id === backup.activeClassId)
                ? backup.activeClassId
                : sortedBackupClasses[0]?.id ?? null,
            updatedAt: new Date().toISOString(),
          }));
          setConfirmState(null);
          showToast('Backup ripristinato correttamente.');
        },
      });
    } else {
      commitChange('Unione classi da backup', (prev) => {
        const existingNames = new Set(
          prev.classes.map((c) => c.name.trim().toLowerCase())
        );
        const importedClasses = backup.classes.map((c) => {
          let nextName = c.name;
          if (existingNames.has(nextName.trim().toLowerCase())) {
            nextName = `${c.name} (backup)`;
          }
          existingNames.add(nextName.trim().toLowerCase());
          return {
            ...c,
            id: generateId('cls'),
            name: nextName,
          };
        });
        const merged = sortClassesAlphabetically([
          ...prev.classes,
          ...importedClasses,
        ]);
        return {
          ...prev,
          classes: merged,
          activeClassId: prev.activeClassId ?? merged[0]?.id ?? null,
        };
      });
      showToast('Classi del backup aggiunte all’archivio.');
    }
  };

  const openCreateClassModal = () => {
    setClassModalMode('create');
    setEditingClassTarget(null);
    setClassModalOpen(true);
  };

  const openEditClassModal = (cls: SchoolClass) => {
    setClassModalMode('edit');
    setEditingClassTarget(cls);
    setClassModalOpen(true);
  };

  if (dbStatus === 'loading') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-slate-900">
        <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-white px-8 py-7 shadow-sm">
          <img
            src={APP_ICON_URL}
            alt="TestMark"
            className="h-16 w-16 rounded-xl object-contain"
          />
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700">
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
            <span>Caricamento dati...</span>
          </div>
        </div>
      </div>
    );
  }

  if (dbStatus === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-slate-900">
        <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <img
              src={APP_ICON_URL}
              alt="TestMark"
              className="h-10 w-10 shrink-0 rounded-lg object-contain"
            />
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Errore durante il caricamento dei dati
              </h1>
              <p className="text-xs text-slate-500">
                Nessun dato esistente è stato cancellato o sovrascritto.
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>
              {dbLoadError ||
                'Impossibile leggere i dati salvati da IndexedDB.'}
            </span>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {hasEmergencyFallback && (
              <button
                type="button"
                onClick={recoverFromLocalFallback}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                Apri copia locale
              </button>
            )}
            <button
              type="button"
              onClick={() => void retryLoad()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Riprova caricamento
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col bg-slate-50 text-slate-900 ${
        view === 'registro' ? 'h-screen overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Ultra-Compact Top Bar (44px) optimized for Tablet & Desktop */}
      <header className="no-print sticky top-0 z-40 shrink-0 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-11 max-w-[1600px] items-center justify-between gap-3 px-2.5 sm:gap-6 sm:px-4">
          {/* Zone 1: App Icon + Brand Title */}
          <button
            type="button"
            onClick={() => setView('registro')}
            className="inline-flex items-center gap-2 font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus:outline-none sm:text-base"
          >
            <img
              src={APP_ICON_URL}
              alt="TestMark"
              className="h-7 w-7 shrink-0 rounded object-contain"
            />
            <span>TestMark</span>
          </button>

          {/* Zone 2: Navigation Links */}
          <nav
            aria-label="Navigazione principale"
            className="flex items-center gap-4 text-xs font-medium sm:gap-6 sm:text-sm"
          >
            <button
              type="button"
              onClick={() => setView('registro')}
              className={`relative flex h-11 items-center transition-colors whitespace-nowrap shrink-0 ${
                view === 'registro'
                  ? 'text-blue-700 font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Registro
            </button>
            <button
              type="button"
              onClick={() => setView('resoconto')}
              className={`relative flex h-11 items-center transition-colors whitespace-nowrap shrink-0 ${
                view === 'resoconto'
                  ? 'text-blue-700 font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Resoconto
              {globalCarenzeCount > 0 && (
                <span className="ml-1 font-mono text-[11px] text-amber-700 tabular-nums">
                  ({globalCarenzeCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setView('archivio')}
              className={`relative flex h-11 items-center transition-colors whitespace-nowrap shrink-0 ${
                view === 'archivio'
                  ? 'text-blue-700 font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="sm:hidden">Classi</span>
              <span className="hidden sm:inline">Classi e Backup</span>
            </button>
          </nav>

          {/* Zone 3: Save Indicator + Discrete PWA Install + [UNDO] [REDO] [FLOPPY BACKUP] + 1 Contextual Primary Action */}
          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            {saveStatus === 'error' ? (
              <button
                type="button"
                onClick={retrySave}
                title={`Errore salvataggio: ${saveError || 'sconosciuto'}. Clicca per riprovare.`}
                aria-label="Errore salvataggio locale, clicca per riprovare"
                className="inline-flex h-7 items-center gap-1 rounded px-1.5 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Errore salvataggio</span>
              </button>
            ) : saveStatus === 'saving' ? (
              <span
                role="status"
                aria-live="polite"
                title="Salvataggio automatico sul dispositivo in corso..."
                className="inline-flex h-7 items-center gap-1 px-1 text-[11px] font-medium text-blue-700 whitespace-nowrap"
              >
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="hidden xl:inline">Salvataggio...</span>
              </span>
            ) : (
              <span
                role="status"
                aria-live="polite"
                title={
                  formattedLastSavedTime
                    ? `Salvato sul dispositivo alle ${formattedLastSavedTime}`
                    : 'Tutti i dati salvati sul dispositivo'
                }
                className="inline-flex h-7 items-center gap-1 px-1 text-[11px] font-medium text-emerald-700 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">Salvato</span>
              </span>
            )}
            <PWAInstallButton />
            <div
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50/70 p-0.5"
              role="group"
              aria-label="Cronologia modifiche e salvataggio backup"
            >
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title={
                  canUndo
                    ? `Annulla: ${nextUndoLabel} (Ctrl+Z)`
                    : 'Nessuna operazione da annullare (Ctrl+Z)'
                }
                aria-label="Annulla ultima modifica"
                className="inline-flex h-8 min-w-[34px] items-center justify-center gap-1 rounded px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent whitespace-nowrap"
              >
                <Undo2 className="h-4 w-4" />
                <span className="hidden lg:inline">Annulla</span>
              </button>
              <div className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title={
                  canRedo
                    ? `Ripristina: ${nextRedoLabel} (Ctrl+Y)`
                    : 'Nessuna operazione da ripristinare (Ctrl+Y)'
                }
                aria-label="Ripristina modifica annullata"
                className="inline-flex h-8 min-w-[34px] items-center justify-center gap-1 rounded px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent whitespace-nowrap"
              >
                <Redo2 className="h-4 w-4" />
                <span className="hidden lg:inline">Ripristina</span>
              </button>
              <div className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <button
                type="button"
                onClick={() => void handleQuickDiskBackup(false)}
                disabled={isBackingUp || isLoadingBackup}
                title="Salva backup"
                aria-label="Salva backup"
                className="inline-flex h-8 min-w-[34px] items-center justify-center gap-1 rounded px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent whitespace-nowrap"
              >
                <Save className="h-4 w-4" />
              </button>
              <div className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <input
                ref={quickBackupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) {
                    void handleQuickBackupFileSelected(file);
                  }
                }}
                aria-hidden="true"
                tabIndex={-1}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleOpenBackupFilePicker}
                disabled={isLoadingBackup || isBackingUp}
                title="Carica backup"
                aria-label="Carica backup"
                className="inline-flex h-8 min-w-[34px] items-center justify-center gap-1 rounded px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent whitespace-nowrap"
              >
                {isLoadingBackup ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FolderSync className="h-4 w-4" />
                )}
              </button>
            </div>

            {view === 'registro' && activeClass && (
              <button
                type="button"
                onClick={() => {
                  setEditingActivity(null);
                  setActivityModalOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-700 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 sm:px-3"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Attività</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      {view === 'registro' && (
        <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-2 px-2 py-2 sm:px-3">
          {!activeClass ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-8 text-center">
              <h1 className="text-base font-semibold text-slate-900">
                Nessuna classe presente
              </h1>
              <p className="mt-1 max-w-md text-xs text-slate-600 sm:text-sm">
                Crea o gestisci le classi nella sezione Classi e Backup per iniziare a registrare compiti grafici, interrogazioni orali e consegne pratiche.
              </p>
              <button
                type="button"
                onClick={() => setView('archivio')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <FolderOpen className="h-4 w-4" />
                Vai a Classi e Backup
              </button>
            </div>
          ) : (
            <>
              {/* Single Unified Compact Command Bar (Class + Search + Filter Popover + Secondary Actions) */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 sm:gap-2">
                {/* Left: Class Selector + Search + Compact Funnel Filter Menu */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    id="class-selector"
                    aria-label="Seleziona classe"
                    value={activeClass.id}
                    onChange={(e) => handleSelectClass(e.target.value)}
                    className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none sm:text-sm"
                  >
                    {sortedClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.schoolYear})
                      </option>
                    ))}
                  </select>

                  <div className="relative w-32 sm:w-44">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cerca..."
                      aria-label="Cerca studente"
                      className="h-9 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  {/* Single Compact Funnel Filter Menu */}
                  <div ref={filterMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setFilterMenuOpen((prev) => !prev)}
                      aria-expanded={filterMenuOpen}
                      aria-haspopup="menu"
                      title="Filtra per categoria prove e stato requisiti"
                      className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        activeFilterCount > 0 || filterMenuOpen
                          ? 'border-blue-600 bg-blue-50/70 text-blue-800 hover:bg-blue-50'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Filter className="h-3.5 w-3.5 shrink-0" />
                      <span>Filtro</span>
                      {activeFilterCount > 0 && (
                        <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-sm bg-blue-700 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>

                    {filterMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Menu filtri registro"
                        className="absolute left-0 top-10 z-50 w-60 rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
                      >
                        <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5 px-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Filtri registro
                          </span>
                          {activeFilterCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCategoryFilter('ALL');
                                setRequirementFilter('ALL');
                              }}
                              className="text-[11px] font-semibold text-blue-700 hover:underline"
                            >
                              Azzera
                            </button>
                          )}
                        </div>

                        <div className="space-y-2.5">
                          {/* Group 1: Activity Category */}
                          <div>
                            <div className="px-1.5 pb-1 text-[10.5px] font-semibold text-slate-500">
                              Categoria prove
                            </div>
                            <div className="space-y-0.5">
                              <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={categoryFilter === 'ALL'}
                                onClick={() => setCategoryFilter('ALL')}
                                className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                  categoryFilter === 'ALL'
                                    ? 'bg-blue-50 font-semibold text-blue-800'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span>
                                  Tutte ({activeClass.activities.length})
                                </span>
                                {categoryFilter === 'ALL' && (
                                  <Check className="h-3.5 w-3.5 text-blue-700" />
                                )}
                              </button>
                              {CATEGORY_ORDER.map((cat) => {
                                const count = activeClass.activities.filter(
                                  (a) => a.category === cat
                                ).length;
                                const selected = categoryFilter === cat;
                                return (
                                  <button
                                    key={cat}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={selected}
                                    onClick={() => setCategoryFilter(cat)}
                                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-blue-50 font-semibold text-blue-800'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span>
                                      {CATEGORY_META[cat].shortLabel} ({count})
                                    </span>
                                    {selected && (
                                      <Check className="h-3.5 w-3.5 text-blue-700" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Group 2: Requirement Status */}
                          <div className="border-t border-slate-100 pt-2">
                            <div className="px-1.5 pb-1 text-[10.5px] font-semibold text-slate-500">
                              Stato requisiti
                            </div>
                            <div className="space-y-0.5">
                              {(
                                [
                                  {
                                    value: 'ALL',
                                    label: `Tutti (${activeClassStats.total})`,
                                  },
                                  {
                                    value: 'CARENZA',
                                    label: `Carenze (${activeClassStats.carenze})`,
                                  },
                                  {
                                    value: 'OK',
                                    label: `In regola (${activeClassStats.ok})`,
                                  },
                                ] as const
                              ).map((opt) => {
                                const selected = requirementFilter === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={selected}
                                    onClick={() => setRequirementFilter(opt.value)}
                                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-blue-50 font-semibold text-blue-800'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span>{opt.label}</span>
                                    {selected && (
                                      <Check className="h-3.5 w-3.5 text-blue-700" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Essential Icon-First Class Actions */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStudentModalTab('manual');
                      setStudentModalOpen(true);
                    }}
                    title="Aggiungi o importa studenti (.xlsx, .docx, .txt)"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <UserPlus className="h-4 w-4 text-blue-700" />
                    <span className="hidden sm:inline">Studenti</span>
                  </button>

                  <button
                    type="button"
                    disabled={db.classes.length < 2 || activeClass.students.length === 0}
                    onClick={() => {
                      setMoveCopyStudentId(null);
                      setMoveCopyOpen(true);
                    }}
                    title={
                      db.classes.length < 2
                        ? 'Crea almeno due classi per spostare o copiare studenti'
                        : 'Sposta o copia uno studente in un’altra classe'
                    }
                    aria-label="Sposta o copia studente"
                    className="inline-flex h-9 min-w-[36px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap lg:px-2.5"
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    <span className="hidden xl:inline">Sposta/Copia</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditClassModal(activeClass)}
                    title={`Minimi classe ${activeClass.name}: Grafici ${activeClass.minimums.COMPITO_GRAFICO}, Orali ${activeClass.minimums.INTERROGAZIONE_ORALE}, Pratici ${activeClass.minimums.CONSEGNA_PRATICO}`}
                    aria-label="Impostazioni classe e minimi"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Settings2 className="h-4 w-4" />
                    <span className="font-mono text-[11px] tabular-nums">
                      {activeClass.minimums.COMPITO_GRAFICO}/
                      {activeClass.minimums.INTERROGAZIONE_ORALE}/
                      {activeClass.minimums.CONSEGNA_PRATICO}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      exportClassToExcel(activeClass);
                      showToast(`Classe ${activeClass.name} esportata in Excel.`);
                    }}
                    title={`Esporta tabella classe ${activeClass.name} in Excel (.xlsx)`}
                    aria-label="Esporta classe in Excel"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-emerald-700 transition-colors hover:bg-slate-50 lg:w-auto lg:gap-1.5 lg:px-2.5"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span className="hidden text-xs font-medium text-slate-700 lg:inline">
                      Excel
                    </span>
                  </button>
                </div>
              </div>

              {/* Register Table filling all remaining viewport height */}
              <RegisterTable
                schoolClass={activeClass}
                searchQuery={searchQuery}
                categoryFilter={categoryFilter}
                requirementFilter={requirementFilter}
                disableZoomShortcuts={anyModalOpen}
                onUpdateStatus={handleUpdateStatus}
                onBulkSetActivityStatus={handleBulkSetActivityStatus}
                onEditActivity={(act) => {
                  setEditingActivity(act);
                  setActivityModalOpen(true);
                }}
                onRequestDeleteActivity={handleRequestDeleteActivity}
                onOpenStudentHistory={(stu) => setHistoryStudentId(stu.id)}
                onOpenMoveCopyStudent={(stuId) => {
                  setMoveCopyStudentId(stuId);
                  setMoveCopyOpen(true);
                }}
                onAddActivity={() => {
                  setEditingActivity(null);
                  setActivityModalOpen(true);
                }}
                onAddStudent={() => {
                  setStudentModalTab('manual');
                  setStudentModalOpen(true);
                }}
              />
            </>
          )}
        </main>
      )}

      {view === 'resoconto' && (
        <ResocontoView
          classes={db.classes}
          onOpenClass={handleOpenClassFromView}
        />
      )}

      {view === 'archivio' && (
        <ArchiveSettingsView
          db={db}
          onCreateClass={openCreateClassModal}
          onRenameClass={handleRenameClass}
          onEditClass={openEditClassModal}
          onRequestDeleteClass={handleRequestDeleteClass}
          onOpenClass={handleOpenClassFromView}
          onRestoreBackup={handleRestoreBackup}
        />
      )}

      {/* Modals */}
      <ActivityModal
        open={activityModalOpen}
        classNameLabel={activeClass?.name || ''}
        editingActivity={editingActivity}
        onSave={handleSaveActivity}
        onRequestDelete={handleRequestDeleteActivity}
        onClose={() => {
          setActivityModalOpen(false);
          setEditingActivity(null);
        }}
      />

      <StudentModal
        open={studentModalOpen}
        initialTab={studentModalTab}
        schoolClass={activeClass}
        onAddStudents={handleAddStudents}
        onClose={() => setStudentModalOpen(false)}
      />

      <ClassSettingsModal
        open={classModalOpen}
        mode={classModalMode}
        schoolClass={editingClassTarget}
        existingClassNames={db.classes.map((c) => c.name)}
        onSave={handleSaveClassSettings}
        onRequestDelete={handleRequestDeleteClass}
        onClose={() => {
          setClassModalOpen(false);
          setEditingClassTarget(null);
        }}
      />

      <MoveCopyStudentModal
        open={moveCopyOpen}
        sourceClass={activeClass}
        allClasses={db.classes}
        initialStudentId={moveCopyStudentId}
        onConfirm={handleMoveCopyStudent}
        onClose={() => {
          setMoveCopyOpen(false);
          setMoveCopyStudentId(null);
        }}
      />

      <StudentHistoryModal
        open={Boolean(historyStudent)}
        student={historyStudent}
        schoolClass={activeClass}
        onUpdateStudent={handleUpdateStudent}
        onOpenMoveCopy={(stuId) => {
          setMoveCopyStudentId(stuId);
          setMoveCopyOpen(true);
        }}
        onRequestDeleteStudent={handleRequestDeleteStudent}
        onDeleteArchivedEntry={handleDeleteArchivedEntry}
        onClose={() => setHistoryStudentId(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <PWAStatusOverlay />

      {/* Compact feedback toast */}
      {toast && (
        <div
          role={toast.variant === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`no-print fixed bottom-4 right-4 z-50 flex max-w-md items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
            toast.variant === 'error'
              ? 'border-rose-700 bg-rose-950 text-white'
              : 'border-slate-800 bg-slate-900 text-white'
          }`}
        >
          {toast.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}
          <span className="leading-snug">{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={toast.onAction}
              className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-900 transition-colors hover:bg-slate-100 whitespace-nowrap"
            >
              <FolderOpen className="h-3 w-3" />
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Chiudi notifica"
            className="ml-0.5 shrink-0 rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
