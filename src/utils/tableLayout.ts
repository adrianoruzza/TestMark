import { Student } from '../types';

export type TableViewportTier = 'compact' | 'tablet' | 'desktop';

export const ACTIVITY_COL_WIDTH: Record<TableViewportTier, number> = {
  compact: 112,
  tablet: 120,
  desktop: 122,
};

export const SUMMARY_COL_WIDTH: Record<TableViewportTier, number> = {
  compact: 132,
  tablet: 152,
  desktop: 152,
};

export const EMPTY_ACTIVITIES_COL_WIDTH = 220;

const STUDENT_COL_BOUNDS: Record<TableViewportTier, { min: number; max: number }> = {
  compact: { min: 148, max: 218 },
  tablet: { min: 168, max: 252 },
  desktop: { min: 184, max: 282 },
};

let measureContext: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  if (typeof document === 'undefined') {
    measureContext = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    measureContext = canvas.getContext('2d');
  } catch {
    measureContext = null;
  }
  return measureContext;
}

function measureStudentNameWidth(fullName: string): number {
  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font =
      '500 12.5px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    return ctx.measureText(fullName).width;
  }
  // Deterministic fallback when Canvas 2D is unavailable (e.g. non-DOM tests)
  return fullName.length * 7.2;
}

export function getViewportTier(windowWidth: number): TableViewportTier {
  if (windowWidth < 640) return 'compact';
  if (windowWidth < 1024) return 'tablet';
  return 'desktop';
}

/**
 * Computes a deterministic, stable width for the sticky Student column based ONLY
 * on the longest student name in the class and the viewport tier.
 *
 * Independent of the number of activities so adding or removing columns never
 * resizes the Student column or causes horizontal layout jumps.
 */
export function computeStableStudentColumnWidth(
  students: Student[],
  tier: TableViewportTier
): number {
  const bounds = STUDENT_COL_BOUNDS[tier];
  if (students.length === 0) {
    return bounds.min;
  }

  let widestNamePx = 0;
  let anyHistory = false;

  for (const stu of students) {
    const fullName = `${stu.lastName} ${stu.firstName}`.trim();
    const w = measureStudentNameWidth(fullName);
    if (w > widestNamePx) widestNamePx = w;
    if (stu.archivedHistory && stu.archivedHistory.length > 0) {
      anyHistory = true;
    }
  }

  const horizontalPadding = tier === 'compact' ? 20 : 24;
  const indexNumberAndGap = tier === 'compact' ? 24 : 28;
  const historyIconSpace = anyHistory ? 18 : 0;
  // On desktop (lg+), reserve compact space for hover action buttons so names stay legible
  const hoverActionsSpace = tier === 'desktop' ? 42 : 0;
  const safetyBuffer = 10;

  const rawWidth = Math.ceil(
    widestNamePx +
      horizontalPadding +
      indexNumberAndGap +
      historyIconSpace +
      hoverActionsSpace +
      safetyBuffer
  );

  return Math.max(bounds.min, Math.min(bounds.max, rawWidth));
}

export interface RegisterColumnLayout {
  studentColWidth: number;
  activityColWidth: number;
  summaryColWidth: number;
  totalTableWidth: number;
}

export function computeRegisterColumnLayout(
  students: Student[],
  visibleActivityCount: number,
  tier: TableViewportTier
): RegisterColumnLayout {
  const studentColWidth = computeStableStudentColumnWidth(students, tier);
  const activityColWidth = ACTIVITY_COL_WIDTH[tier];
  const summaryColWidth = SUMMARY_COL_WIDTH[tier];
  const middleWidth =
    visibleActivityCount > 0
      ? visibleActivityCount * activityColWidth
      : EMPTY_ACTIVITIES_COL_WIDTH;

  return {
    studentColWidth,
    activityColWidth,
    summaryColWidth,
    totalTableWidth: studentColWidth + middleWidth + summaryColWidth,
  };
}
