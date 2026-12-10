// What the dark map shows from which zoom (same numbers as STYLES_DARK in engine/src/engine.cpp:
// keep them in step). Used by the admin zoom readout.
export const DETAIL_LEVELS: { from: number; what: string }[] = [
  { from: 0, what: 'freeways + main roads' },
  { from: 7, what: 'city names' },
  { from: 10, what: 'town names' },
  { from: 11, what: 'bigger streets' },
  { from: 12, what: 'suburb names' },
  { from: 13.5, what: 'neighborhood names' },
  { from: 14, what: 'neighborhood streets' },
  { from: 16, what: 'alleys, service roads, buildings' },
  { from: 17, what: 'footpaths' },
];

/** "neighborhood streets" for what showed up last, and what comes next */
export function detailAt(zoom: number) {
  const shown = DETAIL_LEVELS.filter((d) => zoom >= d.from);
  const next = DETAIL_LEVELS.find((d) => zoom < d.from) ?? null;
  return { latest: shown[shown.length - 1]?.what ?? '', next };
}
