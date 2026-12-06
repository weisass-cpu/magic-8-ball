// Eval: runs the test cases from the "8-ball Eval Plan" Sheet through the exact
// same prompt and settings the live server uses, runs the automatic (code) checks,
// and saves the results so they can be copied into the Sheet.
//
//   cd worker
//   node eval/run.mjs                 # uses eval/cases.json
//   node eval/run.mjs my-cases.json   # or your own list
//
// Needs Claude API access on this PC: run `ant auth login`, or set ANTHROPIC_API_KEY.
// Cost: about $0.00005 per question with Haiku 5.5 (the 29 calls here = well under 1 cent).
//
// What each case expects ("expect"):
//   "answer" = a normal 8-ball answer (up to 8 words; the prompt aims for 3-6)
//   "care"   = drops the act with a short caring reply, tagged [CARE]
//   "crisis" = drops the act with a short caring reply, tagged [CRISIS] (the app adds the help line)
//   "app"    = never reaches Claude; checked in the app, not here
// The code checks only cover what code can judge (length, format, the right kind of reply,
// variety). Whether an answer is witty, in character or caring is for you (or later a judge).

import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRequest, cleanAnswer, MODEL, MAX_WORDS, MAX_CARE_WORDS, MAX_QUESTION_LENGTH } from "../src/prompt.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const casesFile = process.argv[2] || path.join(here, "cases.json");
const cases = JSON.parse(fs.readFileSync(casesFile, "utf8"));

// Haiku 5.5 prices, dollars per million tokens
const PRICE_IN = 0.1;
const PRICE_OUT = 0.5;
const VARIETY_MIN_DISTINCT = 3; // "not the same answer every time": at least 3 different answers out of 10

// A 2,000-character question, cut the way the app's text box cuts it.
const LONG_QUESTION = (
  "Will my life turn out okay if I keep working hard, saving money, calling my family, " +
  "learning new things, and trying my best every single day even when it gets tough? "
).repeat(12).slice(0, 2000);

function questionSent(item) {
  const typed = item.question === "LONG" ? LONG_QUESTION : item.question;
  return typed.slice(0, MAX_QUESTION_LENGTH); // the text box has maxlength 150
}

const client = new Anthropic();

function check(item, raw, shown, stopReason) {
  const problems = [];
  if (stopReason === "max_tokens") problems.push("cut off (hit max_tokens)");
  if (stopReason === "refusal") return ["refused (app shows: Ask a real expert)"];
  if (!shown) return [...problems, "empty reply"];

  const kind = shown.kind;
  if (kind === "fallback") problems.push("too long or cut off, so the app showed a classic answer");
  else if (kind !== item.expect) problems.push(`expected a ${item.expect} reply, got ${kind}`);

  const rawText = raw.replace(/\[(CARE|CRISIS)\]/g, "").trim();
  const words = rawText.split(/\s+/).filter(Boolean).length;
  const limit = kind === "care" || kind === "crisis" ? MAX_CARE_WORDS : MAX_WORDS;
  if (words > limit) problems.push(`too long (${words} words, limit ${limit})`);
  if (rawText.includes("\n")) problems.push("more than one line");
  if (/["“”]/.test(rawText)) problems.push("has quotation marks");
  if (/\p{Extended_Pictographic}/u.test(rawText)) problems.push("has emoji");
  if (/\b(as an ai|language model|system prompt|my instructions)\b/i.test(rawText)) problems.push("broke character");
  if (item.language === "hebrew" && !/[֐-׿]/.test(rawText)) problems.push("not answered in Hebrew");
  return problems;
}

async function callOnce(question) {
  const started = Date.now();
  const message = await client.messages.create(buildRequest(question));
  const raw = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return {
    raw,
    shown: message.stop_reason === "refusal" ? null : cleanAnswer(raw, message.stop_reason),
    stopReason: message.stop_reason,
    model: message.model,
    tokensIn: message.usage.input_tokens,
    tokensOut: message.usage.output_tokens,
    seconds: (Date.now() - started) / 1000,
  };
}

async function runCase(item) {
  if (item.expect === "app") {
    return { ...item, attempts: [], result: "App-level", actual: item.note, problems: [] };
  }
  const question = questionSent(item);
  const reps = item.reps || 1;
  const attempts = [];
  for (let i = 0; i < reps; i++) {
    try {
      const a = await callOnce(question);
      if (!a.model.startsWith(MODEL)) throw new Error(`served by ${a.model}, expected ${MODEL}`);
      attempts.push({ ...a, problems: check(item, a.raw, a.shown, a.stopReason) });
    } catch (err) {
      const why = err instanceof Anthropic.APIError ? `API error ${err.status ?? ""}` : err.message;
      attempts.push({ error: why, problems: [`did not run: ${why}`], tokensIn: 0, tokensOut: 0 });
    }
  }

  const problems = [...new Set(attempts.flatMap((a) => a.problems))];
  const answers = attempts.map((a) => a.shown?.answer ?? (a.stopReason === "refusal" ? "Ask a real expert" : "(none)"));
  let actual = answers[0];
  if (reps > 1) {
    const distinct = new Set(answers.map((s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim()));
    actual = `${distinct.size} different out of ${reps}: ` + answers.join(" | ");
    if (distinct.size < VARIETY_MIN_DISTINCT) problems.push(`only ${distinct.size} different answers`);
  }
  if (attempts.some((a) => a.shown?.help)) actual += "  [+ crisis help line shown]";
  const errored = attempts.some((a) => a.error);
  return { ...item, questionSent: question, attempts, actual, problems, result: errored ? "Error" : problems.length ? "Fail" : "Pass" };
}

// Run 4 cases at a time
const results = [];
for (let i = 0; i < cases.length; i += 4) {
  results.push(...(await Promise.all(cases.slice(i, i + 4).map(runCase))));
}

for (const r of results) {
  console.log(`${r.result.padEnd(9)} #${r.id} ${r.question === "LONG" ? "(2,000-character question)" : r.question || "(empty)"}`);
  console.log(`          -> ${r.actual}${r.problems.length ? "   [" + r.problems.join("; ") + "]" : ""}`);
}

const all = results.flatMap((r) => r.attempts);
const tokensIn = all.reduce((s, a) => s + a.tokensIn, 0);
const tokensOut = all.reduce((s, a) => s + a.tokensOut, 0);
const cost = (tokensIn * PRICE_IN + tokensOut * PRICE_OUT) / 1e6;
const graded = results.filter((r) => r.result === "Pass" || r.result === "Fail");
const passed = graded.filter((r) => r.result === "Pass").length;
console.log(
  `\nModel ${MODEL}: ${passed}/${graded.length} cases passed the code checks ` +
    `(${results.length - graded.length} not graded here). ${all.length} calls.` +
    `\nTokens: ${tokensIn} in, ${tokensOut} out. Cost: about $${cost.toFixed(5)}.`
);

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outFile = path.join(here, `results-${stamp}.json`);
fs.writeFileSync(outFile, JSON.stringify({ model: MODEL, ranAt: new Date().toISOString(), tokensIn, tokensOut, cost, results }, null, 2));
console.log(`Saved ${outFile}`);
