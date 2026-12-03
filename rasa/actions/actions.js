/* Rasa custom action server in Node.js (replaces rasa-sdk). Rasa calls POST /webhook (see ../endpoints.yml) with
{next_action, tracker, domain}; we answer {events, responses} in the same format rasa-sdk 2.8 uses.
Run: node rasa/actions/actions.js   (port 5055; the main server must run too, actions call its rule API)

The actions never answer from the model: every answer comes from the rule engine (rule base).
- The applicant's citizenship, programme and qualification stay in their slots after an answer, so a follow-up
  such as "What is the deadline?" is answered without asking again (context memory, test TC6).
- Changing the programme or qualification clears the answers that depended on it (conclusion point 1).
- The requirements form asks only the questions the stored rules need, and stops asking about alternatives once
  one of them is met (the rule API /required-slots decides this from the answers so far).
- Answers are sent as a custom JSON payload {text, card, profile} that the chat page draws as a card.
- Input is read with the same helpers and questions as the stand-in dialogue (../../language.js, ../../questions.js). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import * as L from "../../language.js";
import { HINTS, kind, allAnswerSlots } from "../../questions.js";

const ANSWERS = allAnswerSlots();     // hand-written questions + every criterion in the rule base
const API = process.env.RULE_API || "http://localhost:5000/api/rules";
const PROFILE_SLOTS = ["citizenship", "programme", "qualification"];
const REQUESTED_SLOT = "requested_slot";

async function call(p, body) {
  const r = await fetch(`${API}/${p}`, { method: "POST", headers: { "Content-Type": "application/json" },
                                         body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  return r.json();
}
const SlotSet = (name, value) => ({ event: "slot", timestamp: null, name, value: value ?? null });

/** The parts of rasa-sdk's Tracker and CollectingDispatcher the actions use. */
class Tracker {
  constructor(t) { this.slots = { ...(t.slots || {}) }; this.events = t.events || []; this.latest = t.latest_message || {}; }
  get(k) { return this.slots[k] ?? null; }
  addSlots(events) { for (const e of events) if (e.event === "slot") this.slots[e.name] = e.value; }
  /** Slots set since the user's last message (the trailing run of slot events), as rasa-sdk computes them. */
  slotsToValidate() {
    const out = {};
    for (let i = this.events.length - 1; i >= 0 && this.events[i].event === "slot"; i--)
      if (!Object.hasOwn(out, this.events[i].name)) out[this.events[i].name] = this.events[i].value;
    return out;
  }
}
class Dispatcher {
  constructor() { this.messages = []; }
  utter({ text = null, json = null, response = null } = {}) {
    this.messages.push({ text, buttons: [], elements: [], custom: json || {}, template: response, response, image: null, attachment: null });
  }
}

const answers = t => Object.fromEntries(ANSWERS.filter(k => t.get(k) != null).map(k => [k, t.get(k)]));

async function send(d, t, r) {
  const p = Object.fromEntries(PROFILE_SLOTS.map(k => [k, t.get(k)]));
  d.utter({ json: { text: r.text ?? null, card: r.card ?? null, fallback: r.fallback ?? false, profile: await call("profile", p) } });
}

const pair = (t, override = {}) => {
  const v = { programme: t.get("programme"), qualification: t.get("qualification"), ...override };
  return `${v.programme}|${v.qualification}`;
};

/** Clears the per-check answers when programme or qualification changes. The slot answers_for records which
    programme|qualification pair the stored answers belong to (inside a validator the tracker may already hold
    the new value, so it cannot be compared with the slot itself). */
function changed(t, slot, value) {
  const out = { [slot]: value };
  const owner = t.get("answers_for");
  if (value && owner && owner !== pair(t, { [slot]: value })) {
    for (const a of ANSWERS) out[a] = null;
    out.answers_for = null;
  }
  return out;
}

/** One validator for every rule question, chosen by the question's kind in questions.js. */
function validateAnswer(slot, value, d, t) {
  const k = kind(slot), text = String(value);
  const more = {};
  let v;
  if (k === "yes_no") v = L.yesNo(text);
  else if (k === "number") {                  // CGPA
    v = L.number(text);
    if (v != null && !(0 <= Number(v) && Number(v) <= 4)) v = null;
  } else if (k === "english_test") {
    v = L.englishTest(text); const n = L.number(text);
    if (v && v !== "none" && n && L.validScore(v, n)) more.english_score = n;   // "IELTS 6.5" answers both
  } else if (k === "english_score") {
    v = L.number(text);
    if (v != null && !L.validScore(t.get("english_test"), v)) v = null;
  } else v = null;
  if (v == null) d.utter({ text: HINTS[k] });
  return { [slot]: v, ...more, ...(v != null ? { answers_for: pair(t) } : {}) };
}

const profileValidators = {
  citizenship: (value) => ({ citizenship: L.citizenship(String(value), true) }),
  programme: (value, d, t) => changed(t, "programme", L.programme(String(value), true)),
  qualification: (value, d, t) => {
    const q = L.qualification(String(value), true);
    const out = changed(t, "qualification", q);
    const route = L.foundationRoute(t.get("programme"), q);   // SPM / O-Level -> Foundation for the degrees
    if (route) { Object.assign(out, changed(t, "programme", route)); out.qualification = q; }
    return out;
  },
};

/** A form validation action, as rasa-sdk's FormValidationAction.run does it: validate the slots the user just
    filled, then name the next slot to ask (requested_slot) from our own required-slots list. */
function form(base, extraRequired = null) {
  return async (d, t, domain, formName) => {
    const events = [];
    for (const [slot, value] of Object.entries(t.slotsToValidate())) {
      let result;
      if (Object.hasOwn(profileValidators, slot)) result = profileValidators[slot](value, d, t);
      else if (extraRequired && ANSWERS.includes(slot)) result = validateAnswer(slot, value, d, t);
      else result = { [slot]: value };
      for (const [k, v] of Object.entries(result)) events.push(SlotSet(k, v));
    }
    t.addSlots(events);
    const required = extraRequired ? await extraRequired(t) : [...base];
    const domainSlots = Object.keys(domain?.forms?.[formName] || {});
    if (JSON.stringify(required) !== JSON.stringify(domainSlots))
      events.push(SlotSet(REQUESTED_SLOT, required.find(s => t.get(s) == null) ?? null));
    return events;
  };
}

const ACTIONS = {
  validate_requirements_form: form(PROFILE_SLOTS, async t => {
    const base = [...PROFILE_SLOTS];
    const [p, q, c] = ["programme", "qualification", "citizenship"].map(k => t.get(k));
    if (p && q) {   // extra questions depend on the rules stored for this programme, qualification and citizenship
      const r = await call("required-slots", { programme: p, qualification: q, citizenship: c, slots: answers(t) });
      for (const s of r.slots) if (!base.includes(s)) base.push(s);
    }
    return base;
  }),
  validate_procedure_form: form(["citizenship", "programme"]),
  validate_dates_form: form(["programme"]),
  validate_documents_form: form(["citizenship", "programme", "qualification"]),

  async action_check_requirements(d, t) {
    const r = await call("eligibility", { programme: t.get("programme"), qualification: t.get("qualification"),
                                          citizenship: t.get("citizenship"), message: t.latest.text || "", slots: answers(t) });
    await send(d, t, r);
    return [...ANSWERS, "answers_for"].map(k => SlotSet(k, null));   // keep the profile; ask the per-check details again next time
  },
  async action_application_steps(d, t) {
    await send(d, t, await call("steps", { programme: t.get("programme"), citizenship: t.get("citizenship") }));
    return [];
  },
  async action_important_dates(d, t) {
    await send(d, t, await call("dates", { programme: t.get("programme") }));
    return [];
  },
  async action_document_checklist(d, t) {
    await send(d, t, await call("checklist", { programme: t.get("programme"), qualification: t.get("qualification"),
                                               citizenship: t.get("citizenship") }));
    return [];
  },
  /** Out-of-scope questions: refer to the admissions office and log the question for staff. */
  async action_log_fallback(d, t) {
    const r = await call("unanswered", { message: t.latest.text || "", reason: "out of scope", programme: t.get("programme") });
    await send(d, t, { ...r, fallback: true });
    return [];
  },
  /** Below the confidence threshold: ask to rephrase once; if the next message is unclear too, fall back. */
  async action_rephrase_or_fallback(d, t) {
    const users = t.events.filter(e => e.event === "user");
    const prev = users.length >= 2 ? users[users.length - 2].parse_data?.intent?.name ?? null : null;
    if (prev !== "nlu_fallback") { d.utter({ response: "utter_please_rephrase" }); return []; }
    const r = await call("unanswered", { message: t.latest.text || "", reason: "unclear", programme: t.get("programme") });
    await send(d, t, { ...r, fallback: true });
    return [];
  },
  async action_reset_profile(d) {
    d.utter({ json: { text: "Okay, I have forgotten your details. What would you like to know?", profile: {} } });
    return [...PROFILE_SLOTS, "answers_for", ...ANSWERS].map(k => SlotSet(k, null));
  },
};

export const app = express();
app.use(express.json({ limit: "5mb" }));
app.get("/health", (req, res) => res.json({ status: "ok" }));
app.get("/actions", (req, res) => res.json(Object.keys(ACTIONS).map(name => ({ name }))));
app.post("/webhook", async (req, res) => {
  const name = req.body?.next_action;
  const action = ACTIONS[name];
  if (!Object.hasOwn(ACTIONS, name ?? "")) return res.status(404).json({ error: `No registered action found for name '${name}'.`, action_name: name });
  try {
    const d = new Dispatcher(), t = new Tracker(req.body.tracker || {});
    const events = await action(d, t, req.body.domain, name.replace(/^validate_/, ""));
    res.json({ events, responses: d.messages });
  } catch (e) {
    console.error(name, e);
    res.status(500).json({ error: String(e.message || e), action_name: name });
  }
});

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const port = Number(process.env.ACTIONS_PORT || "5055");
  app.listen(port, () => console.log(`Rasa action server on http://localhost:${port}/webhook (rule API: ${API})`));
}
