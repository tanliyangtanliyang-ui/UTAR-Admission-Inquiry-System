/* Chat box (block 1). Talks to Rasa (REST channel) when it is running; otherwise to the Node.js rule engine's
   stand-in dialogue, so the page also works for Prototypes 1-4 before Rasa is connected.
   Replies may carry a "card" (eligibility, steps, dates, checklist) which is drawn as a structured answer. */
// The individual module runs on the Node.js server only. Set to true when this module is merged into the main Rasa chatbot.
const USE_RASA = false;
const RASA = "http://localhost:5005/webhooks/rest/webhook";
// Opened by double-clicking index.html (file://)? Then talk to the Node.js server on localhost explicitly.
const SERVER = location.protocol === "file:" ? "http://localhost:5000" : "";
const API_CHAT = SERVER + "/api/chat";
const START = ["Can I qualify for entry?", "How do I apply?", "What is the closing date?", "Which documents do I need?"];
const newSender = () => "web-" + Math.random().toString(36).slice(2);
let sender = newSender();   // a new id = a new conversation on the server (and in Rasa)
const $ = id => document.getElementById(id);
const log = $("log"), chips = $("chips"), mode = $("mode"), profileBar = $("profile");
const welcome = $("welcome");   // kept (with its button handlers) so "Start over" can put it back
let useRasa = USE_RASA ? null : false;   // with Rasa on: decided at page load or on the first message
let profile = {};

function localToday() {
  const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function el(tag, cls, text) {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e;
}
function linkify(parent, text) {   // make source URLs clickable, without innerHTML
  String(text).split(/(https?:\/\/[^\s)]+)/).forEach(part => {
    if (/^https?:\/\//.test(part)) { const a = el("a", null, part); a.href = part; a.target = "_blank"; a.rel = "noopener"; parent.appendChild(a); }
    else parent.appendChild(document.createTextNode(part));
  });
  return parent;
}
function scroll() { log.scrollTop = log.scrollHeight; }
function bubble(text, who, extra) {
  const d = linkify(el("div", "msg " + who + (extra ? " " + extra : "")), text); log.appendChild(d); scroll(); return d;
}

/* ---------- source footer shared by all cards ---------- */
function sourceFooter(items) {
  const ft = el("div", "ft"); const seen = new Map();
  items.forEach(i => { if (i.source && !seen.has(i.source)) seen.set(i.source, i); else if (i.source && i.verify) seen.get(i.source).verify = true; });
  ft.appendChild(document.createTextNode("Source: "));
  [...seen.values()].forEach((i, k) => {
    if (k) ft.appendChild(document.createTextNode(" · "));
    const a = el("a", null, new URL(i.source).hostname + new URL(i.source).pathname.replace(/\/$/, ""));
    a.href = i.source; a.target = "_blank"; a.rel = "noopener"; ft.appendChild(a);
    if (i.last_checked) ft.appendChild(document.createTextNode(` (checked ${i.last_checked})`));
    if (i.verify) { ft.appendChild(document.createTextNode(" ")); ft.appendChild(el("span", "badge text-bg-warning", "verify")); }
  });
  return ft;
}
function cardShell(title, right) {
  const c = el("div", "card-reply"), hd = el("div", "hd"), bd = el("div", "bd");
  hd.appendChild(el("strong", null, title)); if (right) hd.appendChild(right);
  c.append(hd, bd); return { c, bd };
}

/* ---------- eligibility (innovation 1) ---------- */
function eligibilityCard(card) {
  const cls = card.status === "Meets" ? "ok" : card.status === "Does not meet" ? "no" : "maybe";
  const { c, bd } = cardShell("Entry requirements", el("span", "status " + cls, card.status));
  // the Foundation stream the applicant qualifies through, shown prominently under the header
  const route = card.items.map(i => i.ok === true && i.note).find(n => n && n.startsWith("Route:"));
  if (route) c.insertBefore(el("div", "route-banner", "Your route: " + route.replace(/^Route:\s*/, "")), bd);
  card.items.forEach(i => {
    const s = i.ok === true ? "ok" : i.ok === false ? "no" : "maybe";
    const row = el("div", "crit"), body = el("div");
    row.appendChild(el("span", "ic " + s, s === "ok" ? "✓" : s === "no" ? "✗" : "?"));
    body.appendChild(el("div", null, i.label));
    if (i.value && !["yes", "no"].includes(i.value)) body.appendChild(el("div", "val", "You gave: " + i.value));
    if (s === "maybe") body.appendChild(el("div", "val", "Not published: please confirm with the admissions office."));
    if (i.note && !(route && i.note === route)) body.appendChild(el("div", "note-line", (s === "ok" ? "Note: " : (i.conditional ? "Condition: " : "")) + i.note));
    if (s === "no" && i.conditional) row.querySelector(".ic").className = "ic maybe";
    row.appendChild(body); bd.appendChild(row);
  });
  if (card.show_source) c.appendChild(sourceFooter(card.items));
  return c;
}

/* ---------- application steps, one at a time (innovation 2) ---------- */
function stepsCard(card) {
  const st = card.steps, channel = st[0].channel, pathway = st[0].pathway;
  const badge = el("span", "badge " + (channel === "online" ? "text-bg-primary" : "text-bg-secondary"),
                   `${channel} · ${pathway} applicant`);
  const { c, bd } = cardShell("How to apply", badge);
  const rows = st.map((s, k) => {
    const r = el("div", "step" + (k ? " hidden" : "")); r.append(el("span", "num", s.no), el("div", null, s.text));
    bd.appendChild(r); return r;
  });
  const bar = el("div", "d-flex gap-2 align-items-center mt-2"), counter = el("span", "small text-muted me-auto");
  const next = el("button", "btn btn-sm btn-primary", "Next step"), all = el("button", "btn btn-sm btn-outline-secondary", "Show all");
  next.type = all.type = "button";
  let shown = 1;
  const update = () => { counter.textContent = `Step ${shown} of ${rows.length}`; next.disabled = all.disabled = shown >= rows.length; if (shown >= rows.length) next.textContent = "Done"; };
  next.onclick = () => { rows[shown].classList.remove("hidden"); shown++; update(); scroll(); };
  all.onclick = () => { rows.forEach(r => r.classList.remove("hidden")); shown = rows.length; update(); scroll(); };
  bar.append(counter, all, next); bd.appendChild(bar); update();
  if (card.show_source) c.appendChild(sourceFooter(st));
  return c;
}

/* ---------- important dates with countdown (innovation 3) ---------- */
function daysLeft(iso) {
  if (!iso) return null;
  const ms = new Date(iso + "T00:00:00") - new Date(localToday() + "T00:00:00");
  return Math.round(ms / 86400000);
}
function datesCard(card) {
  const { c, bd } = cardShell("Important dates");
  card.dates.forEach(d => {
    const row = el("div", "date-row"), n = daysLeft(d.close_date), box = el("div", "count");
    const starts = d.kind === "commencement";
    if (n === null) { box.classList.add("none"); box.append(el("b", null, "–"), el("span", "small", "no date")); }
    else if (n < 0) { box.classList.add("closed"); box.append(el("b", null, starts ? "Started" : "Closed"), el("span", "small", d.close_date)); }
    else { if (n <= 30) box.classList.add("soon");
      box.append(el("b", null, n), el("span", "small", starts ? (n === 1 ? "day to start" : "days to start") : (n === 1 ? "day left" : "days left"))); }
    const body = el("div"); body.appendChild(el("div", "fw-semibold", d.label));
    if (d.close_date) body.appendChild(el("div", "val small text-muted", (starts ? "Starts " : "Closes ") + d.close_date));
    if (d.open_date) body.appendChild(el("div", "val small text-muted", "Opens " + d.open_date));
    if (d.note) body.appendChild(el("div", "small", d.note));
    row.append(box, body); bd.appendChild(row);
  });
  if (card.show_source) c.appendChild(sourceFooter(card.dates));
  return c;
}

/* ---------- personalised document checklist (innovation 4) ---------- */
function checklistCard(card) {
  const key = "m2-checklist:" + [profile.programme, profile.qualification, profile.citizenship].join("|");
  const done = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  const { c, bd } = cardShell("Your document checklist");
  const prog = el("div", "progress-mini"), fill = el("div"), count = el("div", "small text-muted");
  prog.appendChild(fill); bd.append(count, prog);
  const refresh = () => { const k = card.items.filter(i => done.has(i.name)).length;
    count.textContent = `${k} of ${card.items.length} ready`; fill.style.width = (100 * k / card.items.length) + "%"; };
  card.items.forEach((i, k) => {
    const row = el("label", "check-item" + (done.has(i.name) ? " done" : "")), box = el("input", "form-check-input");
    box.type = "checkbox"; box.checked = done.has(i.name); box.id = `chk-${Date.now()}-${k}`;
    box.onchange = () => { box.checked ? done.add(i.name) : done.delete(i.name); row.classList.toggle("done", box.checked);
      localStorage.setItem(key, JSON.stringify([...done])); refresh(); };
    const span = el("span", null, i.name);
    row.append(box, span); if (i.verify) row.appendChild(el("span", "badge text-bg-warning ms-1", "verify"));
    bd.appendChild(row);
  });
  const bar = el("div", "d-flex gap-2 mt-2 justify-content-end");
  const print = el("button", "btn btn-sm btn-outline-primary", "Print"), save = el("button", "btn btn-sm btn-outline-secondary", "Save as text");
  print.type = save.type = "button";
  print.onclick = () => { document.querySelectorAll(".print-target").forEach(x => x.classList.remove("print-target"));
    c.classList.add("print-target"); window.print(); };
  save.onclick = () => {
    const lines = ["Document checklist", ...Object.values(profile), "",
      ...card.items.map(i => `[${done.has(i.name) ? "x" : " "}] ${i.name}${i.verify ? " (verify)" : ""}`), "",
      "Sources:", ...[...new Set(card.items.map(i => i.source))], "", "Generated " + localToday()];
    const a = el("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" }));
    a.download = "document-checklist.txt"; a.click(); URL.revokeObjectURL(a.href);
  };
  bar.append(save, print); bd.appendChild(bar); refresh();
  if (card.show_source) c.appendChild(sourceFooter(card.items));
  return c;
}

const CARDS = { eligibility: eligibilityCard, steps: stepsCard, dates: datesCard, checklist: checklistCard };
function render(m) {
  if (m.card && CARDS[m.card.type]) { log.appendChild(CARDS[m.card.type](m.card)); scroll(); }
  else if (m.text) bubble(m.text, "bot", m.fallback ? "fallback" : "");
}

/* ---------- remembered details (context memory, innovation 1), shown in the sidebar ---------- */
const PROFILE_NAMES = { citizenship: "Citizenship", programme: "Programme", qualification: "Qualification" };
function showProfile(p) {
  if (!p) return; profile = p; profileBar.replaceChildren();
  const keys = Object.keys(p);
  if (!keys.length) {
    profileBar.appendChild(el("p", "text-muted small mb-0", "Nothing yet. Tell me your citizenship, programme and qualification, and I will keep them for your next questions."));
    return;
  }
  keys.forEach(k => { const r = el("div", "row-p"); r.append(el("span", "k", PROFILE_NAMES[k] || k), el("span", null, p[k])); profileBar.appendChild(r); });
}

/* ---------- welcome screen, sidebar topics and next intake ---------- */
/* line icons (static strings written here, never user text) */
const SVG = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICONS = {
  qualify: SVG('<path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6l-8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  apply: SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  dates: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17.5h2"/>'),
  docs: SVG('<path d="M3.5 7.5a2 2 0 0 1 2-2H10l2 2.5h6.5a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11Z"/><path d="m9 14 2 2 4-4"/>'),
  arrow: SVG('<path d="M7 17 17 7M8 7h9v9"/>'),
  chev: SVG('<path d="m9 6 6 6-6 6"/>'),
};
function icon(name, cls) { const s = el("span", cls); s.innerHTML = ICONS[name]; return s; }
const TOPICS = [
  { ico: "qualify", t: "Can I qualify?", s: "Check entry requirements for your results", q: "Can I qualify for entry?" },
  { ico: "apply", t: "How do I apply?", s: "Step-by-step online application", q: "How do I apply?" },
  { ico: "dates", t: "Important dates", s: "Intakes and how early to apply", q: "What is the closing date?" },
  { ico: "docs", t: "Document checklist", s: "What to upload and bring", q: "Which documents do I need?" },
];
function renderWelcome() {
  const box = $("welcome-cards"), side = $("topics");
  TOPICS.forEach(x => {
    const col = el("div", "col-sm-6"), b = el("button", "qcard"); b.type = "button";
    b.append(icon(x.ico, "ico"), el("span", "t", x.t), el("span", "s", x.s), icon("arrow", "arrow"));
    b.onclick = () => send(x.q, x.t); col.appendChild(b); box.appendChild(col);
    const t = el("button", "topic"); t.type = "button";
    const txt = el("div"); txt.append(el("div", "fw-semibold", x.t), el("div", "small text-muted", x.s));
    t.append(icon(x.ico, "ico"), txt, icon("chev", "chev")); t.onclick = () => send(x.q, x.t); side.appendChild(t);
  });
}
async function loadNextIntake() {
  try {
    const r = await fetch(SERVER + "/api/rules/dates", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ programme: "UTAR_CS", today: localToday() }) });
    const j = await r.json();
    const next = (j.dates || []).filter(d => d.kind === "commencement" && daysLeft(d.close_date) >= 0)
      .sort((a, b) => a.close_date.localeCompare(b.close_date))[0];
    if (!next) return;
    $("next-days").textContent = daysLeft(next.close_date);
    $("statIntake").textContent = daysLeft(next.close_date);
    $("next-label").textContent = next.label;
    $("next-date").textContent = "Starts " + new Date(next.close_date + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  } catch (e) { /* keep the static text */ }
}
function showChips(list) {
  chips.replaceChildren();
  list.forEach(({ title, payload }) => {
    const b = el("button", "btn btn-sm btn-outline-primary rounded-pill", title); b.type = "button";
    b.onclick = () => send(payload || title, title); chips.appendChild(b);
  });
}
function setMode(m) {
  const look = {
    "Rasa": ["Rasa", "text-bg-success", "Answers use Rasa NLU and forms"],
    "Node stand-in": ["Online", "text-bg-success", "Connected to the admission server"],
    "Offline": ["Offline", "text-bg-danger", "The admission server is not running (start it with: npm start)"],
  }[m];
  mode.textContent = look[0]; mode.className = "status-pill " + (look[1] === "text-bg-danger" ? "off" : "on"); mode.title = look[2];
}

async function viaRasa(text) {
  const r = await fetch(RASA, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sender, message: text }) });
  if (!r.ok) throw new Error("rasa " + r.status);
  return (await r.json()).map(m => {
    const c = m.custom || {};
    return { text: c.text || m.text, buttons: m.buttons || c.buttons || [], card: c.card, profile: c.profile, fallback: c.fallback };
  });
}
async function viaServer(text) {
  const r = await fetch(API_CHAT, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sender, message: text, today: localToday() }) });
  if (!r.ok) throw new Error("server " + r.status);
  return [await r.json()];
}
async function send(payload, label) {
  const shown = (label || payload).trim(); if (!shown) return;
  welcome.remove();
  bubble(shown, "me"); chips.replaceChildren();
  const wait = el("div", "msg bot typing"); wait.setAttribute("aria-label", "Assistant is typing");
  wait.append(el("span"), el("span"), el("span")); log.appendChild(wait); scroll();
  let replies;
  try {
    try { if (useRasa !== false) { replies = await viaRasa(payload); useRasa = true; setMode("Rasa"); } }
    catch (e) { if (useRasa === true) throw e; useRasa = false; }
    if (useRasa === false) { replies = await viaServer(payload); setMode("Node stand-in"); }
  } catch (e) {
    if (useRasa === false) setMode("Offline");
    wait.remove(); bubble("Sorry, the server is not reachable right now. Please try again in a moment.", "bot", "fallback");
    showChips(START.map(t => ({ title: t }))); requestAnimationFrame(scroll); return;
  }
  wait.remove();
  let last = [];
  replies.forEach(m => { render(m); if (m.profile) showProfile(m.profile); if (m.buttons && m.buttons.length) last = m.buttons; });
  showChips(last.length ? last : START.map(t => ({ title: t })));
  requestAnimationFrame(scroll);   // the chips make the log shorter: scroll again so the newest answer stays in view
}
$("f").addEventListener("submit", e => { e.preventDefault(); const i = $("m"); const t = i.value; i.value = ""; send(t); });
/* Start over: forget the conversation and the remembered details, and show the welcome screen again. */
function startOver() {
  const old = sender;
  if (useRasa === false)       // tell the stand-in server to drop the old conversation (Rasa: the new id is enough)
    fetch(API_CHAT, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sender: old, message: "start over" }) }).catch(() => {});
  sender = newSender();
  log.replaceChildren(welcome); log.scrollTop = 0;
  chips.replaceChildren(); showProfile({});
  const i = $("m"); i.value = ""; i.focus();
}
$("reset").onclick = startOver;

/* Decide at page load which server answers, so the badge never stays on "connecting". */
async function probeServer() {
  useRasa = false;
  try {
    const r = await fetch(SERVER + "/api/rules/dates", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ programme: "UTAR_CS", today: localToday() }) });
    setMode(r.ok ? "Node stand-in" : "Offline");
  } catch (e) { setMode("Offline"); }
}
(async function probe() {
  if (!USE_RASA) return probeServer();
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 1500);
  try {
    const r = await fetch(RASA.replace("/webhooks/rest/webhook", "/"), { signal: ctl.signal });
    if (!r.ok) throw new Error(r.status);
    useRasa = true; setMode("Rasa");
  } catch (e) {
    probeServer();
  } finally { clearTimeout(timer); }
})();
renderWelcome();
loadNextIntake();
$("admin-link").href = SERVER + "/admin";

/* ---------- page around the chat (team layout): nav and hero buttons, floating button, hero stats ---------- */
const chatSection = $("chat"), fab = $("chatFab");
function goToChat(focus) {
  chatSection.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  if (focus) setTimeout(() => $("m").focus({ preventScroll: true }), 400);
}
document.querySelectorAll("[data-ask]").forEach(a => a.addEventListener("click", e => {
  e.preventDefault();
  const nav = bootstrap.Collapse.getInstance($("navMain")); if (nav) nav.hide();   // close the mobile menu
  goToChat(false); send(a.dataset.ask, a.dataset.label || a.dataset.ask);
}));
fab.onclick = () => goToChat(true);
// the floating button only matters while the chat is off screen; "Overview" is lit while the hero is on screen
new IntersectionObserver(([e]) => fab.classList.toggle("hide", e.isIntersecting), { threshold: 0.25 }).observe(chatSection);
const hero = document.querySelector(".hero"), overview = document.querySelector('[data-nav="top"]');
new IntersectionObserver(([e]) => overview.classList.toggle("active", e.isIntersecting), { threshold: 0.3 }).observe(hero);

(async function loadStats() {
  const set = (id, v) => { $(id).textContent = v; };
  try {
    const s = await (await fetch(SERVER + "/api/stats")).json();
    set("statProgrammes", s.programmes); set("statQualifications", s.qualifications);
    set("statRules", s.rules.toLocaleString("en")); set("data-source", s.dataSource);
  } catch (e) { set("data-source", "offline"); }
})();
