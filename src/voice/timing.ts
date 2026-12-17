/** Splits a line into display words and estimates when each is spoken. */
export function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * Relative start time (0..1) for each word, weighting by length and the
 * pause implied by trailing punctuation. Good to within a syllable or so.
 */
export function wordStarts(ws: string[]): number[] {
  const weight = (w: string) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length) + (/[,;:]$/.test(w) ? 3 : /[.!?…]$/.test(w) ? 4 : 0);
  const total = ws.reduce((n, w) => n + weight(w), 0) || 1;
  let acc = 0;
  return ws.map((w) => {
    const s = acc / total;
    acc += weight(w);
    return s;
  });
}
