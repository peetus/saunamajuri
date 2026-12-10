import {
  BatchWriteCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
  type QueryCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { type PriceSlot, type Rule, type StartRange } from "../rules/types.js";
import { helsinkiDate } from "../time.js";

// Price slots are worthless once they are in the past, and TTL keeps the table
// permanently inside the 25 GB always-free tier without a cleanup job.
const PRICE_TTL_SECONDS = 30 * 24 * 60 * 60;

// The feed never looks more than a day and a half ahead, so a week is ample margin.
const NOTIFICATION_TTL_SECONDS = 7 * 24 * 60 * 60;

// DynamoDB rejects BatchWriteItem requests carrying more than 25 items.
const MAX_BATCH_ITEMS = 25;

// BatchWriteItem can partially succeed, returning the rest in UnprocessedItems.
// That is throttling rather than failure, so the leftovers are retried - each
// attempt waiting twice as long as the last, since an immediate retry throttles
// again. Five attempts, pausing 100, 200, 400 and 800 ms.
const MAX_BATCH_ATTEMPTS = 5;
const FIRST_BACKOFF_MS = 100;

export interface PriceStore {
  /** Upserts price slots. Safe to re-run: identical keys overwrite. */
  putPrices(slots: PriceSlot[], now: Date): Promise<void>;
}

export interface PriceReader {
  /** `day` is a Finnish calendar day, `YYYY-MM-DD`, as `helsinkiDate` renders it. */
  getPricesForDay(day: string): Promise<PriceSlot[]>;
}

/** Remembers which spans have already been emailed about, per rule. */
export interface NotificationLog {
  /**
   * The starts this rule has already alerted on, within the markers' lifetime.
   *
   * Only markers whose settings found every start the rule's current ones can.
   * A raised ceiling, a shorter lead time or another duration finds starts no
   * earlier marker covers, and one would otherwise hide them. A stricter rule
   * only finds fewer, so its markers still stand.
   */
  notifiedSpans(rule: Rule): Promise<StartRange[]>;
  /** Records that alerts went out, one marker per span. */
  markNotified(alerts: { rule: Rule; span: StartRange }[], now: Date): Promise<void>;
}

export interface DynamoStoreDeps {
  client: DynamoDBDocumentClient;
  tableName: string;
  /** Injected so tests do not spend real seconds in the retry backoff. */
  delay?: (ms: number) => Promise<void>;
}

export function createDynamoPriceStore({
  client,
  tableName,
  delay = sleep,
}: DynamoStoreDeps): PriceStore & PriceReader {
  return {
    async putPrices(slots: PriceSlot[], now: Date): Promise<void> {
      const ttl = Math.floor(now.getTime() / 1000) + PRICE_TTL_SECONDS;
      const items = slots.map((slot) => ({
        // The Finnish calendar day, not the UTC one, so "today's prices" is a
        // single query for the only users this serves.
        pk: `PRICE#${helsinkiDate(new Date(slot.startDate))}`,
        sk: slot.startDate,
        price: slot.price,
        ttl,
      }));

      await putItems(client, tableName, items, delay);
    },

    async getPricesForDay(day: string): Promise<PriceSlot[]> {
      const items = await queryAll(client, {
        TableName: tableName,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": `PRICE#${day}` },
      });

      // Mapped back to the domain shape so the key layout stays in this file.
      return items.map((item) => ({ startDate: item.sk as string, price: item.price as number }));
    },
  };
}

/**
 * Runs a Query to exhaustion.
 *
 * A Query stops at a megabyte and hands back a cursor. Reading only the first
 * page returns a prefix of the answer with no error: for rules, alerting on a
 * subset of them, and for markers, a duplicate email.
 */
export async function queryAll(
  client: DynamoDBDocumentClient,
  input: QueryCommandInput,
): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;

  do {
    const result = await client.send(new QueryCommand({ ...input, ExclusiveStartKey: cursor }));
    items.push(...(result.Items ?? []));
    cursor = result.LastEvaluatedKey;
  } while (cursor !== undefined);

  return items;
}

type WriteRequest = { PutRequest: { Item: Record<string, unknown> } };

/** Writes `items` in batches of 25, the most one BatchWriteItem accepts. */
async function putItems(
  client: DynamoDBDocumentClient,
  tableName: string,
  items: Record<string, unknown>[],
  delay: (ms: number) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += MAX_BATCH_ITEMS) {
    const requests = items.slice(i, i + MAX_BATCH_ITEMS).map((Item) => ({ PutRequest: { Item } }));
    await writeBatch(client, tableName, requests, delay);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeBatch(
  client: DynamoDBDocumentClient,
  tableName: string,
  requests: WriteRequest[],
  delay: (ms: number) => Promise<void>,
): Promise<void> {
  let pending = requests;

  for (let attempt = 1; attempt <= MAX_BATCH_ATTEMPTS; attempt++) {
    const result = await client.send(new BatchWriteCommand({ RequestItems: { [tableName]: pending } }));

    const unprocessed = result.UnprocessedItems?.[tableName] ?? [];
    if (unprocessed.length === 0) {
      return;
    }

    pending = unprocessed as WriteRequest[];
    if (attempt < MAX_BATCH_ATTEMPTS) {
      await delay(FIRST_BACKOFF_MS * 2 ** (attempt - 1));
    }
  }

  throw new Error(
    `BatchWriteItem left ${String(pending.length)} items unprocessed after ${String(MAX_BATCH_ATTEMPTS)} attempts`,
  );
}

/** The settings that decide which starts a rule finds, as a marker records them. */
type MadeUnder = Pick<Rule, "durationMinutes" | "maxAveragePrice" | "minLeadTimeMinutes">;

function madeUnder({ durationMinutes, maxAveragePrice, minLeadTimeMinutes }: Rule): MadeUnder {
  return { durationMinutes, maxAveragePrice, minLeadTimeMinutes };
}

function isMadeUnder(value: unknown): value is MadeUnder {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { durationMinutes, maxAveragePrice, minLeadTimeMinutes } = value as Record<string, unknown>;
  return (
    typeof durationMinutes === "number" && typeof maxAveragePrice === "number" && typeof minLeadTimeMinutes === "number"
  );
}

/** True when a marker made under `made` found every start `rule` can, so it still covers them. */
function stillCovers(made: unknown, rule: Rule): boolean {
  // Markers from before settings were recorded. Counting them avoids sending
  // every live alert again on deploy, and they expire within the week.
  if (made === undefined) {
    return true;
  }
  // Settings that cannot be read say nothing about what the marker covers.
  // Trusting them could hold back an alert, which costs more than a repeat.
  if (!isMadeUnder(made)) {
    return false;
  }
  return (
    made.durationMinutes === rule.durationMinutes &&
    rule.maxAveragePrice <= made.maxAveragePrice &&
    rule.minLeadTimeMinutes >= made.minLeadTimeMinutes
  );
}

export function createDynamoNotificationLog({ client, tableName, delay = sleep }: DynamoStoreDeps): NotificationLog {
  return {
    async notifiedSpans(rule: Rule): Promise<StartRange[]> {
      const items = await queryAll(client, {
        TableName: tableName,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": `NOTIF#${rule.id}` },
        // An eventually consistent read can miss a marker written moments ago,
        // and the cost of missing one is a duplicate email.
        ConsistentRead: true,
      });

      return items
        .filter((item) => stillCovers(item.madeUnder, rule))
        .map((item) => ({ firstStart: item.sk as string, lastStart: item.lastStart as string }));
    },

    async markNotified(alerts: { rule: Rule; span: StartRange }[], now: Date): Promise<void> {
      const ttl = Math.floor(now.getTime() / 1000) + NOTIFICATION_TTL_SECONDS;
      // One batch rejects a repeated key, and there is none: a rule's spans never
      // share a first start.
      const items = alerts.map(({ rule, span }) => ({
        pk: `NOTIF#${rule.id}`,
        sk: span.firstStart,
        lastStart: span.lastStart,
        madeUnder: madeUnder(rule),
        ttl,
      }));

      await putItems(client, tableName, items, delay);
    },
  };
}
