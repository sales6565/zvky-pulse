// @pulse/core — TypeScript port of the prototype's PulseCore engine. Public surface mirrors the original
// module's exports (see handoff prototype/src/app.js) so equivalence can be tested name by name.
export * from './types.js';
export { DAY, iso2n, n2iso, dow, serial2n, addDays, fmt, MON, WD } from './dates.js';
export { clean, key, compact, slug, uid, setIdGenerator } from './strings.js';
export { DEFAULT_LEVELS, DEFAULT_SOFTWARE, SKILL_TO_SOFTWARE, PALETTE, defaultSettings, emptyState } from './defaults.js';
export { classify, type CellClass } from './classify.js';
export { rowsOf, isSerialDate, parsePlanner, parseRunning, firstIdx, ckey, splitProject, normLevel, DISC } from './parse.js';
export type { PlannerParse, RunningParse, PlannerPerson, InfoEntry } from './parse.js';
export { familyOf, assignColors, hexToRgb, rgbToHex, shade, textOn } from './colors.js';
export { runsFromCells, mkIsWork, subtract, WORK, normalizeRanges } from './ranges.js';
export { incomingFrom, type Incoming, type IncomingResource, type IncomingProject } from './incoming.js';
export { mergeImport, type MergeDecisions, type MergePreview } from './merge.js';
export { ST, ST_NAME, buildMatrix, rangesOn, metrics, statusAt, scan, availability, segments, weekGrid } from './matrix.js';
export type { Matrix, MatrixRow, Metrics, Availability, Segment } from './matrix.js';
export { gridFromState, decodeCell, makeSnapshot, diffGrids, countWork, diffMasters, type Grid } from './snapshots.js';
export { findConflicts, applyAllocation, type AllocationMode } from './allocation.js';
export { warnings, projectStaff, type Warning } from './warnings.js';
export { parseLeaveTracker } from './leave.js';
