import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { RuleLimitError, type RuleStore } from "../collector/rule-store.js";
import { type PriceReader } from "../collector/store.js";
import { type Rule } from "../rules/types.js";
import { helsinkiDate } from "../time.js";

/** Handles one API Gateway request. */
export type Router = (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;

export interface RouterDeps {
  rules: RuleStore;
  prices: PriceReader;
  now: () => Date;
}

function json(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return { statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

// Deliberately narrower than its sinks require. The id is rendered verbatim
// into an SNS subject and body, and that mail arrives from Amazon with valid
// DKIM at an address its reader has confirmed, so anything expressive enough
// for a sentence or a URL is a phishing primitive for whoever can write a rule.
// Writes need IAM, but a leaked access key should not also be one. Slug
// characters leave no room for one and cost nothing: the ids this serves are
// `sauna` and `dishwasher`.
const RULE_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// A rule that can never fire is silent, which reads as expensive electricity
// rather than as a mistake. The feed reaches at most a day and a half ahead, the
// next Finnish day once it is published around midday, so a run that would end
// later is never found. Nothing this serves runs for longer than a day.
const MAX_DURATION_MINUTES = 24 * 60;
const FEED_REACH_MINUTES = 36 * 60;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** True for a calendar day as YYYY-MM-DD. Date rolls 2026-02-30 over into March, which the round trip catches. */
function isDay(value: string): boolean {
  return DAY.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** True for a whole number of minutes from `min` to `max`. Rejects NaN, Infinity and non-numbers. */
function isMinutes(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

/** Validates an untrusted body into a Rule, or says what is wrong with it. */
function parseRule(body: string): Rule | string {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return "body must be JSON";
  }

  if (typeof raw !== "object" || raw === null) {
    return "body must be a JSON object";
  }

  const { id, durationMinutes, maxAveragePrice, minLeadTimeMinutes } = raw as Record<string, unknown>;

  if (typeof id !== "string" || !RULE_ID.test(id)) {
    return "id must be 1 to 32 lowercase letters, digits, - or _, starting with a letter or digit";
  }
  if (!isMinutes(durationMinutes, 1, MAX_DURATION_MINUTES)) {
    return `durationMinutes must be a whole number from 1 to ${String(MAX_DURATION_MINUTES)}`;
  }
  // JSON has no NaN, but 1e999 parses to Infinity, a ceiling every price is under.
  if (typeof maxAveragePrice !== "number" || !Number.isFinite(maxAveragePrice)) {
    return "maxAveragePrice must be a finite number";
  }
  const maxLead = FEED_REACH_MINUTES - durationMinutes;
  if (!isMinutes(minLeadTimeMinutes, 0, maxLead)) {
    return `minLeadTimeMinutes must be a whole number from 0 to ${String(maxLead)}, so the run ends within ${String(FEED_REACH_MINUTES)} minutes`;
  }

  return { id, durationMinutes, maxAveragePrice, minLeadTimeMinutes };
}

export function createRouter({ rules, prices, now }: RouterDeps): Router {
  return async function route(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
    const key = `${event.requestContext.http.method} ${event.rawPath}`;

    if (key === "GET /prices") {
      // "Today" is the Finnish day, matching the partition the collector writes.
      const requested = event.queryStringParameters?.day;
      if (requested !== undefined && requested !== "" && !isDay(requested)) {
        return json(400, { error: "day must be YYYY-MM-DD" });
      }
      const day = requested === undefined || requested === "" ? helsinkiDate(now()) : requested;
      return json(200, { day, prices: await prices.getPricesForDay(day) });
    }

    if (key === "GET /rules") {
      return json(200, { rules: await rules.getRules() });
    }

    if (key === "PUT /rules") {
      if (event.body === undefined) {
        return json(400, { error: "body required" });
      }

      const body = event.isBase64Encoded === true ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
      const rule = parseRule(body);
      if (typeof rule === "string") {
        return json(400, { error: rule });
      }

      try {
        await rules.putRule(rule);
      } catch (error) {
        // Narrow: anything else is a fault, and answering 409 to it would tell
        // the caller to change a request that was never the problem.
        if (error instanceof RuleLimitError) {
          return json(409, { error: error.message, limit: error.limit });
        }
        throw error;
      }
      return json(200, { saved: rule.id });
    }

    return json(404, { error: "not found" });
  };
}
