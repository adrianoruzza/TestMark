import * as XLSX from 'xlsx';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  STATUS_META,
  SchoolClass,
} from '../types';
import {
  StudentEvaluation,
  evaluateStudent,
  formatFullDate,
  getStudentStatus,
  sortActivitiesChronologically,
  sortStudentsAlphabetically,
} from './calculations';

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE & formula execution)
 * by prefixing strings that start with formula trigger characters.
 */
export function sanitizeExcelCell(value: string): string {
  if (!value) return '';
  if (/^[\t\r ]*[=+\-@]/.test(value) || value.startsWith('\t') || value.startsWith('\r')) {
    return `'${value}`;
  }
  return value;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim() || 'Classe';
  return cleaned.slice(0, 31);
}

function buildClassWorksheet(schoolClass: SchoolClass): XLSX.WorkSheet {
  const sortedActivities = sortActivitiesChronologically(schoolClass.activities);
  const sortedStudents = sortStudentsAlphabetically(schoolClass.students);

  const headerRow = [
    'N.',
    'Cognome',
    'Nome',
    ...sortedActivities.map((a) =>
      sanitizeExcelCell(
        `${a.title} (${CATEGORY_META[a.category].shortLabel} - ${formatFullDate(a.date)})`
      )
    ),
    'Compiti grafici svolti',
    'Interrogazioni orali svolte',
    'Consegne pratiche svolte',
    'Totale svolti',
    'Assenze',
    'Non svolti',
  ];

  const dataRows = sortedStudents.map((student, idx) => {
    const evalResult = evaluateStudent(student, schoolClass);
    return [
      idx + 1,
      sanitizeExcelCell(student.lastName),
      sanitizeExcelCell(student.firstName),
      ...sortedActivities.map((act) => {
        const status = getStudentStatus(student, act.id);
        return status === 'PENDENTE' ? '' : STATUS_META[status].label;
      }),
      evalResult.byCategory.COMPITO_GRAFICO.completedTotal,
      evalResult.byCategory.INTERROGAZIONE_ORALE.completedTotal,
      evalResult.byCategory.CONSEGNA_PRATICO.completedTotal,
      evalResult.totalCompleted,
      evalResult.totalAbsent,
      evalResult.totalNotDone,
    ];
  });

  const sheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);

  sheet['!cols'] = [
    { wch: 5 },
    { wch: 18 },
    { wch: 16 },
    ...sortedActivities.map(() => ({ wch: 20 })),
    { wch: 20 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
  ];

  return sheet;
}

function buildReportWorksheet(evaluations: StudentEvaluation[]): XLSX.WorkSheet {
  const headers = [
    'Classe',
    'Cognome',
    'Nome',
    'Compiti grafici svolti',
    'Interrogazioni orali svolte',
    'Consegne pratiche svolte',
    'Totale svolti',
    'Assenze',
    'Non svolti',
    'Prove da recuperare',
  ];

  const rows = evaluations.map((ev) => [
    sanitizeExcelCell(ev.schoolClass.name),
    sanitizeExcelCell(ev.student.lastName),
    sanitizeExcelCell(ev.student.firstName),
    ev.byCategory.COMPITO_GRAFICO.completedTotal,
    ev.byCategory.INTERROGAZIONE_ORALE.completedTotal,
    ev.byCategory.CONSEGNA_PRATICO.completedTotal,
    ev.totalCompleted,
    ev.totalAbsent,
    ev.totalNotDone,
    sanitizeExcelCell(
      ev.missedActivities
        .map(
          (m) =>
            `${m.status === 'ASSENTE' ? 'Ass.' : 'Non sv.'}: ${m.title} (${formatFullDate(m.date)})`
        )
        .join('; ')
    ),
  ]);

  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  sheet['!cols'] = [
    { wch: 10 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 42 },
  ];
  return sheet;
}

export function exportClassToExcel(schoolClass: SchoolClass): void {
  const wb = XLSX.utils.book_new();
  const ws = buildClassWorksheet(schoolClass);
  XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(`Classe ${schoolClass.name}`));
  const dateStr = new Date().toISOString().slice(0, 10);
  const safeName = schoolClass.name.replace(/[^\w.-]+/g, '_');
  XLSX.writeFile(wb, `registro-classe-${safeName}-${dateStr}.xlsx`);
}

export function exportAllClassesToExcel(classes: SchoolClass[]): void {
  const wb = XLSX.utils.book_new();
  const allEvals: StudentEvaluation[] = [];

  for (const cls of classes) {
    for (const stu of sortStudentsAlphabetically(cls.students)) {
      allEvals.push(evaluateStudent(stu, cls));
    }
  }

  XLSX.utils.book_append_sheet(wb, buildReportWorksheet(allEvals), 'Resoconto Generale');

  const usedNames = new Set<string>(['Resoconto Generale']);
  for (const cls of classes) {
    let base = sanitizeSheetName(`Classe ${cls.name}`);
    let counter = 2;
    while (usedNames.has(base)) {
      base = sanitizeSheetName(`Classe ${cls.name} (${counter})`);
      counter += 1;
    }
    usedNames.add(base);
    XLSX.utils.book_append_sheet(wb, buildClassWorksheet(cls), base);
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `registro-prove-completo-${dateStr}.xlsx`);
}

export function exportResocontoToExcel(
  evaluations: StudentEvaluation[],
  label = 'resoconto'
): void {
  const wb = XLSX.utils.book_new();
  const ws = buildReportWorksheet(evaluations);
  XLSX.utils.book_append_sheet(wb, ws, 'Resoconto Prove');

  const totalStudents = evaluations.length;
  const totalCompleted = evaluations.reduce((sum, e) => sum + e.totalCompleted, 0);
  const totalAbsent = evaluations.reduce((sum, e) => sum + e.totalAbsent, 0);
  const totalNotDone = evaluations.reduce((sum, e) => sum + e.totalNotDone, 0);

  const summaryRows = [
    ['Sintesi Resoconto', 'Valore'],
    ['Studenti analizzati', totalStudents],
    ['Totale prove svolte', totalCompleted],
    ['Totale assenze', totalAbsent],
    ['Totale prove non svolte', totalNotDone],
    ...CATEGORY_ORDER.map((cat) => [
      `${CATEGORY_META[cat].pluralLabel} svolti`,
      evaluations.reduce((sum, e) => sum + e.byCategory[cat].completedTotal, 0),
    ]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 36 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Sintesi');

  const dateStr = new Date().toISOString().slice(0, 10);
  const safeLabel = label.replace(/[^\w.-]+/g, '_');
  XLSX.writeFile(wb, `registro-prove-${safeLabel}-${dateStr}.xlsx`);
}
