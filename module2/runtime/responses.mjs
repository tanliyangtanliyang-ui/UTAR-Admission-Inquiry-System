/* Response builder (block 6): turns engine results into reply text plus a structured "card" for the chat page.
Every answer names its official source (innovation 5). Used by the stand-in dialogue and by the Rasa actions. */
import * as engine from "./engine.mjs";

const unique = xs => [...new Set(xs)];

export const src = (url, verify, checked = null) =>
  `Source: ${url}` + (checked ? ` (last checked ${checked})` : "") + (verify ? " (marked 'verify': check the current page)" : "");

export async function fallbackText(programme = null, reason = null) {
  const info = await engine.programmeInfo(programme);
  const where = info ? `the admissions office of ${info.university} (${info.office_url})` : "the university's admissions office";
  const why = { "no rule": "I do not have a rule for that combination",
                "out of scope": "That is outside admission requirements, procedures, dates and documents",
                unclear: "I could not understand the question" }[reason] ?? "I am not sure about that";
  return `${why}, so I will not guess. Please ask ${where} directly. ` +
         "Your question has not been saved. Confirm current information with admissions.";
}

export function eligibility(res, withSource = true) {
  let txt = `${res.status}.`;
  if (res.failed.length) txt += " Not met: " + res.failed.join("; ") + ".";
  if (res.unknown.length) txt += " Please confirm with the admissions office: " + res.unknown.join("; ") + ".";
  if (res.notes?.length) txt += " Note: " + unique(res.notes).join(" ");
  if (withSource) txt += " Source: " + res.sources.join(", ") + (res.verify ? " (some rules marked 'verify')" : "");
  return { text: txt, card: { type: "eligibility", ...res, show_source: withSource } };
}

export function steps(items, withSource = true) {
  const channel = items[0].channel;
  let txt = `${channel[0].toUpperCase() + channel.slice(1).toLowerCase()} application, ${items.length} steps:\n` +
            items.map(s => `${s.no}. ${s.text}`).join("\n");
  if (withSource) {
    txt += "\nSources: " + unique(items.map(s => s.source)).join(", ");
    if (items.some(s => s.verify)) txt += " (some steps marked 'verify')";
  }
  return { text: txt, card: { type: "steps", steps: items, show_source: withSource } };
}

export function dates(items, withSource = true) {
  const out = items.map(d => {
    let when;
    if (d.days === null) when = "no date stored. " + (d.note || "");
    else if (d.kind === "commencement")
      when = d.days === "Closed" ? `already started on ${d.close_date}` : `starts on ${d.close_date} (${d.days} days from today)`;
    else if (d.days === "Closed") when = `Closed (closed on ${d.close_date})`;
    else when = `${d.days} days left (closes ${d.close_date})`;
    if (d.opens_in) when = `opens in ${d.opens_in} days (${d.open_date}); ` + when;
    return `${d.label}: ${when}` + (withSource ? " " + src(d.source, d.verify, d.last_checked) : "");
  });
  return { text: out.join("\n"), card: { type: "dates", dates: items, show_source: withSource } };
}

export function checklist(items, withSource = true) {
  let txt = "Documents to prepare:\n" + items.map(i => "- " + i.name).join("\n");
  if (withSource) {
    txt += "\nSource: " + unique(items.map(i => i.source)).sort().join(", ");
    if (items.some(i => i.verify)) txt += " (some items marked 'verify')";
  }
  return { text: txt, card: { type: "checklist", items, show_source: withSource } };
}
