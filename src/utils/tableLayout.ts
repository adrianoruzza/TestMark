import { Student } from '../types';

export type TableViewportTier = 'compact' | 'tablet' | 'desktop';

export const ACTIVITY_COL_WIDTH: Record<TableViewportTier, number> = {
  compact: 112,
  tablet: 118,
  desktop: 120,
};

export const SUMMARY_COL_WIDTH: Record<TableViewportTier, number> = {
  compact: 132,
  tablet: 152,
  desktop: 152,
};

export const EMPTY_ACTIVITIES_COL_WIDTH = 220;

const STUDENT_COL_BOUNDS: Record<TableViewportTier, { min: number; max: number }> = {
  compact: { min: 140, max: 220 },
  tablet: { min: 152, max: 260 },
  desktop: { min: 156, max: 280 },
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

function measureStudentNameWidth(lastName: string, firstName: string): number {
  const cleanLast = lastName.trim();
  const cleanFirst = firstName.trim();
  const ctx = getMeasureContext();
  if (ctx) {
    const family =
      '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.font = `500 12.5px ${family}`;
    const lastW = ctx.measureText(cleanLast).width;
    const spaceW = cleanLast && cleanFirst ? ctx.measureText(' ').width : 0;
    ctx.font = `400 12.5px ${family}`;
    const firstW = ctx.measureText(cleanFirst).width;
    return lastW + spaceW + firstW;
  }
  // Deterministic fallback when Canvas 2D is unavailable (e.g. non-DOM tests)
  const full = `${cleanLast} ${cleanFirst}`.trim();
  return full.length * 7.1;
}

export function getViewportTier(windowWidth: number): TableViewportTier {
  if (windowWidth < 640) return 'compact';
  if (windowWidth < 1024) return 'tablet';
  return 'desktop';
}

/**
 * Computes a deterministic, stable width for the sticky Student column based ONLY
 * on the longest student name in the class plus a small readability margin.
 *
 * Completely independent of the number of activities so having 1, 2, or many
 * activities (or deleting them) never stretches or widens the Student column.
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
    const w = measureStudentNameWidth(stu.lastName, stu.firstName);
    if (w > widestNamePx) widestNamePx = w;
    if (stu.archivedHistory && stu.archivedHistory.length > 0) {
      anyHistory = true;
    }
  }

  const horizontalPadding = tier === 'compact' ? 20 : 24;
  const indexNumberAndGap = 26;
  const historyIconSpace = anyHistory ? 16 : 0;
  const readabilityMargin = 12;

  const rawWidth = Math.ceil(
    widestNamePx +
      horizontalPadding +
      indexNumberAndGap +
      historyIconSpace +
      readabilityMargin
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
