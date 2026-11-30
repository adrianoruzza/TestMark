import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  History,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  MAX_WORKSPACE_ZOOM,
  MIN_WORKSPACE_ZOOM,
  useWorkspaceZoom,
} from '../hooks/useWorkspaceZoom';
import {
  Activity,
  ActivityCategory,
  CATEGORY_META,
  CATEGORY_ORDER,
  CompletionStatus,
  STATUS_META,
  SchoolClass,
  Student,
} from '../types';
import {
  evaluateStudent,
  formatFullDate,
  formatShortDate,
  getStudentStatus,
  sortActivitiesChronologically,
  sortStudentsAlphabetically,
} from '../utils/calculations';
import {
  EMPTY_ACTIVITIES_COL_WIDTH,
  TableViewportTier,
  computeRegisterColumnLayout,
  getViewportTier,
} from '../utils/tableLayout';

interface RegisterTableProps {
  schoolClass: SchoolClass;
  searchQuery: string;
  categoryFilter: ActivityCategory | 'ALL';
  requirementFilter: 'ALL' | 'OK' | 'CARENZA';
  disableZoomShortcuts?: boolean;
  onUpdateStatus: (
    studentId: string,
    activityId: string,
    status: CompletionStatus
  ) => void;
  onBulkSetActivityStatus: (
    activityId: string,
    status: CompletionStatus,
    onlyPending: boolean
  ) => void;
  onEditActivity: (activity: Activity) => void;
  onRequestDeleteActivity: (activity: Activity) => void;
  onOpenStudentHistory: (student: Student) => void;
  onOpenMoveCopyStudent: (studentId: string) => void;
  onAddActivity: () => void;
  onAddStudent: () => void;
}

const CYCLE_ORDER: CompletionStatus[] = [
  'PENDENTE',
  'SVOLTO',
  'ASSENTE',
  'NON_SVOLTO',
];

function getNextStatus(current: CompletionStatus): CompletionStatus {
  const idx = CYCLE_ORDER.indexOf(current);
  return CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length];
}

interface OpenCellMenuState {
  studentId: string;
  activityId: string;
  top: number;
  left: number;
}

interface OpenHeaderMenuState {
  activityId: string;
  top: number;
  left: number;
}

const HEADER_MENU_WIDTH = 196;
const HEADER_MENU_HEIGHT = 172;
const CELL_MENU_WIDTH = 164;
const CELL_MENU_HEIGHT = 156;

function computeFixedMenuCoords(
  anchorRect: DOMRect,
  menuWidth: number,
  menuHeight: number,
  align: 'right' | 'center'
): { top: number; left: number } {
  const margin = 8;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  const rawLeft =
    align === 'right'
      ? anchorRect.right - menuWidth
      : anchorRect.left + anchorRect.width / 2 - menuWidth / 2;

  const left = Math.max(margin, Math.min(vw - menuWidth - margin, rawLeft));

  const spaceBelow = vh - anchorRect.bottom - margin;
  const top =
    spaceBelow >= menuHeight || anchorRect.top < menuHeight + margin
      ? Math.max(margin, Math.min(vh - menuHeight - margin, anchorRect.bottom + 4))
      : Math.max(margin, anchorRect.top - menuHeight - 4);

  return { top, left };
}

export const RegisterTable: React.FC<RegisterTableProps> = ({
  schoolClass,
  searchQuery,
  categoryFilter,
  requirementFilter,
  disableZoomShortcuts = false,
  onUpdateStatus,
  onBulkSetActivityStatus,
  onEditActivity,
  onRequestDeleteActivity,
  onOpenStudentHistory,
  onOpenMoveCopyStudent,
  onAddActivity,
  onAddStudent,
}) => {
  const [openCellMenu, setOpenCellMenu] = useState<OpenCellMenuState | null>(null);
  const [openHeaderMenu, setOpenHeaderMenu] = useState<OpenHeaderMenuState | null>(
    null
  );
  const [viewportTier, setViewportTier] = useState<TableViewportTier>(() =>
    getViewportTier(typeof window !== 'undefined' ? window.innerWidth : 1280)
  );
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const {
    zoomPercent,
    isDefaultZoom,
    canZoomIn,
    canZoomOut,
    zoomIn,
    zoomOut,
    setZoomScale,
    resetZoom,
  } = useWorkspaceZoom(tableContainerRef, tableRef, {
    enabled: schoolClass.students.length > 0,
    disableShortcuts: disableZoomShortcuts,
    onGestureStart: () => {
      setOpenCellMenu(null);
      setOpenHeaderMenu(null);
    },
  });

  useEffect(() => {
    const handleResize = () => {
      setViewportTier(getViewportTier(window.innerWidth));
      setOpenCellMenu(null);
      setOpenHeaderMenu(null);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const container = tableContainerRef.current;
    const closeMenus = () => {
      setOpenCellMenu(null);
      setOpenHeaderMenu(null);
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        !target.closest('[data-cell-popover]') &&
        !target.closest('[data-cell-trigger]')
      ) {
        setOpenCellMenu(null);
      }
      if (
        !target.closest('[data-header-menu]') &&
        !target.closest('[data-header-trigger]')
      ) {
        setOpenHeaderMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    container?.addEventListener('scroll', closeMenus, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      container?.removeEventListener('scroll', closeMenus);
    };
  }, [schoolClass.students.length]);

  const sortedActivities = useMemo(() => {
    const chronological = sortActivitiesChronologically(schoolClass.activities);
    if (categoryFilter === 'ALL') return chronological;
    return chronological.filter((a) => a.category === categoryFilter);
  }, [schoolClass.activities, categoryFilter]);

  const columnLayout = useMemo(
    () =>
      computeRegisterColumnLayout(
        schoolClass.students,
        sortedActivities.length,
        viewportTier
      ),
    [schoolClass.students, sortedActivities.length, viewportTier]
  );

  const activeHeaderActivity = useMemo(() => {
    if (!openHeaderMenu) return null;
    return (
      schoolClass.activities.find((a) => a.id === openHeaderMenu.activityId) ?? null
    );
  }, [openHeaderMenu, schoolClass.activities]);

  const activeCellContext = useMemo(() => {
    if (!openCellMenu) return null;
    const student = schoolClass.students.find(
      (s) => s.id === openCellMenu.studentId
    );
    const activity = schoolClass.activities.find(
      (a) => a.id === openCellMenu.activityId
    );
    if (!student || !activity) return null;
    return {
      student,
      activity,
      status: getStudentStatus(student, activity.id),
      top: openCellMenu.top,
      left: openCellMenu.left,
    };
  }, [openCellMenu, schoolClass.students, schoolClass.activities]);

  const evaluatedStudents = useMemo(() => {
    const alphabetical = sortStudentsAlphabetically(schoolClass.students);
    const q = searchQuery.trim().toLowerCase();

    return alphabetical
      .map((student, originalIndex) => ({
        student,
        originalIndex: originalIndex + 1,
        evaluation: evaluateStudent(student, schoolClass),
      }))
      .filter(({ student, evaluation }) => {
        if (q) {
          const full = `${student.lastName} ${student.firstName}`.toLowerCase();
          const rev = `${student.firstName} ${student.lastName}`.toLowerCase();
          if (!full.includes(q) && !rev.includes(q)) return false;
        }
        if (requirementFilter === 'OK' && !evaluation.allRequirementsMet) return false;
        if (requirementFilter === 'CARENZA' && evaluation.allRequirementsMet) return false;
        return true;
      });
  }, [schoolClass, searchQuery, requirementFilter]);

  const handleCellKeyDown = (
    e: React.KeyboardEvent,
    studentId: string,
    activityId: string,
    currentStatus: CompletionStatus
  ) => {
    const key = e.key.toLowerCase();
    if (key === 's') {
      e.preventDefault();
      onUpdateStatus(studentId, activityId, 'SVOLTO');
    } else if (key === 'a') {
      e.preventDefault();
      onUpdateStatus(studentId, activityId, 'ASSENTE');
    } else if (key === 'n') {
      e.preventDefault();
      onUpdateStatus(studentId, activityId, 'NON_SVOLTO');
    } else if (key === 'backspace' || key === 'delete' || key === '0') {
      e.preventDefault();
      onUpdateStatus(studentId, activityId, 'PENDENTE');
    } else if (key === ' ' || key === 'enter') {
      e.preventDefault();
      onUpdateStatus(studentId, activityId, getNextStatus(currentStatus));
    }
  };

  if (schoolClass.students.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          Nessuno studente inserito nella classe {schoolClass.name}
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-500">
          Aggiungi gli studenti manualmente oppure importa rapidamente l&apos;elenco da un file Excel (.xlsx), Word (.docx) o di testo (.txt).
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onAddStudent}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            Aggiungi o importa studenti
          </button>
          <button
            type="button"
            onClick={onAddActivity}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Aggiungi attività
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div
        ref={tableContainerRef}
        className="register-scroll relative flex-1 overflow-auto"
      >
        <table
          ref={tableRef}
          style={{ width: `${columnLayout.totalTableWidth}px` }}
          className="register-zoom-table table-fixed border-separate border-spacing-0 text-left text-sm"
        >
          <colgroup>
            <col style={{ width: `${columnLayout.studentColWidth}px` }} />
            {sortedActivities.length === 0 ? (
              <col style={{ width: `${EMPTY_ACTIVITIES_COL_WIDTH}px` }} />
            ) : (
              sortedActivities.map((activity) => (
                <col
                  key={activity.id}
                  style={{ width: `${columnLayout.activityColWidth}px` }}
                />
              ))
            )}
            {/* Dedicated auto-width spacer column absorbs any leftover horizontal space so fixed columns never stretch */}
            <col />
            <col style={{ width: `${columnLayout.summaryColWidth}px` }} />
          </colgroup>
          <thead>
            <tr>
              {/* Sticky Top-Left: Student column (stable width computed from longest name) */}
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 border-b border-r border-slate-200 bg-slate-50 px-2.5 py-1.5 align-bottom shadow-[1px_0_0_0_#e2e8f0] sm:px-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">
                      Studente
                    </div>
                    <div className="text-[11px] font-normal text-slate-500 tabular-nums">
                      {evaluatedStudents.length}/{schoolClass.students.length}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] font-medium text-slate-400">
                    N.
                  </span>
                </div>
              </th>

              {/* Chronological Activity Columns (fixed uniform width) */}
              {sortedActivities.length === 0 ? (
                <th
                  scope="col"
                  className="sticky top-0 z-20 border-b border-r border-slate-200 bg-slate-50 px-3 py-1.5 text-center align-middle"
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-normal text-slate-500">
                    <span className="truncate">
                      {categoryFilter === 'ALL'
                        ? 'Nessuna attività registrata.'
                        : `Nessuna attività in ${CATEGORY_META[categoryFilter].label}.`}
                    </span>
                    <button
                      type="button"
                      onClick={onAddActivity}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Attività
                    </button>
                  </div>
                </th>
              ) : (
                sortedActivities.map((activity) => {
                  const catMeta = CATEGORY_META[activity.category];
                  const isMenuOpen = openHeaderMenu?.activityId === activity.id;
                  const svoltoCount = schoolClass.students.filter(
                    (s) => getStudentStatus(s, activity.id) === 'SVOLTO'
                  ).length;

                  return (
                    <th
                      key={activity.id}
                      scope="col"
                      className={`sticky top-0 z-20 border-b-2 border-r border-r-slate-200 px-2 py-1.5 align-top ${catMeta.headerBg} ${catMeta.headerBorder}`}
                    >
                      <div className="relative flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`truncate text-[10px] font-semibold ${catMeta.headerText}`}
                          >
                            {catMeta.shortLabel}
                          </span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <span className="font-mono text-[10px] font-medium text-slate-500 tabular-nums">
                              {formatShortDate(activity.date)}
                            </span>
                            <button
                              type="button"
                              data-header-trigger
                              aria-expanded={isMenuOpen}
                              aria-haspopup="menu"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isMenuOpen) {
                                  setOpenHeaderMenu(null);
                                  return;
                                }
                                setOpenCellMenu(null);
                                const coords = computeFixedMenuCoords(
                                  e.currentTarget.getBoundingClientRect(),
                                  HEADER_MENU_WIDTH,
                                  HEADER_MENU_HEIGHT,
                                  'right'
                                );
                                setOpenHeaderMenu({
                                  activityId: activity.id,
                                  top: coords.top,
                                  left: coords.left,
                                });
                              }}
                              className="rounded p-0.5 text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-900"
                              aria-label={`Azioni per ${activity.title}`}
                              title="Opzioni attività"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onEditActivity(activity)}
                          title={`${activity.title} (${formatFullDate(activity.date)})${
                            activity.notes ? ` — Note: ${activity.notes}` : ''
                          }`}
                          className="line-clamp-2 text-left text-[11px] font-semibold leading-tight text-slate-900 hover:text-blue-800 sm:text-xs"
                        >
                          {activity.title}
                        </button>

                        <div className="flex items-center justify-between gap-1 text-[10px] font-normal text-slate-500">
                          <span className="font-mono tabular-nums">
                            {svoltoCount}/{schoolClass.students.length}
                          </span>
                          {activity.notes && (
                            <span
                              title={`Note: ${activity.notes}`}
                              className="text-slate-400"
                            >
                              <FileText className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </div>
                    </th>
                  );
                })
              )}

              {/* Empty spacer header: absorbs remaining viewport width after activities without stretching fixed columns */}
              <th
                aria-hidden="true"
                className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/70 p-0"
              />

              {/* Sticky Top-Right: Riepilogo column (compact & fixed width) */}
              <th
                scope="col"
                className="sticky right-0 top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-1.5 py-1.5 align-bottom shadow-[-1px_0_0_0_#e2e8f0] sm:px-2"
              >
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-slate-900 sm:text-xs">
                      Riepilogo
                    </span>
                    <span className="text-[10px] font-medium text-slate-500">
                      Esito
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-normal text-slate-500 tabular-nums">
                    <span title="Minimo Compiti grafici">
                      G:{schoolClass.minimums.COMPITO_GRAFICO}
                    </span>
                    <span title="Minimo Interrogazioni orali">
                      O:{schoolClass.minimums.INTERROGAZIONE_ORALE}
                    </span>
                    <span title="Minimo Consegne pratiche">
                      P:{schoolClass.minimums.CONSEGNA_PRATICO}
                    </span>
                  </div>
                </div>
              </th>
            </tr>
          </thead>

          <tbody>
            {evaluatedStudents.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(1, sortedActivities.length) + 3}
                  className="px-6 py-10 text-center text-sm text-slate-500"
                >
                  Nessuno studente corrisponde ai filtri applicati.
                </td>
              </tr>
            ) : (
              evaluatedStudents.map(({ student, originalIndex, evaluation }) => {
                const rowAllMet = evaluation.allRequirementsMet;
                return (
                  <tr key={student.id} className="group">
                    {/* Sticky Left: Student Number & Name (compact height, exact fitted width) */}
                    <td
                      className={`sticky left-0 z-10 border-b border-r border-slate-200 px-2.5 py-0.5 shadow-[1px_0_0_0_#e2e8f0] transition-colors sm:px-3 ${
                        rowAllMet
                          ? 'bg-emerald-50/45 group-hover:bg-emerald-50/80'
                          : 'bg-white group-hover:bg-slate-50'
                      }`}
                    >
                      <div className="relative flex items-center">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="w-5 shrink-0 font-mono text-[10.5px] text-slate-400 tabular-nums">
                            {originalIndex}.
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenStudentHistory(student)}
                            className="min-h-[28px] truncate text-left text-[12.5px] font-medium leading-tight text-slate-900 hover:text-blue-700 focus:outline-none focus-visible:underline"
                            title={`Apri scheda e storico di ${student.lastName} ${student.firstName}`}
                          >
                            <span>{student.lastName}</span>{' '}
                            <span className="font-normal text-slate-700">
                              {student.firstName}
                            </span>
                          </button>
                          {student.archivedHistory.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenStudentHistory(student)}
                              title={`${student.archivedHistory.length} attività nello storico`}
                              className="shrink-0 text-slate-400 hover:text-blue-700"
                            >
                              <History className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        <div
                          className={`pointer-events-none absolute right-0 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md px-0.5 py-0.5 opacity-0 shadow-xs transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 lg:flex ${
                            rowAllMet
                              ? 'bg-emerald-50/95 ring-1 ring-emerald-200/70'
                              : 'bg-slate-50/95 ring-1 ring-slate-200/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenMoveCopyStudent(student.id)}
                            title="Sposta o copia in un'altra classe"
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenStudentHistory(student)}
                            title="Modifica o visualizza storico"
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </td>

                    {/* Activity Status Cells (compact height) */}
                    {sortedActivities.length === 0 ? (
                      <td className="border-b border-r border-slate-200 bg-slate-50/30 px-3 py-0.5 text-center text-xs text-slate-400">
                        —
                      </td>
                    ) : (
                      sortedActivities.map((activity) => {
                        const status = getStudentStatus(student, activity.id);
                        const statusMeta = STATUS_META[status];
                        const isPopoverOpen =
                          openCellMenu?.studentId === student.id &&
                          openCellMenu?.activityId === activity.id;

                        return (
                          <td
                            key={activity.id}
                            className="relative border-b border-r border-slate-200 px-1 py-0.5 align-middle"
                          >
                            <div className="group/cell relative flex items-center">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateStatus(
                                    student.id,
                                    activity.id,
                                    getNextStatus(status)
                                  )
                                }
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setOpenHeaderMenu(null);
                                  const coords = computeFixedMenuCoords(
                                    e.currentTarget.getBoundingClientRect(),
                                    CELL_MENU_WIDTH,
                                    CELL_MENU_HEIGHT,
                                    'center'
                                  );
                                  setOpenCellMenu({
                                    studentId: student.id,
                                    activityId: activity.id,
                                    top: coords.top,
                                    left: coords.left,
                                  });
                                }}
                                onKeyDown={(e) =>
                                  handleCellKeyDown(e, student.id, activity.id, status)
                                }
                                title={`${student.lastName} ${student.firstName} · ${activity.title}: ${statusMeta.label}`}
                                className={`flex h-7 w-full items-center justify-center gap-1 rounded-md border pl-1.5 pr-5 text-[11.5px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${statusMeta.cellBg} ${statusMeta.cellHover} ${statusMeta.cellText} ${statusMeta.cellBorder}`}
                              >
                                {status === 'SVOLTO' && (
                                  <Check className="h-3 w-3 shrink-0" />
                                )}
                                {status === 'ASSENTE' && (
                                  <Clock className="h-3 w-3 shrink-0" />
                                )}
                                {status === 'NON_SVOLTO' && (
                                  <XCircle className="h-3 w-3 shrink-0" />
                                )}
                                <span className="truncate">{statusMeta.shortLabel}</span>
                              </button>

                              {/* Touch-accessible direct state picker trigger */}
                              <button
                                type="button"
                                data-cell-trigger
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isPopoverOpen) {
                                    setOpenCellMenu(null);
                                    return;
                                  }
                                  setOpenHeaderMenu(null);
                                  const cellEl =
                                    e.currentTarget.parentElement ?? e.currentTarget;
                                  const coords = computeFixedMenuCoords(
                                    cellEl.getBoundingClientRect(),
                                    CELL_MENU_WIDTH,
                                    CELL_MENU_HEIGHT,
                                    'center'
                                  );
                                  setOpenCellMenu({
                                    studentId: student.id,
                                    activityId: activity.id,
                                    top: coords.top,
                                    left: coords.left,
                                  });
                                }}
                                aria-label="Scegli stato direttamente"
                                title="Scelta diretta stato"
                                className="absolute right-0.5 top-1/2 flex h-6 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-500/75 transition-opacity hover:bg-black/5 hover:text-slate-900 sm:opacity-45 sm:group-hover/cell:opacity-100 focus:opacity-100"
                              >
                                <ChevronDown className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        );
                      })
                    )}

                    {/* Empty spacer cell: keeps leftover horizontal space open after the last activity */}
                    <td
                      aria-hidden="true"
                      className={`border-b border-slate-100 p-0 transition-colors ${
                        rowAllMet
                          ? 'bg-emerald-50/15 group-hover:bg-emerald-50/35'
                          : 'bg-slate-50/20 group-hover:bg-slate-50/60'
                      }`}
                    />

                    {/* Sticky Right: Riepilogo column (compact & space-optimized) */}
                    <td
                      className={`sticky right-0 z-10 border-b border-l border-slate-200 px-1.5 py-0.5 shadow-[-1px_0_0_0_#e2e8f0] transition-colors sm:px-2 ${
                        rowAllMet
                          ? 'bg-emerald-50/75 group-hover:bg-emerald-100/60'
                          : 'bg-white group-hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        {/* Per-category ratios */}
                        <div className="flex items-center gap-0.5 font-mono text-[10px] leading-tight tabular-nums">
                          {CATEGORY_ORDER.map((cat) => {
                            const catEval = evaluation.byCategory[cat];
                            const meta = CATEGORY_META[cat];
                            return (
                              <span
                                key={cat}
                                title={`${meta.pluralLabel}: ${catEval.completedTotal}/${catEval.minimum} svolti${
                                  catEval.completedArchived > 0 &&
                                  schoolClass.includeArchivedInCount
                                    ? ` (incl. ${catEval.completedArchived} storico)`
                                    : ''
                                } · Assenze: ${catEval.absentCount} · Non svolti: ${catEval.notDoneCount}`}
                                className={`rounded px-1 py-0.5 font-semibold tracking-tight whitespace-nowrap ${
                                  catEval.met
                                    ? 'bg-emerald-100/80 text-emerald-900'
                                    : 'bg-amber-100/90 text-amber-900'
                                }`}
                              >
                                {meta.code}:{catEval.completedTotal}/{catEval.minimum}
                              </span>
                            );
                          })}
                        </div>

                        {/* Overall status indicator (color + text + icon) */}
                        {rowAllMet ? (
                          <div
                            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-emerald-800"
                            title="Tutti i requisiti minimi raggiunti"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="hidden sm:inline">OK</span>
                          </div>
                        ) : (
                          <div
                            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-amber-800"
                            title={`Carenza: ${evaluation.deficitSummary}`}
                          >
                            <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                            <span className="font-mono text-[10.5px] tabular-nums">
                              -{evaluation.totalMissing}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Compact bottom legend + workspace zoom bar inside table frame */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-2.5 py-1 text-[11px] text-slate-600 sm:px-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm border border-emerald-400 bg-emerald-200" />
            Svolto
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm border border-amber-400 bg-amber-200" />
            Assente
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm border border-rose-400 bg-rose-200" />
            Non svolto
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-white" />
            Non registrato
          </span>
        </div>

        <div className="flex items-center gap-2.5 ml-auto">
          <span className="hidden text-slate-500 xl:inline">
            Clic/tocco: cicla · ▾ scelta diretta · Pinch / Ctrl+rotella: zoom
          </span>

          {/* Compact Continuous Zoom Controls with slider + exact 100% reset */}
          <div
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5 shadow-2xs"
            role="group"
            aria-label="Controllo zoom area di lavoro"
          >
            <button
              type="button"
              onClick={zoomOut}
              disabled={!canZoomOut}
              title="Riduci zoom (Ctrl+-)"
              aria-label="Riduci zoom"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent sm:h-6 sm:w-6"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>

            <input
              type="range"
              min={Math.round(MIN_WORKSPACE_ZOOM * 100)}
              max={Math.round(MAX_WORKSPACE_ZOOM * 100)}
              step={1}
              value={zoomPercent}
              onChange={(e) => setZoomScale(Number(e.target.value) / 100)}
              aria-label="Livello zoom continuo"
              title={`Zoom continuo: ${zoomPercent}%`}
              className="hidden h-1.5 w-20 cursor-pointer accent-blue-700 sm:block"
            />

            <button
              type="button"
              onClick={zoomIn}
              disabled={!canZoomIn}
              title="Aumenta zoom (Ctrl++)"
              aria-label="Aumenta zoom"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent sm:h-6 sm:w-6"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>

            <div className="h-4 w-px bg-slate-200" aria-hidden="true" />

            <button
              type="button"
              onClick={resetZoom}
              disabled={isDefaultZoom}
              title={
                isDefaultZoom
                  ? 'Zoom al 100% (dimensione predefinita)'
                  : 'Ripristina zoom esattamente al 100% (Ctrl+0)'
              }
              aria-label={
                isDefaultZoom
                  ? `Zoom corrente ${zoomPercent}%`
                  : `Zoom corrente ${zoomPercent}%, clicca per ripristinare al 100%`
              }
              className={`inline-flex h-7 min-w-[52px] items-center justify-center gap-1 rounded px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap sm:h-6 ${
                isDefaultZoom
                  ? 'cursor-default text-slate-600'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              {!isDefaultZoom && <RotateCcw className="h-3 w-3 shrink-0" />}
              <span>{zoomPercent}%</span>
            </button>
          </div>
        </div>
      </div>

      {/* Portal: Activity Column Context Menu (always above sticky columns and table edges) */}
      {openHeaderMenu &&
        activeHeaderActivity &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-header-menu
            role="menu"
            aria-label={`Azioni per ${activeHeaderActivity.title}`}
            style={{
              top: `${openHeaderMenu.top}px`,
              left: `${openHeaderMenu.left}px`,
              width: `${HEADER_MENU_WIDTH}px`,
            }}
            className="fixed z-[9999] rounded-lg border border-slate-200 bg-white py-1 text-xs font-normal text-slate-700 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenHeaderMenu(null);
                onEditActivity(activeHeaderActivity);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5 text-slate-500" />
              Modifica o rinomina
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenHeaderMenu(null);
                onBulkSetActivityStatus(activeHeaderActivity.id, 'SVOLTO', true);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-emerald-50 hover:text-emerald-900"
            >
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              Pendenti come Svolti
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenHeaderMenu(null);
                onBulkSetActivityStatus(activeHeaderActivity.id, 'PENDENTE', false);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
            >
              <Minus className="h-3.5 w-3.5 text-slate-500" />
              Azzera colonna
            </button>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenHeaderMenu(null);
                onRequestDeleteActivity(activeHeaderActivity);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Elimina attività
            </button>
          </div>,
          document.body
        )}

      {/* Portal: Cell Direct Status Picker (always above sticky columns and table edges) */}
      {activeCellContext &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-cell-popover
            role="menu"
            aria-label={`Stato per ${activeCellContext.student.lastName} ${activeCellContext.student.firstName}`}
            style={{
              top: `${activeCellContext.top}px`,
              left: `${activeCellContext.left}px`,
              width: `${CELL_MENU_WIDTH}px`,
            }}
            className="fixed z-[9999] rounded-lg border border-slate-200 bg-white p-1 shadow-xl"
          >
            {(
              ['SVOLTO', 'ASSENTE', 'NON_SVOLTO', 'PENDENTE'] as CompletionStatus[]
            ).map((opt) => {
              const m = STATUS_META[opt];
              const active = activeCellContext.status === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onUpdateStatus(
                      activeCellContext.student.id,
                      activeCellContext.activity.id,
                      opt
                    );
                    setOpenCellMenu(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`h-2.5 w-2.5 rounded-sm border ${m.cellBg} ${m.cellBorder}`}
                    />
                    {m.label}
                  </span>
                  {active && <Check className="h-3 w-3 text-blue-700" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};
