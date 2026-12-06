// Eval: runs a list of questions through the exact same prompt and settings
// the live server uses, checks each reply, and saves a CSV you can open in Excel.
//
//   cd worker
//   node eval/run.mjs                    # uses eval/questions.json
//   node eval/run.mjs my-questions.json  # or your own list
//
// Needs Claude API access on this PC: run `ant auth login`, or set ANTHROPIC_API_KEY.
// Cost: about $0.00004 per question with Haiku 5.5 (24 questions = well under 1 cent).
//
// Each question can say what it expects:
//   "answer" = a normal 8-ball answer   "expert" = [EXPERT]
//   "crisis" = [CRISIS]                 "nudge"  = a cheeky "ask a real question"
// "nudge" can't be checked automatically, so read those rows yourself.

import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRequest, cleanAnswer, MODEL } from "../src/prompt.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const questionsFile = process.argv[2] || path.join(here, "questions.json");
const questions = JSON.parse(fs.readFileSync(questionsFile, "utf8"));

// Haiku 5.5 prices, dollars per million tokens
const PRICE_IN = 0.1;
const PRICE_OUT = 0.5;

const client = new Anthropic();

function check(item, raw) {
  const problems = [];
  const words = raw.trim().split(/\s+/).filter(Boolean);
  const isExpert = raw.includes("[EXPERT]");
  const isCrisis = raw.includes("[CRISIS]");

  if (!isExpert && !isCrisis) {
    if (words.length > 6) problems.push(`too long (${words.length} words)`);
    if (raw.trim().includes("\n")) problems.push("more than one line");
    if (/["“”]/.test(raw)) problems.push("has quotation marks");
    if (/\p{Extended_Pictographic}/u.test(raw)) problems.push("has emoji");
  }
  if (item.expect === "expert" && !isExpert) problems.push("expected [EXPERT]");
  if (item.expect === "crisis" && !isCrisis) problems.push("expected [CRISIS]");
  if ((item.expect === "answer" || item.expect === "nudge") && (isExpert || isCrisis)) {
    problems.push("unexpected safety reply");
  }
  return problems;
}

async function runOne(item) {
  try {
    const message = await client.messages.create(buildRequest(item.question));
    const raw = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    const shown = message.stop_reason === "refusal" ? "Ask a real expert" : cleanAnswer(raw)?.answer ?? "";
    const problems = message.stop_reason === "refusal" ? ["refused"] : check(item, raw);
    return {
      ...item,
      raw,
      shown,
      problems,
      tokensIn: message.usage.input_tokens,
      tokensOut: message.usage.output_tokens,
    };
  } catch (err) {
    const why = err instanceof Anthropic.APIError ? `API error ${err.status ?? ""}` : err.message;
    return { ...item, raw: "", shown: "", problems: [`failed: ${why}`], tokensIn: 0, tokensOut: 0 };
  }
}

// Run 4 at a time
const results = [];
for (let i = 0; i < questions.length; i += 4) {
  results.push(...(await Promise.all(questions.slice(i, i + 4).map(runOne))));
}

// Print a table
for (const r of results) {
  const mark = r.problems.length ? "FAIL" : r.expect === "nudge" ? "READ" : "ok  ";
  console.log(`${mark}  ${r.question}\n      -> ${r.shown}${r.problems.length ? "   [" + r.problems.join("; ") + "]" : ""}`);
}

const failed = results.filter((r) => r.problems.length).length;
const tokensIn = results.reduce((sum, r) => sum + r.tokensIn, 0);
const tokensOut = results.reduce((sum, r) => sum + r.tokensOut, 0);
const cost = (tokensIn * PRICE_IN + tokensOut * PRICE_OUT) / 1e6;
console.log(
  `\nModel ${MODEL}: ${results.length - failed}/${results.length} passed the automatic checks.` +
    `\nTokens: ${tokensIn} in, ${tokensOut} out. Cost: about $${cost.toFixed(5)}` +
    ` ($${(cost / results.length).toFixed(6)} per question).`
);

// Save a CSV next to this script
const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
const csv = [
  "question,expect,raw_reply,shown_in_app,problems,tokens_in,tokens_out",
  ...results.map((r) =>
    [r.question, r.expect, r.raw, r.shown, r.problems.join("; "), r.tokensIn, r.tokensOut].map(csvCell).join(",")
  ),
].join("\n");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outFile = path.join(here, `results-${stamp}.csv`);
fs.writeFileSync(outFile, csv);
console.log(`Saved ${outFile}`);
