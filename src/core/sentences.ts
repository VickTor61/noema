/**
 * Turns a token stream into speakable sentences as early as possible,
 * so the voice can start while the mind is still thinking.
 */
const END = /([.!?…]+["')\]]?)(\s+|$)|\n+/g;
const SOFT_LIMIT = 160; // break long run-ons at a comma/semicolon
const FIRST_CHUNK_MIN = 24;

export class SentenceStream {
  private buf = '';
  private emitted = 0;
  private readonly think = new ThinkFilter();

  /** Feed a delta; returns zero or more complete sentences. */
  push(delta: string): string[] {
    this.buf += this.think.push(delta);
    const out: string[] = [];
    let cut = 0;
    END.lastIndex = 0;
    for (let m = END.exec(this.buf); m; m = END.exec(this.buf)) {
      // Need trailing whitespace to be sure the sentence ended (avoids "3.14", "e.g.").
      if (m.index + m[0].length >= this.buf.length && !/\n/.test(m[0]) && !/\s$/.test(m[0])) break;
      const end = m.index + m[0].length;
      const s = clean(this.buf.slice(cut, end));
      if (s.length > 1 && !isAbbrev(this.buf.slice(cut, m.index + 1))) {
        out.push(s);
        cut = end;
      }
    }
    this.buf = this.buf.slice(cut);
    // Get the voice going sooner: the very first chunk may end at a comma.
    if (this.emitted === 0 && out.length === 0) {
      const i = this.buf.indexOf(', ', FIRST_CHUNK_MIN);
      if (i > 0 && i < SOFT_LIMIT) {
        out.push(clean(this.buf.slice(0, i + 1)));
        this.buf = this.buf.slice(i + 1);
      }
    }
    if (this.buf.length > SOFT_LIMIT) {
      const i = Math.max(this.buf.lastIndexOf(', '), this.buf.lastIndexOf('; '), this.buf.lastIndexOf(' — '));
      if (i > 40) {
        out.push(clean(this.buf.slice(0, i + 1)));
        this.buf = this.buf.slice(i + 1);
      }
    }
    const result = out.filter(Boolean);
    this.emitted += result.length;
    return result;
  }

  /** Flush whatever remains at end of stream. */
  flush(): string[] {
    const s = clean(this.buf + this.think.flush());
    this.buf = '';
    return s ? [s] : [];
  }

}

/** Removes <think>…</think> spans from a stream, tolerating tags split across deltas. */
class ThinkFilter {
  private pending = '';
  private inThink = false;

  push(delta: string): string {
    let s = this.pending + delta;
    let out = '';
    this.pending = '';
    for (;;) {
      const tag = this.inThink ? '</think>' : '<think>';
      const i = s.indexOf(tag);
      if (i < 0) {
        const keep = partialSuffix(s, tag);
        if (!this.inThink) out += s.slice(0, s.length - keep);
        this.pending = s.slice(s.length - keep);
        return out;
      }
      if (!this.inThink) out += s.slice(0, i);
      s = s.slice(i + tag.length);
      this.inThink = !this.inThink;
    }
  }

  flush(): string {
    const rest = this.inThink ? '' : this.pending;
    this.pending = '';
    this.inThink = false;
    return rest;
  }
}

function partialSuffix(s: string, tag: string): number {
  for (let n = Math.min(tag.length - 1, s.length); n > 0; n--) if (tag.startsWith(s.slice(-n))) return n;
  return 0;
}

const ABBREV = /\b(?:mr|mrs|ms|dr|st|vs|etc|e\.g|i\.e|no|approx|jr|sr)\.$/i;
const isAbbrev = (s: string) => ABBREV.test(s.trim());

/** Remove markdown and symbols that read badly aloud. */
export function clean(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, '')
    .replace(/[*_#>~]+/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
