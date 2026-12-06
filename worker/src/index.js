// The Magic 8 Ball server (a Cloudflare Worker).
// It keeps the Claude API key secret and enforces every usage limit.
//
// POST /status  { code, deviceId }           -> { remaining }
// POST /ask     { code, deviceId, question } -> { answer, help, remaining }

import Anthropic from "@anthropic-ai/sdk";
import { DurableObject } from "cloudflare:workers";
import { buildRequest, cleanAnswer, MAX_QUESTION_LENGTH } from "./prompt.js";

const MAX_BAD_CODES_PER_IP = 20; // wrong access-code guesses allowed per IP per day

// ---------- Usage counter ----------
// A Durable Object is one tiny database that handles one request at a time,
// so two phones can never sneak past a limit at the same moment.
export class Limiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS counts (day TEXT, k TEXT, n INTEGER, PRIMARY KEY (day, k))"
    );
  }

  count(day, k) {
    const row = this.sql.exec("SELECT n FROM counts WHERE day = ? AND k = ?", day, k).toArray()[0];
    return row ? row.n : 0;
  }

  peek(day, keys) {
    return keys.map((k) => this.count(day, k));
  }

  // Check every limit, and only if all pass, count this question against each one.
  reserve(day, checks) {
    this.sql.exec("DELETE FROM counts WHERE day <> ?", day); // forget previous days
    const counts = checks.map((c) => this.count(day, c.k));
    const blocked = checks.find((c, i) => counts[i] >= c.limit);
    if (blocked) return { ok: false, which: blocked.k.split(":")[0], counts };
    for (const c of checks) {
      this.sql.exec(
        "INSERT INTO counts (day, k, n) VALUES (?, ?, 1) ON CONFLICT (day, k) DO UPDATE SET n = n + 1",
        day,
        c.k
      );
    }
    return { ok: true, counts: counts.map((n) => n + 1) };
  }

  // Give a question back when Claude failed, so errors don't use up someone's limit.
  refund(day, keys) {
    for (const k of keys) {
      this.sql.exec("UPDATE counts SET n = n - 1 WHERE day = ? AND k = ? AND n > 0", day, k);
    }
  }
}

// ---------- Helpers ----------
function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  if (!allowed.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

// Compare two strings without leaking how many characters matched
async function sameText(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

function remainingFrom(checks, counts) {
  return Math.max(0, Math.min(...checks.map((c, i) => c.limit - counts[i])));
}

function logError(err) {
  // Never log the question itself, only what kind of failure it was.
  if (err instanceof Anthropic.AuthenticationError) console.error("claude: bad API key");
  else if (err instanceof Anthropic.PermissionDeniedError) console.error("claude: permission denied");
  else if (err instanceof Anthropic.RateLimitError) console.error("claude: rate limited or out of credit");
  else if (err instanceof Anthropic.APIConnectionError) console.error("claude: connection failed or timed out");
  else if (err instanceof Anthropic.APIError) console.error(`claude: API error ${err.status}`);
  else console.error("unexpected error:", err && err.message);
}

// ---------- Requests ----------
export default {
  async fetch(request, env) {
    const cors = corsHeaders(request.headers.get("Origin") || "", env);
    if (!cors) return json({ error: "forbidden_origin" }, 403, {});
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const path = new URL(request.url).pathname;
    if (request.method !== "POST" || (path !== "/ask" && path !== "/status")) {
      return json({ error: "not_found" }, 404, cors);
    }
    if (Number(request.headers.get("Content-Length") || 0) > 2000) {
      return json({ error: "too_large" }, 413, cors);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "bad_request" }, 400, cors);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const day = new Date().toISOString().slice(0, 10); // limits reset at midnight UTC
    const limiter = env.LIMITER.get(env.LIMITER.idFromName("global"));

    // 1. Access code (with a cap on wrong guesses)
    const badKey = `badcode:${ip}`;
    const [badCount] = await limiter.peek(day, [badKey]);
    if (badCount >= MAX_BAD_CODES_PER_IP) return json({ error: "too_many_tries" }, 429, cors);
    const code = typeof body.code === "string" ? body.code : "";
    if (!env.ACCESS_CODE || !(await sameText(code, env.ACCESS_CODE))) {
      await limiter.reserve(day, [{ k: badKey, limit: MAX_BAD_CODES_PER_IP }]);
      return json({ error: "bad_code" }, 401, cors);
    }

    // 2. Who is asking
    const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
    if (!/^[A-Za-z0-9-]{8,64}$/.test(deviceId)) return json({ error: "bad_request" }, 400, cors);

    const checks = [
      { k: `device:${deviceId}`, limit: Number(env.DAILY_PER_DEVICE) },
      { k: `ip:${ip}`, limit: Number(env.DAILY_PER_IP) },
      { k: "total", limit: Number(env.DAILY_TOTAL) },
    ];

    if (path === "/status") {
      const counts = await limiter.peek(day, checks.map((c) => c.k));
      return json({ remaining: remainingFrom(checks, counts) }, 200, cors);
    }

    // 3. The question
    const question =
      typeof body.question === "string" ? body.question.replace(/\s+/g, " ").trim() : "";
    if (question.length < 3 || question.length > MAX_QUESTION_LENGTH) {
      return json({ error: "bad_question" }, 400, cors);
    }

    // 4. Limits: count the question before spending anything
    const reservation = await limiter.reserve(day, checks);
    if (!reservation.ok) {
      return json({ error: "limit", which: reservation.which, remaining: 0 }, 429, cors);
    }
    const remaining = remainingFrom(checks, reservation.counts);

    // 5. Ask Claude
    try {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 8000 });
      const message = await client.messages.create(buildRequest(question));

      console.log(
        JSON.stringify({
          tokens_in: message.usage.input_tokens,
          tokens_out: message.usage.output_tokens,
          stop: message.stop_reason,
        })
      );

      if (message.stop_reason === "refusal") {
        return json({ answer: "Ask a real expert", help: false, remaining }, 200, cors);
      }

      const raw = message.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("");
      const result = cleanAnswer(raw, message.stop_reason);
      if (!result) throw new Error("empty reply");

      return json({ ...result, remaining }, 200, cors);
    } catch (err) {
      logError(err);
      await limiter.refund(day, checks.map((c) => c.k));
      return json({ error: "ai_unavailable" }, 502, cors);
    }
  },
};
