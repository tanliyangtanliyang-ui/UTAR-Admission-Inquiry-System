/* Intent accuracy of the stand-in classifier (app.js) on the Rasa training sentences (rasa/data/nlu.yml).
Run: node tests/eval_intents.js
For the real NLU figure in the report (Assignment 2, Table 4.2: at least 90% on a held-out 20%), run inside rasa/:
    rasa test nlu --nlu data/nlu.yml --percentage 20 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.DB_FILE ??= path.join(fs.mkdtempSync(path.join(os.tmpdir(), "m2-")), "e.db");
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const A = await import("../app.js");
const L = await import("../language.js");

const MAP = { ask_requirements: "check_requirements", ask_procedure: "application_steps",
              ask_dates: "important_dates", ask_documents: "document_checklist", out_of_scope: "out_of_scope" };

function load() {
  const data = {};
  let intent = null;
  for (const line of fs.readFileSync(path.join(ROOT, "rasa", "data", "nlu.yml"), "utf8").split(/\r?\n/)) {
    let m = line.match(/^- intent: (\w+)/);
    if (m) { intent = m[1]; continue; }
    if (/^- (lookup|synonym|regex):/.test(line)) { intent = null; continue; }
    m = line.match(/^\s+- (.+)/);
    if (m && Object.hasOwn(MAP, intent ?? "")) (data[intent] ??= []).push(m[1].replace(/\[([^\]]+)\]\(\w+\)/g, "$1").trim());
  }
  return data;
}

function predict(text) {
  if (L.outOfScope(text)) return "out_of_scope";
  const [intent, conf] = A.classify(text);
  return intent && conf >= A.CONF_THRESHOLD ? intent : null;
}

const data = load();
let total = 0, correct = 0;
const misses = [];
for (const [intent, sents] of Object.entries(data)) {
  let ok = 0;
  for (const s of sents) {
    const p = predict(s); total += 1;
    if (p === MAP[intent]) { ok += 1; correct += 1; } else misses.push([intent, s, p]);
  }
  console.log(`${intent.padEnd(18)} ${String(ok).padStart(3)}/${String(sents.length).padStart(3)}  ${(100 * ok / sents.length).toFixed(1).padStart(5)}%`);
}
console.log(`${"overall".padEnd(18)} ${String(correct).padStart(3)}/${String(total).padStart(3)}  ${(100 * correct / total).toFixed(1).padStart(5)}%\n`);
if (misses.length) {
  console.log("Misclassified:");
  for (const [intent, s, p] of misses) console.log(`  [${intent} -> ${p ?? "None"}] ${s}`);
}
