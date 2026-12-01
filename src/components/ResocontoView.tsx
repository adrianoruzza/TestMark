import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Download,
  Printer,
  Search,
  XCircle,
} from 'lucide-react';
import {
  ActivityCategory,
  CATEGORY_META,
  CATEGORY_ORDER,
  SchoolClass,
} from '../types';
import {
  evaluateStudent,
  formatShortDate,
  sortClassesAlphabetically,
  sortStudentsAlphabetically,
} from '../utils/calculations';
import { exportResocontoToExcel } from '../utils/excelExport';

interface ResocontoViewProps {
  classes: SchoolClass[];
  onOpenClass: (classId: string) => void;
}

export const ResocontoView: React.FC<ResocontoViewProps> = ({
  classes,
  onOpenClass,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [missedFilter, setMissedFilter] = useState<'ALL' | 'WITH_MISSED' | 'NO_MISSED'>(
    'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<ActivityCategory | 'ALL'>(
    'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');

  const sortedClasses = useMemo(
    () => sortClassesAlphabetically(classes),
    [classes]
  );

  // All evaluations across selected class(es)
  const baseEvaluations = useMemo(() => {
    const targetClasses =
      selectedClassId === 'ALL'
        ? sortedClasses
        : sortedClasses.filter((c) => c.id === selectedClassId);

    return targetClasses.flatMap((cls) =>
      sortStudentsAlphabetically(cls.students).map((stu) =>
        evaluateStudent(stu, cls)
      )
    );
  }, [sortedClasses, selectedClassId]);

  // Summary KPIs for the current class scope
  const summaryStats = useMemo(() => {
    const totalStudents = baseEvaluations.length;
    const totalCompleted = baseEvaluations.reduce(
      (sum, e) => sum + e.totalCompleted,
      0
    );
    const totalAbsences = baseEvaluations.reduce(
      (sum, e) => sum + e.totalAbsent,
      0
    );
    const totalNotDone = baseEvaluations.reduce(
      (sum, e) => sum + e.totalNotDone,
      0
    );
    return {
      totalStudents,
      totalCompleted,
      totalAbsences,
      totalNotDone,
    };
  }, [baseEvaluations]);

  // Filtered list shown in report table
  const filteredEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return baseEvaluations.filter((ev) => {
      if (q) {
        const full = `${ev.student.lastName} ${ev.student.firstName}`.toLowerCase();
        const rev = `${ev.student.firstName} ${ev.student.lastName}`.toLowerCase();
        const clsName = ev.schoolClass.name.toLowerCase();
        if (!full.includes(q) && !rev.includes(q) && !clsName.includes(q)) {
          return false;
        }
      }

      const relevantMissedCount =
        categoryFilter === 'ALL'
          ? ev.missedActivities.length
          : ev.missedActivities.filter((m) => m.category === categoryFilter).length;

      if (missedFilter === 'WITH_MISSED' && relevantMissedCount === 0) return false;
      if (missedFilter === 'NO_MISSED' && relevantMissedCount > 0) return false;

      return true;
    });
  }, [baseEvaluations, searchQuery, missedFilter, categoryFilter]);

  const handleExportExcel = () => {
    const label =
      selectedClassId === 'ALL'
        ? 'tutte-le-classi'
        : `classe-${
            classes
              .find((c) => c.id === selectedClassId)
              ?.name.replace(/\s+/g, '_') || 'selezione'
          }`;
    exportResocontoToExcel(filteredEvaluations, label);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-2.5 px-2.5 py-2.5 sm:px-4 sm:py-3">
      {/* Compact Synthetic Overview Strip (4 columns, single hairline bar) */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="flex items-baseline justify-between gap-2 px-3.5 py-2">
          <span className="text-xs font-medium text-slate-500">Studenti</span>
          <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
            {summaryStats.totalStudents}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 px-3.5 py-2">
          <span className="text-xs font-medium text-emerald-700">Prove svolte</span>
          <span className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
            {summaryStats.totalCompleted}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 px-3.5 py-2">
          <span className="text-xs font-medium text-amber-800">Assenze</span>
          <span className="font-mono text-lg font-semibold text-amber-700 tabular-nums">
            {summaryStats.totalAbsences}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 px-3.5 py-2">
          <span className="text-xs font-medium text-rose-700">Non svolte</span>
          <span className="font-mono text-lg font-semibold text-rose-700 tabular-nums">
            {summaryStats.totalNotDone}
          </span>
        </div>
      </div>

      {/* Single Compact Filters & Actions Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtra per classe"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tutte le classi ({sortedClasses.length})</option>
            {sortedClasses.map((cls) => (
              <option key={cls.id} value={cls.id}>
                Classe {cls.name} ({cls.students.length})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtra per assenze o non svolte"
            value={missedFilter}
            onChange={(e) =>
              setMissedFilter(
                e.target.value as 'ALL' | 'WITH_MISSED' | 'NO_MISSED'
              )
            }
            className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tutti gli studenti</option>
            <option value="WITH_MISSED">Con assenze o non svolte</option>
            <option value="NO_MISSED">Senza assenze né non svolte</option>
          </select>

          <select
            aria-label="Filtra per categoria"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as ActivityCategory | 'ALL')
            }
            className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tutte le categorie</option>
            {CATEGORY_ORDER.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_META[cat].pluralLabel}
              </option>
            ))}
          </select>

          <div className="relative w-40 sm:w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cerca studente..."
              className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => window.print()}
            title="Stampa resoconto"
            aria-label="Stampa resoconto"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Stampa</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredEvaluations.length === 0}
            title="Esporta resoconto in Excel"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Compact Report Table */}
      <div className="register-scroll flex-1 overflow-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[700px] border-collapse text-left text-xs sm:text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50">
            <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="w-16 px-3 py-2">Classe</th>
              <th className="w-44 px-3 py-2">Studente</th>
              <th className="px-2.5 py-2 text-right">Grafici</th>
              <th className="px-2.5 py-2 text-right">Orali</th>
              <th className="px-2.5 py-2 text-right">Pratici</th>
              <th className="px-2.5 py-2 text-right">Totale</th>
              <th className="px-3 py-2">Assenze e non svolte</th>
              <th className="no-print w-16 px-2.5 py-2 text-right">Apri</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredEvaluations.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-6 py-10 text-center text-sm text-slate-500"
                >
                  {classes.length === 0
                    ? 'Nessuna classe presente in archivio.'
                    : 'Nessuno studente corrisponde ai criteri selezionati.'}
                </td>
              </tr>
            ) : (
              filteredEvaluations.map((ev) => {
                const relevantMissed =
                  categoryFilter === 'ALL'
                    ? ev.missedActivities
                    : ev.missedActivities.filter(
                        (m) => m.category === categoryFilter
                      );

                return (
                  <tr
                    key={`${ev.schoolClass.id}-${ev.student.id}`}
                    className="bg-white transition-colors hover:bg-slate-50/70"
                  >
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-700">
                      {ev.schoolClass.name}
                    </td>

                    <td className="px-3 py-2 text-[13px] font-medium text-slate-900">
                      {ev.student.lastName}{' '}
                      <span className="font-normal text-slate-700">
                        {ev.student.firstName}
                      </span>
                    </td>

                    {CATEGORY_ORDER.map((cat) => {
                      const catEv = ev.byCategory[cat];
                      const dimmed =
                        categoryFilter !== 'ALL' && categoryFilter !== cat;
                      return (
                        <td
                          key={cat}
                          className={`px-2.5 py-2 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap ${
                            dimmed ? 'opacity-40' : ''
                          }`}
                        >
                          {catEv.completedTotal}
                        </td>
                      );
                    })}

                    <td className="px-2.5 py-2 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {ev.totalCompleted}
                    </td>

                    <td className="px-3 py-2 text-xs">
                      {relevantMissed.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600">
                          {relevantMissed.slice(0, 3).map((m) => (
                            <span
                              key={m.activityId}
                              className="inline-flex items-center gap-1"
                            >
                              {m.status === 'ASSENTE' ? (
                                <Clock className="h-3 w-3 text-amber-600" />
                              ) : (
                                <XCircle className="h-3 w-3 text-rose-600" />
                              )}
                              <span>
                                {m.status === 'ASSENTE' ? 'Ass.' : 'Non sv.'}:{' '}
                                {m.title} ({formatShortDate(m.date)})
                              </span>
                            </span>
                          ))}
                          {relevantMissed.length > 3 && (
                            <span className="text-slate-400">
                              +{relevantMissed.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="no-print px-2.5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenClass(ev.schoolClass.id)}
                        title={`Apri registro classe ${ev.schoolClass.name}`}
                        aria-label={`Apri registro classe ${ev.schoolClass.name}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-blue-700 transition-colors hover:bg-blue-50"
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
