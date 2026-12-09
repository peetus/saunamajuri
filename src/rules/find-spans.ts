import { type PriceSlot, type Rule, type Span } from "./types.js";

const SLOT_MINUTES = 15;
const SLOT_MS = SLOT_MINUTES * 60_000;
const DRIFT_ALLOWANCE = 1e-9;

/** A slot with its start parsed once, so neighbours compare as numbers. */
interface TimedSlot extends PriceSlot {
  at: number;
}

/** One qualifying start and what a run beginning there would average. */
interface Start {
  at: number;
  startDate: string;
  averagePrice: number;
}

/**
 * Finds every stretch during which `rule` is satisfiable, in time order.
 *
 * Time order rather than cheapest first: the cheapest stretch is normally
 * overnight, so ranking by price buries the span at an hour somebody would
 * actually use.
 */
export function findQualifyingSpans(slots: PriceSlot[], rule: Rule, now: Date): Span[] {
  const needed = Math.ceil(rule.durationMinutes / SLOT_MINUTES);
  if (needed <= 0) {
    return [];
  }

  const earliest = now.getTime() + rule.minLeadTimeMinutes * 60_000;
  const candidates = slots
    .map((slot): TimedSlot => ({ ...slot, at: Date.parse(slot.startDate) }))
    .filter((slot) => slot.at >= earliest)
    .sort((a, b) => a.at - b.at);

  return merge(qualifyingStarts(candidates, needed, rule.maxAveragePrice));
}

/** Every start at which a run of `needed` contiguous slots averages within `ceiling`. */
function qualifyingStarts(candidates: TimedSlot[], needed: number, ceiling: number): Start[] {
  const starts: Start[] = [];
  let sum = 0;
  let streak = 0;

  // A sliding sum over the current streak of contiguous slots, so each slot is
  // added and dropped once and the scan stays linear. A gap ends the streak, and
  // the sum starts again with the next one.
  for (let i = 0; i < candidates.length; i++) {
    if (i === 0 || candidates[i].at !== candidates[i - 1].at + SLOT_MS) {
      streak = 0;
      sum = 0;
    }
    streak++;
    sum += candidates[i].price;
    if (streak > needed) {
      sum -= candidates[i - needed].price;
    }
    if (streak < needed) {
      continue;
    }

    const averagePrice = sum / needed;
    // Finite rather than merely a number: NaN compares false against every
    // ceiling, so an unvalidated NaN would pass this test rather than fail it.
    // The allowance is for the sliding sum, which drifts: flat 0.1 prices average
    // 0.10000000000000002 after one slide, over a 0.1 ceiling. A billionth of a
    // cent is far above the drift and far below anything a bill could show.
    if (!Number.isFinite(averagePrice) || averagePrice > ceiling + DRIFT_ALLOWANCE) {
      continue;
    }

    const first = candidates[i - needed + 1];
    // Rounded for the email, so a flat run reads as one price, not 0.10-0.10.
    starts.push({ at: first.at, startDate: first.startDate, averagePrice: Math.round(averagePrice * 1e6) / 1e6 });
  }

  return starts;
}

/**
 * Groups starts one slot apart, so each span is a range the appliance may begin in.
 *
 * Starts rather than slots, which is the subtle part. Merging the slots whose
 * combined average is within the ceiling would admit a span containing runs
 * that are over it, and the promise a span makes is about every start inside
 * it, not about the stretch as a whole.
 */
function merge(starts: Start[]): Span[] {
  const spans: Span[] = [];
  let group: Start[] = [];

  const close = (): void => {
    if (group.length === 0) {
      return;
    }
    const averages = group.map((start) => start.averagePrice);
    spans.push({
      firstStart: group[0].startDate,
      lastStart: group[group.length - 1].startDate,
      cheapestPrice: Math.min(...averages),
      dearestPrice: Math.max(...averages),
    });
    group = [];
  };

  for (const start of starts) {
    if (group.length > 0 && start.at !== group[group.length - 1].at + SLOT_MS) {
      close();
    }
    group.push(start);
  }
  close();

  return spans;
}
