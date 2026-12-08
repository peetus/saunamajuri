import { type Span } from "./types.js";

/**
 * True when two spans offer a start time in common, so the second would repeat
 * an alert rather than make a new one.
 *
 * Compared by the starts each span offers, not by the stretch its runs cover.
 * A run from a later start can reach into an earlier span's stretch when
 * dearer starts lie between them, and none of those later starts has been
 * reported.
 */
export function overlaps(a: Span, b: Span): boolean {
  return a.firstStart <= b.lastStart && b.firstStart <= a.lastStart;
}
