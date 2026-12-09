// Shared look for the profiles view (colors from proximity-profiles-solid).
export const PASTELS = ['#FF9AA2', '#FFB7B2', '#FFDAC1', '#E2F0CB', '#B5EAD7', '#C7CEEA'];

/** the same pastel for the same person everywhere (grid circle, sheet, island) */
export function pastelFor(key: string) {
  let n = 0;
  for (const ch of key) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return PASTELS[n % PASTELS.length];
}
