import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { describe, expect, it } from "vitest";
import { createRouter, type Router } from "./routes.js";
import { RULE_LIMIT, RuleLimitError, type RuleStore } from "../collector/rule-store.js";
import { type PriceReader } from "../collector/store.js";
import { type PriceSlot, type Rule } from "../rules/types.js";

// 12:00Z on 22 September is 15:00 in Helsinki, so "today" is 2026-09-22 either
// way. The UTC-evening case below is the one that separates them.
const NOW = new Date("2026-09-22T12:00:00.000Z");

const SAUNA: Rule = { id: "sauna", durationMinutes: 120, maxAveragePrice: 3, minLeadTimeMinutes: 720 };

const SLOTS: PriceSlot[] = [{ startDate: "2026-09-22T00:00:00.000Z", price: 1.5 }];

interface Recorded {
  putRules: Rule[];
  daysQueried: string[];
}

function router(
  overrides: Partial<RuleStore & PriceReader> = {},
  now: Date = NOW,
): { route: Router; recorded: Recorded } {
  const recorded: Recorded = { putRules: [], daysQueried: [] };

  const rules: RuleStore = {
    getRules: overrides.getRules ?? (() => Promise.resolve([SAUNA])),
    putRule:
      overrides.putRule ??
      ((rule) => {
        recorded.putRules.push(rule);
        return Promise.resolve();
      }),
  };
  const prices: PriceReader = {
    getPricesForDay:
      overrides.getPricesForDay ??
      ((day) => {
        recorded.daysQueried.push(day);
        return Promise.resolve(SLOTS);
      }),
  };

  return { route: createRouter({ rules, prices, now: () => now }), recorded };
}

function request(method: string, path: string, options: { body?: string; day?: string } = {}): APIGatewayProxyEventV2 {
  return {
    rawPath: path,
    requestContext: { http: { method } },
    queryStringParameters: options.day === undefined ? undefined : { day: options.day },
    body: options.body,
  } as unknown as APIGatewayProxyEventV2;
}

const bodyOf = (response: { body?: string }): unknown => JSON.parse(response.body ?? "null");

describe("GET /prices", () => {
  it("defaults to the current Finnish day", async () => {
    const { route, recorded } = router();
    const response = await route(request("GET", "/prices"));

    expect(response.statusCode).toBe(200);
    expect(recorded.daysQueried).toEqual(["2026-09-22"]);
    expect(bodyOf(response)).toEqual({ day: "2026-09-22", prices: SLOTS });
  });

  // 21:30Z is already past midnight in Helsinki, so "today" is the 23rd. Using
  // the UTC date here would return the wrong day for three hours every night.
  it("uses the Finnish day, not the UTC one, late in the UTC evening", async () => {
    const { route, recorded } = router({}, new Date("2026-09-22T21:30:00.000Z"));
    await route(request("GET", "/prices"));

    expect(recorded.daysQueried).toEqual(["2026-09-23"]);
  });

  it("treats an empty day as absent", async () => {
    const { route, recorded } = router();
    await route(request("GET", "/prices", { day: "" }));

    expect(recorded.daysQueried).toEqual(["2026-09-22"]);
  });

  it("honours an explicit day", async () => {
    const { route, recorded } = router();
    await route(request("GET", "/prices", { day: "2026-01-15" }));

    expect(recorded.daysQueried).toEqual(["2026-01-15"]);
  });

  it.each([
    ["an impossible month", "2026-13-01"],
    ["a day past the month's end", "2026-04-31"],
    ["the 29th of February outside a leap year", "2026-02-29"],
    ["a path", "../x"],
    ["a single-digit month", "2026-1-15"],
    ["two days, as repeated parameters arrive", "2026-01-15,2026-01-16"],
    ["a value too long for a partition key", "2026-01-15".repeat(300)],
  ])("rejects a day that is %s without reading the store", async (_case, day) => {
    const { route, recorded } = router();
    const response = await route(request("GET", "/prices", { day }));

    expect(response.statusCode).toBe(400);
    expect(recorded.daysQueried).toEqual([]);
  });

  it("reads the 29th of February in a leap year", async () => {
    const { route, recorded } = router();
    await route(request("GET", "/prices", { day: "2028-02-29" }));

    expect(recorded.daysQueried).toEqual(["2028-02-29"]);
  });

  it("returns an empty list rather than an error for a day with no data", async () => {
    const { route } = router({ getPricesForDay: () => Promise.resolve([]) });
    const response = await route(request("GET", "/prices", { day: "2020-01-01" }));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual({ day: "2020-01-01", prices: [] });
  });
});

describe("GET /rules", () => {
  it("returns the stored rules", async () => {
    const { route } = router();
    const response = await route(request("GET", "/rules"));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual({ rules: [SAUNA] });
  });

  it("returns an empty list when none are stored", async () => {
    const { route } = router({ getRules: () => Promise.resolve([]) });

    expect(bodyOf(await route(request("GET", "/rules")))).toEqual({ rules: [] });
  });
});

describe("PUT /rules", () => {
  it("stores a valid rule and names it back", async () => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: JSON.stringify(SAUNA) }));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual({ saved: "sauna" });
    expect(recorded.putRules).toEqual([SAUNA]);
  });

  it("rejects a missing body", async () => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules"));

    expect(response.statusCode).toBe(400);
    expect(recorded.putRules).toEqual([]);
  });

  it("rejects a body that is not an object", async () => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: "42" }));

    expect(response.statusCode).toBe(400);
    expect(recorded.putRules).toEqual([]);
  });

  it("rejects unparseable JSON rather than throwing a 500", async () => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: "{ not json" }));

    expect(response.statusCode).toBe(400);
    expect(recorded.putRules).toEqual([]);
  });

  it.each([
    ["id", { ...SAUNA, id: undefined }],
    ["durationMinutes", { ...SAUNA, durationMinutes: undefined }],
    ["maxAveragePrice", { ...SAUNA, maxAveragePrice: undefined }],
    ["minLeadTimeMinutes", { ...SAUNA, minLeadTimeMinutes: undefined }],
  ])("rejects a rule missing %s", async (_field, rule) => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: JSON.stringify(rule) }));

    expect(response.statusCode).toBe(400);
    expect(recorded.putRules).toEqual([]);
  });

  // JSON has no NaN or Infinity literal, but 1e999 overflows to Infinity on
  // parsing, so a body can still carry one.
  it.each(["durationMinutes", "maxAveragePrice", "minLeadTimeMinutes"])("rejects an infinite %s", async (field) => {
    for (const infinity of ["1e999", "-1e999"]) {
      const { route, recorded } = router();
      const body = JSON.stringify({ ...SAUNA, [field]: 0 }).replace(`"${field}":0`, `"${field}":${infinity}`);
      const response = await route(request("PUT", "/rules", { body }));

      expect(response.statusCode).toBe(400);
      expect(bodyOf(response)).toEqual({ error: expect.stringMatching(new RegExp(`^${field} `)) });
      expect(recorded.putRules).toEqual([]);
    }
  });

  // Each is a character a sentence or a URL needs, and the id reaches the alert
  // email verbatim.
  it.each([
    ["a newline", "sauna\nboom"],
    ["a carriage return", "sauna\rboom"],
    ["a tab", "sauna\tboom"],
    ["32+ characters", "a".repeat(33)],
    ["an uppercase letter", "Sauna"],
    ["a space", "sauna heater"],
    ["a dot", "sauna.example.com"],
    ["a slash", "http://evil.tld"],
    ["a colon", "ACTION REQUIRED: verify"],
    ["a leading hyphen", "-sauna"],
    ["an empty string", ""],
    ["leading space", " sauna"],
    ["non-ASCII", "sauna\u00e4"],
  ])("rejects a rule id containing %s", async (_case, id) => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: JSON.stringify({ ...SAUNA, id }) }));

    expect(response.statusCode).toBe(400);
    expect(recorded.putRules).toEqual([]);
  });

  it("accepts an id at the length limit", async () => {
    const { route, recorded } = router();
    const id = "a".repeat(32);
    const response = await route(request("PUT", "/rules", { body: JSON.stringify({ ...SAUNA, id }) }));

    expect(response.statusCode).toBe(200);
    expect(recorded.putRules[0]?.id).toBe(id);
  });

  it("decodes a base64-encoded body", async () => {
    const { route, recorded } = router();
    const response = await route({
      ...request("PUT", "/rules", { body: Buffer.from(JSON.stringify(SAUNA)).toString("base64") }),
      isBase64Encoded: true,
    });

    expect(response.statusCode).toBe(200);
    expect(recorded.putRules).toEqual([SAUNA]);
  });

  // 409 rather than 400: the request is well formed, the account is full.
  it("answers 409 when the store refuses a rule beyond the limit", async () => {
    const { route } = router({ putRule: () => Promise.reject(new RuleLimitError(RULE_LIMIT)) });
    const response = await route(request("PUT", "/rules", { body: JSON.stringify(SAUNA) }));

    expect(response.statusCode).toBe(409);
    expect(JSON.parse(response.body ?? "{}")).toMatchObject({ limit: RULE_LIMIT });
  });

  it("does not turn an unrelated store failure into a 409", async () => {
    const { route } = router({ putRule: () => Promise.reject(new Error("throughput exceeded")) });

    await expect(route(request("PUT", "/rules", { body: JSON.stringify(SAUNA) }))).rejects.toThrow(
      "throughput exceeded",
    );
  });

  it.each([
    ["durationMinutes", 0],
    ["durationMinutes", -15],
    ["durationMinutes", 1.5],
    ["durationMinutes", 24 * 60 + 1],
    ["minLeadTimeMinutes", -1],
    ["minLeadTimeMinutes", 0.5],
    ["minLeadTimeMinutes", 36 * 60 - SAUNA.durationMinutes + 1],
  ])("rejects %s of %d and names the field", async (field, value) => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: JSON.stringify({ ...SAUNA, [field]: value }) }));

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)).toEqual({ error: expect.stringMatching(new RegExp(`^${field} `)) });
    expect(recorded.putRules).toEqual([]);
  });

  it.each([
    ["durationMinutes", 1],
    ["durationMinutes", 24 * 60],
    ["minLeadTimeMinutes", 0],
    ["minLeadTimeMinutes", 36 * 60 - SAUNA.durationMinutes],
  ])("accepts %s at its bound of %d", async (field, value) => {
    const { route, recorded } = router();
    const response = await route(request("PUT", "/rules", { body: JSON.stringify({ ...SAUNA, [field]: value }) }));

    expect(response.statusCode).toBe(200);
    expect(recorded.putRules).toHaveLength(1);
  });

  it.each([
    [24 * 60, 12 * 60, 200],
    [24 * 60, 12 * 60 + 1, 400],
    [15, 36 * 60 - 15, 200],
    [15, 36 * 60 - 14, 400],
  ])("bounds a run of %d minutes with a lead of %d together, answering %d", async (duration, lead, status) => {
    const { route } = router();
    const body = JSON.stringify({ ...SAUNA, durationMinutes: duration, minLeadTimeMinutes: lead });
    const response = await route(request("PUT", "/rules", { body }));

    expect(response.statusCode).toBe(status);
  });

  it("accepts a negative price ceiling, since prices go below zero", async () => {
    const { route, recorded } = router();
    const response = await route(
      request("PUT", "/rules", { body: JSON.stringify({ ...SAUNA, maxAveragePrice: -0.5 }) }),
    );

    expect(response.statusCode).toBe(200);
    expect(recorded.putRules[0]?.maxAveragePrice).toBe(-0.5);
  });
});

describe("routing", () => {
  it("404s an unknown path without echoing it back", async () => {
    const { route } = router();
    const response = await route(request("GET", "/<script>"));

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain("script");
  });

  // The route key is method plus path, so the right path with the wrong verb is
  // a miss rather than an accidental match.
  it("404s a known path with the wrong method", async () => {
    const { route, recorded } = router();
    const response = await route(request("DELETE", "/rules"));

    expect(response.statusCode).toBe(404);
    expect(recorded.putRules).toEqual([]);
  });

  it("answers with JSON", async () => {
    const { route } = router();
    const response = await route(request("GET", "/rules"));

    expect(response.headers).toEqual({ "content-type": "application/json" });
  });
});
