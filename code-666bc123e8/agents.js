// Who has an agent, going only by what has been saved here. We couldn't find a full public list, so each find says
// who found it, how, and when. Both versions of the page use this file, and nothing in it is ever sent anywhere.
//
// A find is { at, on, state, how, agency, covers, ends, by }. `at` is when it was saved and tells finds apart.

export const OPEN_DAYS = 30; // how long "says he's open" counts for. It changes fast
export const STATES = [["signed", "Signed"], ["probably", "Probably signed"], ["open", "Says he's open"], ["unknown", "Couldn't tell"]];
export const COVERS = [["unsure", "Not sure"], ["all", "NIL and pro"], ["nil", "NIL only"], ["pro", "Pro only"]];
export const HOW = { // what counts for each. Only someone who would know can make it "Signed", and only he or his family "open"
  signed: [["player", "He told us"], ["family", "His family told us"], ["agency", "The agency told us"], ["client_page", "The agency's site lists him"], ["school", "His school told us"]],
  probably: [["instagram", "Agency tag on Instagram"], ["website", "A website lists an agent"], ["coach", "His coach said so"], ["other", "Someone else said so"]],
  open: [["player", "He told us"], ["family", "His family told us"]],
  unknown: [["instagram", "Checked Instagram"], ["website", "Checked a website"], ["player", "Asked him, no answer"], ["coach", "Asked his coach"], ["school", "Asked his school"]],
};

const DAY = 864e5, CALLED = { nil: "NIL", pro: "pro" }, SIDES = ["nil", "pro"]; // an agent for one may have nothing to do with the other
const written = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const utc = (date) => Date.parse(`${date}T00:00:00Z`);
export const day = (date) => written.format(utc(date));
const label = (pairs, key) => pairs.find(([k]) => k === key)?.[1] ?? "";
/** Today where they are, as 2026-12-31. */
export const today = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

const ended = (find, now) => Boolean(find.ends) && find.ends < now;
const live = (find, now) => find?.state === "signed" && !ended(find, now);
const openUntil = (find) => new Date(utc(find.on) + OPEN_DAYS * DAY).toISOString().slice(0, 10);

/** The find that counts for NIL, and the one that counts for pro. They can be the same one.
 *    - Looking and not finding anything never cancels what someone did find.
 *    - A hint never cancels a confirmed deal. If nobody knows what the hint is for, it may just be that deal.
 *    - A deal replaces only its own side, unless the last one was saved as "not sure", which it then explains. */
function counts(finds, now) {
  const at = { nil: null, pro: null };
  for (const find of finds) {
    if (find.state === "unknown") continue;
    const taken = SIDES.filter((side) => live(at[side], now)), vague = find.covers === "unsure";
    let sides = SIDES.includes(find.covers) ? [find.covers] : SIDES;
    if (find.state === "probably") sides = vague && taken.length ? [] : sides.filter((side) => !taken.includes(side));
    else if (find.state === "open") sides = vague && taken.length === 1 ? sides.filter((side) => !taken.includes(side)) : sides;
    else {
      if (ended(find, now)) sides = sides.filter((side) => !taken.includes(side) && !(at[side] && find.ends < at[side].on)); // an old deal, found out about later
      else if (sides.length === 1) for (const side of SIDES) if (!sides.includes(side) && at[side]?.covers === "unsure" && at[side].state !== "open") at[side] = null;
    }
    for (const side of sides) at[side] = find;
  }
  return at;
}
function kind(find, now) {
  if (!find) return "none";
  if (find.state === "signed") return ended(find, now) ? "lapsed" : "signed";
  return find.state === "open" && now > openUntil(find) ? "lapsed" : find.state;
}

/** One side of it in a sentence, or both when the same find covers both. */
function sentence(find, side, now) {
  const what = side ? ` for ${CALLED[side]}` : find.covers === "all" ? " for NIL and pro" : "", agency = find.agency ? ` with ${find.agency}` : "", is = kind(find, now);
  const unclear = !side && find.covers === "unsure" && find.state !== "open" ? " Not sure if that's NIL, pro or both." : "";
  if (is === "signed") return `Signed${agency}${what}${find.ends ? `, through ${day(find.ends)}` : ""}.${unclear}`;
  if (is === "probably") return `Probably signed${agency}${what}. Nobody has confirmed it.${unclear}`;
  if (is === "open") return `Says he's open${what}, as of ${day(find.on)}. Ask again after ${day(openUntil(find))}.`;
  return `Not known${what}. ${find.state === "open" ? `He said he was open on ${day(find.on)}, more than ${OPEN_DAYS} days ago` : `His deal${agency} ended on ${day(find.ends)}`}, so ask again.`;
}

/** What we found by searching the web is only ever a hint, and only until someone here finds out more than that.
 *  A lookup is { on, state, agency, seen, note }, where state is "probably" or "unknown" and never "signed" or "open". */
function withLookup(mine, looked) {
  if (looked?.state !== "probably" || mine.some((find) => find.state !== "unknown")) return mine;
  return [{ at: 0, on: looked.on, state: "probably", how: "website", agency: looked.agency, covers: "unsure", ends: null, by: "" }, ...mine];
}

/** Where he stands today: a key, a few words for a list, a sentence for his page, and which find says so if it's only one. */
export function standing(mine = [], now = today(), looked = null) {
  const finds = withLookup(mine, looked), last = finds.at(-1), at = counts(finds, now), { nil, pro } = at;
  if (!last) return { key: "none", short: "", said: looked ? `Not known. ${looked.note || `A web search on ${day(looked.on)} found nothing, which doesn't mean he's open.`}` : "Not known. Nobody has saved anything yet.", at: null };
  if (!nil && !pro) return { key: "unknown", short: "Agent not known", said: `Not known. Someone looked on ${day(last.on)} and couldn't tell.`, at: last.at };
  const is = { nil: kind(nil, now), pro: kind(pro, now) }, same = nil === pro, where = (k) => SIDES.filter((side) => is[side] === k);
  const [signed, probably, open] = ["signed", "probably", "open"].map(where), alone = (sides) => (same ? "" : ` for ${sides.map((side) => CALLED[side]).join(" and ")}`);
  const said = same ? sentence(nil, null, now) : SIDES.map((side) => (at[side] ? sentence(at[side], side, now) : signed.length || probably.length ? `He may still be open for ${CALLED[side]}.` : "")).filter(Boolean)
    .sort((a, b) => a.startsWith("He may") - b.startsWith("He may")).join(" ");
  const [key, short] = signed.length === 2 ? ["signed", "Signed"] : open.length ? ["open", `Says he's open${alone(open)}`]
    : signed.length && probably.length ? ["probably", `Signed${alone(signed)}, probably${alone(probably)}`] : signed.length ? ["partly", `Signed${alone(signed)} only`]
    : probably.length === 2 ? ["probably", "Probably signed"] : probably.length ? ["partly", `Probably signed${alone(probably)} only`] : ["unknown", "Ask about an agent again"];
  return { key, short, said: looked?.note && nil?.at === 0 ? `${said} ${looked.note}` : said, at: same || !nil || !pro ? (nil ?? pro).at : null };
}

/** One find, in words, without its date. `brief` leaves out what the sentence above it has already said. */
export const inWords = (find, brief = false) => [...(brief ? [] : [`${label(STATES, find.state)}${find.agency ? `, ${find.agency}` : ""}${find.covers === "all" ? ", for NIL and pro" : CALLED[find.covers] ? `, for ${CALLED[find.covers]} only` : ""}${find.ends ? `, through ${day(find.ends)}` : ""}`]),
  label(HOW[find.state], find.how), ...(find.by ? [`Found by ${find.by}`] : [])].map((part) => `${part}.`).join(" ");

/** What's missing before a find can be saved, in words, or null. */
export function missing(find) {
  if (!HOW[find.state]) return "Pick one of the four first.";
  return HOW[find.state].some(([key]) => key === find.how) ? null : "Choose how you found out first.";
}

const ORDER = { open: 0, probably: 2 }; // everyone else is in between
/** The list of who to reach out to first, with what's saved here counted in. Signed players are left off and named, anyone
 *  who says he's open goes first, and probably signed goes last. `best` is false when they picked an order of their own. */
export function arrange(list, saved, best, now = today(), looked = {}) {
  const rows = list.rows.map((r) => [r, standing(saved[r.id], now, looked[r.id]).key]), gone = rows.filter(([, key]) => key === "signed").map(([r]) => ({ id: r.id, name: r.name }));
  const left = rows.filter(([, key]) => key !== "signed");
  if (best) left.sort(([, a], [, b]) => (ORDER[a] ?? 1) - (ORDER[b] ?? 1)); // a sort keeps equals in the order they were
  const out = { ...list, rows: left.map(([r], i) => ({ ...r, rank: i + 1 })), total: left.length, signed: gone };
  if (!left.length) return { ...out, empty: ["Nobody left to reach out to", "Everyone who fits is already signed, going by what you've saved."] };
  const order = best && left.some(([, key]) => key === "open" || key === "probably") ? ". Anyone who says he's open comes first, and probably signed comes last" : "";
  return { ...out, said: `${list.said.replace(/^[\d,]+ players?/, `${left.length.toLocaleString("en-US")} player${left.length === 1 ? "" : "s"}`)}${order}` };
}
