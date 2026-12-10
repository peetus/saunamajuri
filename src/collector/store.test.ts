import { describe, expect, it, vi } from "vitest";
import { type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { createDynamoNotificationLog, createDynamoPriceStore } from "./store.js";
import { type PriceSlot, type Rule, type StartRange } from "../rules/types.js";

const NOW = new Date("2026-09-21T00:00:00.000Z");
const TABLE = "prices";

const noDelay = (): Promise<void> => Promise.resolve();

function fakeClient(sends: unknown[] = []): { client: DynamoDBDocumentClient; calls: unknown[] } {
  const calls: unknown[] = [];
  const client = {
    send: vi.fn((command: { input: unknown }) => {
      calls.push(command.input);
      return Promise.resolve(sends[calls.length - 1] ?? {});
    }),
  };
  return { client: client as unknown as DynamoDBDocumentClient, calls };
}

function slots(count: number): PriceSlot[] {
  const start = new Date("2026-09-21T00:00:00.000Z").getTime();
  return Array.from({ length: count }, (_, i) => ({
    startDate: new Date(start + i * 15 * 60_000).toISOString(),
    price: i,
  }));
}

describe("createDynamoPriceStore", () => {
  it("writes nothing when there are no slots", async () => {
    const { client, calls } = fakeClient();
    await createDynamoPriceStore({ client, tableName: TABLE }).putPrices([], NOW);
    expect(calls).toHaveLength(0);
  });

  it("keys each slot by Finnish day and start time, with a 30-day TTL", async () => {
    const { client, calls } = fakeClient();
    await createDynamoPriceStore({ client, tableName: TABLE }).putPrices(slots(1), NOW);

    const input = calls[0] as { RequestItems: Record<string, { PutRequest: { Item: Record<string, unknown> } }[]> };
    expect(input.RequestItems[TABLE][0].PutRequest.Item).toEqual({
      pk: "PRICE#2026-09-21",
      sk: "2026-09-21T00:00:00.000Z",
      price: 0,
      ttl: Math.floor(NOW.getTime() / 1000) + 30 * 24 * 60 * 60,
    });
  });

  // 21:00Z is midnight in Helsinki in September.
  it("puts a late-evening UTC slot in the next Finnish day's partition", async () => {
    const { client, calls } = fakeClient();
    await createDynamoPriceStore({ client, tableName: TABLE }).putPrices(
      [{ startDate: "2026-09-21T21:00:00.000Z", price: 1 }],
      NOW,
    );

    const input = calls[0] as { RequestItems: Record<string, { PutRequest: { Item: Record<string, unknown> } }[]> };
    expect(input.RequestItems[TABLE][0].PutRequest.Item.pk).toBe("PRICE#2026-09-22");
  });

  it("splits into batches of 25, because DynamoDB rejects more", async () => {
    const { client, calls } = fakeClient();
    await createDynamoPriceStore({ client, tableName: TABLE }).putPrices(slots(60), NOW);

    const sizes = calls.map(
      (input) => (input as { RequestItems: Record<string, unknown[]> }).RequestItems[TABLE].length,
    );
    expect(sizes).toEqual([25, 25, 10]);
  });

  it("retries items DynamoDB leaves unprocessed", async () => {
    const leftover = [{ PutRequest: { Item: { pk: "PRICE#2026-09-21", sk: "x" } } }];
    const { client, calls } = fakeClient([{ UnprocessedItems: { [TABLE]: leftover } }, {}]);

    await createDynamoPriceStore({ client, tableName: TABLE }).putPrices(slots(1), NOW);

    expect(calls).toHaveLength(2);
    expect((calls[1] as { RequestItems: Record<string, unknown[]> }).RequestItems[TABLE]).toEqual(leftover);
  });

  it("gives up after exactly five unprocessed responses", async () => {
    const leftover = [{ PutRequest: { Item: { pk: "PRICE#2026-09-21", sk: "x" } } }];
    const { client, calls } = fakeClient(
      Array.from({ length: 9 }, () => ({ UnprocessedItems: { [TABLE]: leftover } })),
    );

    await expect(
      createDynamoPriceStore({ client, tableName: TABLE, delay: noDelay }).putPrices(slots(1), NOW),
    ).rejects.toThrow("left 1 items unprocessed");
    // Without this the test passes for an unbounded retry loop too.
    expect(calls).toHaveLength(5);
  });

  // Retrying a throttle with no pause just throttles again.
  it("backs off exponentially between retries, and not after the last", async () => {
    const leftover = [{ PutRequest: { Item: { pk: "PRICE#2026-09-21", sk: "x" } } }];
    const { client } = fakeClient(Array.from({ length: 9 }, () => ({ UnprocessedItems: { [TABLE]: leftover } })));
    const waits: number[] = [];

    await expect(
      createDynamoPriceStore({
        client,
        tableName: TABLE,
        delay: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }).putPrices(slots(1), NOW),
    ).rejects.toThrow("unprocessed");

    expect(waits).toEqual([100, 200, 400, 800]);
  });

  it("does not wait at all when the first write succeeds", async () => {
    const { client } = fakeClient();
    const waits: number[] = [];

    await createDynamoPriceStore({
      client,
      tableName: TABLE,
      delay: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    }).putPrices(slots(1), NOW);

    expect(waits).toEqual([]);
  });

  it("propagates a client failure rather than swallowing it", async () => {
    const client = { send: vi.fn(() => Promise.reject(new Error("ProvisionedThroughputExceeded"))) };

    await expect(
      createDynamoPriceStore({ client: client as unknown as DynamoDBDocumentClient, tableName: TABLE }).putPrices(
        slots(1),
        NOW,
      ),
    ).rejects.toThrow("ProvisionedThroughputExceeded");
  });
});

describe("createDynamoNotificationLog", () => {
  const SAUNA: Rule = { id: "sauna", durationMinutes: 120, maxAveragePrice: 3, minLeadTimeMinutes: 60 };
  const LAUNDRY: Rule = { id: "laundry", durationMinutes: 90, maxAveragePrice: 2, minLeadTimeMinutes: 0 };
  const SPAN: StartRange = { firstStart: "2026-09-21T22:00:00.000Z", lastStart: "2026-09-21T23:00:00.000Z" };

  /** A stored marker as `markNotified` writes it, for `rule` as given. */
  function marker(rule: Rule, span: StartRange): Record<string, unknown> {
    return {
      pk: `NOTIF#${rule.id}`,
      sk: span.firstStart,
      lastStart: span.lastStart,
      madeUnder: {
        durationMinutes: rule.durationMinutes,
        maxAveragePrice: rule.maxAveragePrice,
        minLeadTimeMinutes: rule.minLeadTimeMinutes,
      },
      ttl: Math.floor(NOW.getTime() / 1000) + 7 * 24 * 60 * 60,
    };
  }

  it("reports no spans when nothing has been sent", async () => {
    const { client } = fakeClient([{}]);

    await expect(createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans(SAUNA)).resolves.toEqual([]);
  });

  // The caller compares the range of starts, so the last start matters as much
  // as the first. Returning only the key would leave every range without an end.
  it("returns each stored range whole, not just its key", async () => {
    const { client } = fakeClient([{ Items: [marker(SAUNA, SPAN)] }]);

    await expect(createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans(SAUNA)).resolves.toEqual([
      SPAN,
    ]);
  });

  it.each([
    ["a raised ceiling", { maxAveragePrice: 4 }],
    ["a shorter lead time", { minLeadTimeMinutes: 0 }],
    ["a shorter run", { durationMinutes: 60 }],
    ["a longer run", { durationMinutes: 180 }],
  ])("ignores a marker made before %s, which finds starts it does not cover", async (_case, edit) => {
    const { client } = fakeClient([{ Items: [marker(SAUNA, SPAN)] }]);

    await expect(
      createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans({ ...SAUNA, ...edit }),
    ).resolves.toEqual([]);
  });

  it.each([
    ["a lowered ceiling", { maxAveragePrice: 2 }],
    ["a longer lead time", { minLeadTimeMinutes: 120 }],
  ])("keeps a marker made before %s, which only finds fewer starts", async (_case, edit) => {
    const { client } = fakeClient([{ Items: [marker(SAUNA, SPAN)] }]);

    await expect(
      createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans({ ...SAUNA, ...edit }),
    ).resolves.toEqual([SPAN]);
  });

  it("counts a marker written before settings were recorded", async () => {
    const legacy = marker(SAUNA, SPAN);
    delete legacy.madeUnder;
    const { client } = fakeClient([{ Items: [legacy] }]);

    await expect(
      createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans({ ...SAUNA, maxAveragePrice: 9 }),
    ).resolves.toEqual([SPAN]);
  });

  it.each([
    ["null", null],
    ["a string", "120"],
    ["missing a field", { durationMinutes: 120, maxAveragePrice: 3 }],
    ["holding a number as a string", { durationMinutes: 120, maxAveragePrice: "9", minLeadTimeMinutes: 60 }],
  ])("ignores a marker whose recorded settings are %s", async (_case, madeUnder) => {
    const { client } = fakeClient([{ Items: [{ ...marker(SAUNA, SPAN), madeUnder }] }]);

    await expect(createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans(SAUNA)).resolves.toEqual([]);
  });

  it("follows the cursor across pages of markers", async () => {
    const later: StartRange = { firstStart: "2026-09-22T02:00:00.000Z", lastStart: "2026-09-22T03:00:00.000Z" };
    const { client, calls } = fakeClient([
      { Items: [marker(SAUNA, SPAN)], LastEvaluatedKey: { pk: "NOTIF#sauna", sk: SPAN.firstStart } },
      { Items: [marker(SAUNA, later)] },
    ]);

    await expect(createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans(SAUNA)).resolves.toEqual([
      SPAN,
      later,
    ]);
    expect(calls).toHaveLength(2);
  });

  // A stale read here sends the duplicate the markers exist to prevent.
  it("reads the rule's markers consistently", async () => {
    const { client, calls } = fakeClient([{}]);
    await createDynamoNotificationLog({ client, tableName: TABLE }).notifiedSpans(SAUNA);

    expect(calls[0]).toEqual({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": "NOTIF#sauna" },
      ConsistentRead: true,
    });
  });

  // Two rules can legitimately alert on the same span, so the rule id has to
  // be part of the key rather than only the timestamp.
  it("keys markers per rule, so one rule does not suppress another", async () => {
    const { client, calls } = fakeClient([{}, {}]);
    const log = createDynamoNotificationLog({ client, tableName: TABLE });

    await log.notifiedSpans(SAUNA);
    await log.notifiedSpans(LAUNDRY);

    expect(
      calls.map((input) => (input as { ExpressionAttributeValues: Record<string, string> }).ExpressionAttributeValues),
    ).toEqual([{ ":pk": "NOTIF#sauna" }, { ":pk": "NOTIF#laundry" }]);
  });

  it("writes every marker of a run in one batch, with a seven-day TTL from the injected clock", async () => {
    const { client, calls } = fakeClient();
    const later: StartRange = { firstStart: "2026-09-22T02:00:00.000Z", lastStart: "2026-09-22T03:00:00.000Z" };

    await createDynamoNotificationLog({ client, tableName: TABLE, delay: noDelay }).markNotified(
      [
        { rule: SAUNA, span: SPAN },
        { rule: SAUNA, span: later },
        { rule: LAUNDRY, span: SPAN },
      ],
      NOW,
    );

    expect(calls).toEqual([
      {
        RequestItems: {
          [TABLE]: [marker(SAUNA, SPAN), marker(SAUNA, later), marker(LAUNDRY, SPAN)].map((Item) => ({
            PutRequest: { Item },
          })),
        },
      },
    ]);
  });
});

describe("getPricesForDay", () => {
  it("follows the cursor across pages", async () => {
    const { client, calls } = fakeClient([
      {
        Items: [{ sk: "2026-09-22T00:00:00.000Z", price: 1 }],
        LastEvaluatedKey: { pk: "PRICE#2026-09-22", sk: "2026-09-22T00:00:00.000Z" },
      },
      { Items: [{ sk: "2026-09-22T00:15:00.000Z", price: 2 }] },
    ]);

    await expect(createDynamoPriceStore({ client, tableName: TABLE }).getPricesForDay("2026-09-22")).resolves.toEqual([
      { startDate: "2026-09-22T00:00:00.000Z", price: 1 },
      { startDate: "2026-09-22T00:15:00.000Z", price: 2 },
    ]);
    expect(calls).toHaveLength(2);
  });

  it("returns an empty list for a day with no stored prices", async () => {
    const { client } = fakeClient([{}]);

    await expect(createDynamoPriceStore({ client, tableName: TABLE }).getPricesForDay("2026-09-22")).resolves.toEqual(
      [],
    );
  });

  // The DynamoDB key layout must not escape this file: callers get PriceSlot.
  it("maps items back to PriceSlot, not raw items", async () => {
    const { client } = fakeClient([
      { Items: [{ pk: "PRICE#2026-09-22", sk: "2026-09-22T00:00:00.000Z", price: 1.5, ttl: 123 }] },
    ]);

    await expect(createDynamoPriceStore({ client, tableName: TABLE }).getPricesForDay("2026-09-22")).resolves.toEqual([
      { startDate: "2026-09-22T00:00:00.000Z", price: 1.5 },
    ]);
  });

  it("queries the day's partition", async () => {
    const { client, calls } = fakeClient([{}]);
    await createDynamoPriceStore({ client, tableName: TABLE }).getPricesForDay("2026-09-22");

    expect(calls[0]).toEqual({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": "PRICE#2026-09-22" },
    });
  });

  // A Finnish day is one partition, so this is a keyed Query and never a Scan.
  it("never issues a Scan", async () => {
    const { client, calls } = fakeClient([{}]);
    await createDynamoPriceStore({ client, tableName: TABLE }).getPricesForDay("2026-09-22");

    expect(calls[0]).toHaveProperty("KeyConditionExpression");
  });
});
