// The real-player page: ask source.js for what to show, and draw it. On this computer that asks the server.
// The private site has its own source.js, which works it out in the browser. Every number arrives
// already written out, so nothing is rounded or worked out here.
//
// The address holds which page is open and a player's ID. It never holds a search or a name, because
// browsers can copy their history to other devices. The search lives in the history entry instead, which
// stays in this tab.

import { filterRow } from "./filters.js";
import { arrange, COVERS, day, HOW, inWords, missing, standing, STATES, today } from "./agents.js";
import { ask, MARK, WORDS } from "./source.js";
import { steady } from "./steady.js";
import { suggestIn } from "./suggest.js";

const $ = (id) => document.getElementById(id);
const narrow = matchMedia("(max-width: 899px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const SECTIONS = [["overview", "Overview"], ["shots", "Shots"], ["last", "Last 5"], ["log", "Games"], ["report", "Report"]];
const LOG_GROUPS = [["Scoring", ["Min", "Pts", "FG", "3P", "FT"]], ["Everything else", ["Reb", "Ast", "Stl", "Blk", "TO"]]];
const FIRST = 25, MORE = 50, MOST = 3; // rows at first, rows added at a time, players side by side
const NAMES = { search: "Players", latest: "Latest games", watchlist: "Watchlist" };

/** Curly apostrophes, as in print. Heights like 6'3" keep their straight marks. */
const typeset = (text) => text.replace(/(\p{L})'(\p{L})/gu, "$1’$2");

/** Build an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (k === "style") for (const [name, value] of Object.entries(v)) node.style.setProperty(name, value);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.flat(Infinity).filter((kid) => kid !== null && kid !== undefined && kid !== false)
    .map((kid) => (typeof kid === "string" ? typeset(kid) : kid)));
  return node;
}

// ------------------------------------------------------------------ where we are
const START = { v: "search", q: "", f: null, p: null, c: null, s: "overview", sort: null, small: false, recent: false, days: 1, all: false, n: FIRST };
const kept = {}; // each list's own choices, so leaving it and coming back finds them as they were
function read() {
  const u = new URLSearchParams(MARK === "#" ? location.hash.slice(1) : location.search), h = history.state ?? {};
  const one = (key, allowed, other) => (allowed.includes(u.get(key)) ? u.get(key) : other);
  return {
    v: one("v", Object.keys(NAMES), "search"), q: h.q ?? "", f: h.f ?? null, n: h.n ?? FIRST, p: u.get("p"), c: u.get("c"),
    s: one("s", SECTIONS.map(([key]) => key), "overview"), sort: one("sort", info?.sorts?.slice(1) ?? [], null),
    small: u.has("small"), recent: u.has("recent"), days: Number(one("days", ["3", "7"], "1")), all: u.has("all"),
  };
}
function urlFor(to) {
  const s = { ...read(), ...to }, u = new URLSearchParams();
  if (s.v !== "search") u.set("v", s.v);
  if (s.v === "search") { if (s.sort) u.set("sort", s.sort); if (s.small) u.set("small", "1"); if (s.recent) u.set("recent", "1"); }
  if (s.v === "latest") { if (s.days !== 1) u.set("days", s.days); if (s.all) u.set("all", "1"); }
  if (s.c) u.set("c", s.c); else if (s.p) u.set("p", s.p);
  if (s.p && s.s !== "overview") u.set("s", s.s);
  const query = u.toString();
  return query ? MARK + query : "./";
}
const remember = () => history.replaceState({ ...history.state, y: scrollY, listY: $("shortlist").scrollTop }, "");
function go(change, { replace = false } = {}) {
  const next = { ...read(), ...change };
  if (!replace) remember();
  $("said").textContent = "";
  const entry = { q: next.q, f: next.f, n: next.n, fromList: replace ? history.state?.fromList : !(read().p || read().c) };
  history[replace ? "replaceState" : "pushState"](entry, "", urlFor(next));
  return render();
}
/** Follow a link inside the page, unless they asked for a new tab. */
const follow = (change) => (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  go(typeof change === "function" ? change() : change);
};

// ------------------------------------------------------------------ pieces
const heading = (text) => el("h3", {}, text);
const note = (...kids) => el("p", { class: "note" }, kids);
const message = (title, text, ...more) => el("div", { class: "message" }, el("h2", {}, title), text && note(text), more);

/** The picture: two bars, one under the other, each with its name and number. The blue one is the one to look at. Usually
 *  it's how he scores over how strong his team is, each as the share of D1 it's ahead of. Elsewhere both are points. */
const bar = (to) => el("span", { class: "track" }, el("i", { style: { "--to": to / 100 } }));
function bars(r, [first, second]) {
  if (r.a === null) return el("span", { class: "bars none" }, r.none);
  return el("span", { class: "bars", "aria-hidden": "true" }, [[first, r.b, r.b_text], [second, r.a, r.a_text]].map(([name, to, text]) =>
    el("span", { class: "pair" }, el("span", {}, name), bar(to), el("span", { class: "num" }, text))));
}
const BARS = { stage: ["Scoring", "Team"], lately: ["Last 5", "Before"], stronger: ["Stronger", "Others"], night: ["Game", "Average"] };
const KEYS = { stage: "The share of D1 he outscores at his position, and the share his team is stronger than.", lately: "Points a game in his last 5 games, and in the ones before.",
  stronger: "Points a game against stronger teams, and in his other games.", night: "His points that game, and his season average." };
const SAID = { stage: (r) => `He outscores ${r.b_text} of D1 players at his position. His team is stronger than ${r.a_text} of D1. `,
  stronger: (r) => `Against stronger teams ${r.b_text}, other games ${r.a_text}. `,
  lately: (r) => `Last 5 games ${r.b_text}, earlier games ${r.a_text}. `, night: (r) => `Season average ${r.a_text}. ` };

/** Tabs. The parts are equal, so the line under them slides from wherever it is and quick taps never wait. */
function tabs(label, options, current, onpick) {
  const buttons = options.map(([k, text]) => el("button", { type: "button", role: "tab", onclick: () => { select(k); onpick(k); } }, text));
  const bar = el("div", { class: "tabs", role: "tablist", "aria-label": label, style: { "--parts": options.length } },
    el("span", { class: "thumb", "aria-hidden": "true" }), buttons);
  function select(k) {
    const at = options.findIndex(([name]) => name === k);
    bar.style.setProperty("--at", at);
    buttons.forEach((b, i) => { b.setAttribute("aria-selected", String(i === at)); b.tabIndex = i === at ? 0 : -1; });
  }
  select(current);
  bar.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });
  return bar;
}

// ------------------------------------------------------------------ the list
let drawFilters = null; // the row of filters, once the server has said what they are
let info = null; // what the page needs before anything is asked: dates, examples, sorts
let list = null, listKey = null; // what's in the list now, and what was asked to get it

const keyFor = (s) => JSON.stringify([s.v, info.built, finding, ...(s.v === "search" ? [s.q, s.f, s.sort, s.small, s.recent] : s.v === "latest" ? [s.days, s.all] : [])]);
async function askList(s, first = 0, limit = s.n) {
  if (s.v === "watchlist") return ask("watchlist");
  if (s.v === "latest") return ask("latest", { days: s.days, everywhere: s.all, first, limit });
  const search = (many) => ask("search", { q: s.q, ...(s.f && { f: JSON.stringify(s.f) }), sort: s.sort ?? info.sorts[0], small: s.small, recent: s.recent, first, limit: many });
  const found = await search(limit);
  if (found.filters?.signable !== "yes" || !found.total || !(Object.keys(finds).length || Object.keys(looked).length)) return found;
  // What's saved about agents changes who is on this list and in what order, so it takes the whole list to arrange
  const all = arrange(found.total > found.rows.length ? await search(6000) : found, finds, !s.sort, today(), looked);
  return { ...all, rows: all.rows.slice(0, limit), rest: all.rows.slice(limit) };
}

function drawSummary(s) {
  const box = $("summary"), out = [];
  if (list.warning) out.push(el("p", { class: "notice" }, list.warning));
  if (list.facts?.length) {
    out.push(el("dl", { class: "facts" }, list.facts.map((fact) => {
      const [, name, value] = /^(?:(Height|Named|[^:]+:) )?(.*)$/.exec(fact);
      return el("div", {}, el("dt", {}, name ? `${name.replace(":", "")} ` : ""), el("dd", {}, value));
    })));
  }
  if (list.unused?.length && !list.empty?.[0].startsWith("That search")) out.push(note(`Not used: ${list.unused.join(", ")}.`));
  if (list.empty) {
    out.push(message(...list.empty));
    if (list.hidden) out.push(hiddenNote());
  }
  box.replaceChildren(...out);
}
const hiddenNote = () => note(`${list.hidden} `, el("a", { href: urlFor({ small: true }), onclick: follow({ small: true, n: FIRST }) }, "Include them"));

function row(r, s) {
  const link = el("a", { href: urlFor({ p: r.id, c: null }), "data-id": r.id, "data-rank": r.rank, onclick: follow({ p: r.id, c: null }) },
    el("span", { class: "rank", "aria-hidden": "true" }, String(r.rank)),
    el("span", { class: "who" }, el("span", { class: "name" }, r.name), el("span", { class: "sub" }, r.sub, agentIn(r.id))),
    bars(r, BARS[list.picture]),
    el("span", { class: "sr" }, r.a === null ? "" : SAID[list.picture](r), `${list.main} `),
    el("span", { class: "under num" }, r.main),
    el("span", { class: "call" }, r.side, el("span", { class: "unit" }, ` ${r.unit}`)),
    r.more.map((value, i) => el("span", { class: `extra ${["one", "two", "three"][i]}` }, value)),
    r.line && el("span", { class: "line" }, el("b", {}, `${r.game}.`), ` ${r.line}`),
    r.note && el("span", { class: "line" }, r.note));
  const box = el("input", { type: "checkbox", "aria-label": `Compare ${r.name}`, "data-pick": r.id, onchange: () => pick(r.id, r.name, box) });
  box.checked = picked.has(r.id);
  return el("li", { class: "row" }, link, s.v !== "latest" && el("label", { class: "tick" }, box));
}

function drawList(s) {
  const latest = s.v === "latest", shown = list.rows.length;
  $("head").replaceChildren(
    s.v === "search" && !list.title ? "" : el("h2", {}, s.v === "search" ? list.title : NAMES[s.v]), // no title: the message under it says it all
    list.said ? note(`${list.said}.`, !latest && shown > 1 ? " Tick two or three to compare them." : "") : "", el("div", { class: "whys" }, list.why && shown ? note(list.why) : "", list.signed?.length ? note("Left off because they're signed: ", list.signed.flatMap(({ id, name }, i) => [i ? ", " : "", el("a", { href: urlFor({ p: id, c: null }), onclick: follow({ p: id, c: null }) }, name)]), ".") : ""));
  $("key").replaceChildren(...(shown ? [el("p", { class: "key" }, KEYS[list.picture])] : []));
  $("rows").replaceChildren(...(shown ? [
    el("div", { class: "row", "aria-hidden": "true" }, el("div", { class: "columns" }, el("span"), el("span", { class: "who" }, "Player"),
      el("span", { class: "under" }, list.main), el("span", { class: "call" }, list.beside),
      list.more.map((name, i) => el("span", { class: `extra ${["one", "two", "three"][i]}` }, name)))),
    el("ol", {}, list.rows.map((r) => row(r, s)))] : []));
  $("shortlist").className = s.v === "latest" ? "nights" : s.v === "watchlist" ? "saved" : "";
  drawMore();
}
function drawMore() {
  const left = list.total - list.rows.length;
  $("more").hidden = left <= 0;
  $("more").textContent = `Show ${Math.min(left, MORE)} more`;
}

function drawControls(s) {
  $("sorting").hidden = s.v !== "search"; $("nights").hidden = s.v !== "latest";
  $("sort").value = s.sort ?? info.sorts[0]; $("small").checked = s.small; $("recent").checked = s.recent;
  if (s.v === "search") $("small-label").textContent = list.hidden ? `Include ${list.under.toLocaleString("en-US")} under ${info.minutes} minutes` : `Include players under ${info.minutes} minutes`;
  for (const b of $("nights").querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String("days" in b.dataset ? Number(b.dataset.days) === s.days : Boolean(b.dataset.all) === s.all));
  }
}

// ------------------------------------------------------------------ comparing
const picked = new Map(); // id -> name, in the order they were ticked
function pick(id, name, box) {
  let full = false;
  if (!box.checked) picked.delete(id);
  else if (picked.size < MOST) picked.set(id, name);
  else { box.checked = false; full = true; }
  drawTray(read(), full);
}
function drawTray(s, full = false) {
  const names = [...picked.values()], open = s.c === [...picked.keys()].join(",");
  $("tray").hidden = !names.length || open;
  document.body.classList.toggle("picking", !$("tray").hidden);
  $("picked").replaceChildren(...(full ? ["Three is the most that fit side by side. Untick one first."]
    : names.length === 1 ? [typeset(`${names[0]}. Tick one or two more to compare.`)]
      : [el("span", { class: "names" }, names.join(", ")), el("span", { class: "short" }, `${names.length} players ticked`)]));
  $("compare").hidden = names.length < 2;
}

function comparison(data) {
  return [el("p", { class: "place" }, `${data.players.length} players`), el("h2", { class: "title", tabindex: "-1" }, "Side by side"),
    el("table", { class: "versus" },
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, el("span", { class: "sr" }, "Stat")), data.players.map((p) =>
        el("th", { scope: "col" }, el("a", { href: urlFor({ p: p.id, c: null }), onclick: follow({ p: p.id, c: null }) }, p.name))))),
      el("tbody", {}, data.rows.map(([name, cells]) => el("tr", {}, el("th", { scope: "row" }, name),
        cells.map(([value, rank]) => el("td", {}, value, rank && el("span", { class: "side" }, rank))))),
        data.players.some((p) => finds[p.id] || looked[p.id]) && el("tr", {}, el("th", { scope: "row" }, "Agent"), data.players.map((p) => el("td", {}, stands(p.id).short || "Agent not known"))))),
    note(data.note)];
}

// ------------------------------------------------------------------ the watchlist and notes
const unsaved = new Map(), sending = new Set(); // player id -> what's typed but not saved yet; ids being saved right now
let timer = 0, open = null; // the player on screen, with the parts of his page that change when something is saved

function counted(n) { info.saved = n; $("count").textContent = n ? `\u00a0${n}` : ""; }
function tell(id, ...what) { if (open?.id === id) open.status.replaceChildren(...what.map((x) => (typeof x === "string" ? typeset(x) : x))); }

/** Save what's typed about one player. Always tied to his ID, so opening someone else can't send it to the wrong page. */
async function saveNote(id) {
  clearTimeout(timer);
  if (sending.has(id) || !unsaved.has(id)) return;
  sending.add(id);
  const text = unsaved.get(id);
  tell(id, "Saving…");
  try {
    const now = await ask(`note/${id}`, {}, { method: "PUT", body: { note: text } });
    if (unsaved.get(id) === text) { unsaved.delete(id); tell(id, WORDS.saved); }
    watched(id, now);
  } catch (e) {
    tell(id, `Not saved. ${e.message} `, el("button", { type: "button", class: "quiet", onclick: () => saveNote(id) }, "Try again"));
    return;
  } finally {
    sending.delete(id);
  }
  if (unsaved.has(id)) await saveNote(id); // they kept typing
}

/** After a save: the count at the top, his button, and the watchlist if it's on screen. */
function watched(id, now) {
  counted(now.count);
  if (open?.id === id) { open.saved = now.saved; open.note = now.note; drawAct(); }
  if (read().v !== "watchlist") return;
  const shown = list?.rows.find((r) => r.id === id);
  if (shown && now.saved) { // only his note changed: leave the rest of the list alone
    shown.note = now.note;
    $("rows").querySelector(`[data-id="${id}"]`)?.closest("li").replaceWith(row(shown, read()));
    markOpen(open?.id);
  } else {
    listKey = null;
    go({ p: id, c: null }, { replace: true }); // keep him on screen, so it can be undone
  }
}

async function watch(change, undone = null) {
  const { id } = open;
  try {
    unsaved.delete(id);
    while (sending.has(id)) await new Promise((done) => setTimeout(done, 20)); // a note on its way would put him straight back
    const now = change === "remove" ? await ask(`watchlist/${id}`, {}, { method: "DELETE" })
      : undone ? await ask(`note/${id}`, {}, { method: "PUT", body: { note: undone } }) : await ask(`watchlist/${id}`, {}, { method: "PUT" });
    if (open?.id === id) { open.removed = change === "remove" ? { note: open.note } : null; open.box.value = now.note; tell(id, open.hint); }
    watched(id, now);
    if (open?.id === id) open.act.querySelector("button")?.focus();
  } catch (e) {
    if (open?.id === id) open.act.append(el("span", {}, `That didn't save. ${e.message}`));
  }
}
function drawAct() {
  const button = (kind, text, onclick) => el("button", { type: "button", class: kind, onclick }, text);
  open.act.replaceChildren(...(open.saved ? [el("span", {}, "On your watchlist."), button("quiet", open.note ? "Remove him and your note" : "Remove", () => watch("remove"))]
    : open.removed ? [button("quiet", "Undo", () => watch("add", open.removed.note)), el("span", {}, "Removed from your watchlist.")]
      : [button("outline", "Add to watchlist", () => watch("add"))]));
}

function notes(p) {
  open = { id: p.id, saved: p.saved, note: p.note, act: el("p", { class: "act" }), status: note(), hint: WORDS.hint };
  if (p.problem) return { act: el("p", { class: "notice" }, p.problem), rest: [] };
  const id = p.id;
  open.box = el("textarea", {
    "aria-label": "Your notes on him", maxlength: 5000, placeholder: "What you saw on film",
    oninput: (e) => { unsaved.set(id, e.target.value); tell(id, "Not saved yet"); clearTimeout(timer); timer = setTimeout(() => saveNote(id), 700); },
    onblur: () => saveNote(id),
  });
  open.box.value = unsaved.get(id) ?? p.note;
  open.status.setAttribute("role", "status");
  tell(id, unsaved.has(id) ? "Not saved yet" : open.hint);
  drawAct();
  return { act: open.act, rest: [heading("Your notes"), open.box, open.status] };
}

// ------------------------------------------------------------------ who has an agent
let finds = {}, findsProblem = null, finding = 0; // player id -> what's been found out; why it can't be read; how often it has changed
let looked = {}, lookedProblem = null; // player id -> what a web search found, which is never more than a hint
const drafts = new Map(); // player id -> what's filled in but not saved, so opening someone else doesn't lose it
let finder = ""; // who found the last one, so it's only typed once

const stands = (id) => standing(finds[id], today(), looked[id]);
const agentIn = (id) => { const { short } = stands(id); return short && [". ", el("b", {}, short)]; };

async function saveFinds(id, params, rest) {
  ({ finds: finds[id] } = await ask(`agents/${id}`, params, rest));
  if (!finds[id].length) delete finds[id];
  finding++;
  const s = read();
  if (list?.filters?.signable === "yes" && s.v === "search") { // he may have to move, or leave
    const at = $("shortlist").scrollTop;
    await go({}, { replace: true });
    $("shortlist").scrollTop = at;
  } else {
    listKey = list && !list.failed ? keyFor(s) : null; // nobody moves, so only his own row changes
    const shown = list?.rows?.find((r) => r.id === id);
    if (shown) { $("rows").querySelector(`[data-id="${CSS.escape(id)}"]`)?.closest("li").replaceWith(row(shown, s)); markOpen(s.p); }
  }
}

function agent(id) {
  const box = el("section", { class: "agent", "aria-label": "Agent" }), status = el("p", { class: "note", role: "status" });
  const button = (kind, text, onclick, more) => el("button", { type: "button", class: kind, onclick, ...more }, text);
  const say = (...what) => status.replaceChildren(...what.map((x) => (typeof x === "string" ? typeset(x) : x)));

  async function change(params, rest, then) {
    try {
      await saveFinds(id, params, rest);
      then();
    } catch (e) {
      say(`That didn't save. ${e.message}`);
    }
  }
  const put = (find, then) => change({}, { method: "PUT", body: find }, then);
  function remove(find) {
    change({ at: find.at }, { method: "DELETE" }, () => {
      draw();
      const undo = button("quiet", "Undo", () => put(find, () => { draw(); say("It's back."); box.querySelector(".start")?.focus(); }));
      say("Removed. ", undo);
      undo.focus();
    });
  }

  function form() {
    const draft = drafts.get(id), rest = el("div", { class: "asks" });
    const labeled = (text, field) => el("label", { class: "ask" }, el("span", {}, text), field);
    const typed = (key, text, props) => { const field = el("input", { autocomplete: "off", oninput: (e) => { draft[key] = e.target.value; }, ...props }); field.value = draft[key] ?? ""; return labeled(text, field); };
    const menu = (key, text, options) => { const field = el("select", { onchange: (e) => { draft[key] = e.target.value; say(""); } }, options.map(([value, name]) => el("option", { value }, name))); field.value = draft[key] ?? options[0][0]; return labeled(text, el("span", { class: "menu" }, field)); };
    function drawRest() {
      if (!draft.state) return rest.replaceChildren();
      if (!HOW[draft.state].some(([key]) => key === draft.how)) draft.how = "";
      rest.replaceChildren(menu("how", "How you found out", [["", "Choose one"], ...HOW[draft.state]]),
        ...(draft.state !== "unknown" ? [menu("covers", draft.state === "open" ? "What he's open for" : "What it's for", COVERS)] : []),
        ...(draft.state === "signed" || draft.state === "probably" ? [typed("agency", "Agency, if you know it", { type: "text", maxlength: 100 })] : []),
        ...(draft.state === "signed" ? [typed("ends", "Contract ends, if you know", { type: "date", min: "2020-01-01", max: "2050-12-31" })] : []),
        typed("by", "Who found out", { type: "text", maxlength: 60 }));
    }
    const choices = STATES.map(([key, text]) => {
      const radio = el("input", { type: "radio", name: "agent", value: key, onchange: () => { draft.state = key; say(""); drawRest(); } });
      radio.checked = draft.state === key;
      return el("label", { class: "choice-line" }, radio, text);
    });
    drawRest();
    const saving = el("button", { type: "submit", class: "primary" }, "Save");
    return el("form", { class: "finding", novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const said = missing(draft), signed = draft.state === "signed", tell = (key) => (draft[key] ?? "").trim();
      if (said) { say(said); (draft.state ? rest.querySelector("select") : e.target.querySelector("input")).focus(); return; }
      if (rest.querySelector("[type=date]:invalid")) { say("That contract date isn't finished, or it's too far off. Fix it, or clear it."); rest.querySelector("[type=date]").focus(); return; }
      saving.disabled = true;
      say("Saving…");
      await put({ at: Date.now(), on: today(), state: draft.state, how: draft.how, agency: signed || draft.state === "probably" ? tell("agency") : "", covers: draft.state === "unknown" ? "unsure" : draft.covers ?? "unsure", ends: (signed && draft.ends) || null, by: tell("by") },
        () => { finder = tell("by"); drafts.delete(id); draw(); say(WORDS.agents); box.querySelector(".start").focus(); });
      saving.disabled = false;
    } }, el("fieldset", {}, el("legend", {}, "What did you find out?"), choices), rest,
    el("p", { class: "act" }, saving, button("quiet", "Cancel", () => { drafts.delete(id); draw(); box.querySelector(".start").focus(); })));
  }

  function draw() {
    const mine = finds[id] ?? [], now = stands(id), web = looked[id];
    say("");
    if (findsProblem) return box.replaceChildren(el("p", { class: "notice" }, findsProblem));
    box.replaceChildren(el("p", { class: "stands" }, el("b", {}, "Agent: "), now.said),
      lookedProblem ? el("p", { class: "notice" }, lookedProblem) : web?.seen.length ? el("ul", { class: "finds" }, web.seen.map((x) => el("li", {}, `Found online ${day(web.on)}. `,
        el("a", { href: x.url, target: "_blank", rel: "noopener noreferrer" }, x.site, el("span", { class: "sr" }, " (opens in a new tab)")), ` lists ${x.says}.${x.opened ? "" : " We saw this in search results but couldn't open the page."}`))) : "",
      mine.length ? el("ul", { class: "finds" }, mine.toReversed().map((find) => el("li", {}, el("span", {}, `${day(find.on)}. ${inWords(find, find.at === now.at)}`), " ",
        button("quiet", "Remove", () => remove(find), { "aria-label": `Remove what was found on ${day(find.on)}` })))) : "",
      drafts.has(id) ? form() : button("outline start", "Update agent", () => {
        drafts.set(id, { by: finder || Object.values(finds).flat().toSorted((a, b) => b.at - a.at).find((x) => x.by)?.by || "" });
        draw();
        box.querySelector("[type=radio]").focus();
      }), status);
  }
  draw();
  return box;
}

// ------------------------------------------------------------------ one player
const overview = (p) => [
  heading("Against stronger teams"), versus(p.stronger),
  heading(p.chart_title),
  p.chart.length ? el("ul", { class: "chart" }, p.chart.map(([label, value, pct, text]) => el("li", {},
    el("span", { class: "label" }, `${label} `, el("b", {}, value)),
    bar(pct), el("span", { class: "num" }, text)))) : null,
  note(p.chart_note),
  heading("ScoutAgent score"),
  el("ul", { class: "rows stacked" }, el("li", {}, el("p", { class: "what" }, `${p.score} of 100`), el("p", { class: "detail" }, p.score_note))),
];

const change = (x, names, columns, text) => [
  el("div", { class: "worth only" }, bars(x, names)),
  el("div", { class: "table" }, el("table", {},
    el("thead", {}, el("tr", {}, ["Per game", ...columns, "Change"].map((c) => el("th", { scope: "col" }, c)))),
    el("tbody", {}, x.rows.map(([name, ...cells]) => el("tr", {}, el("th", { scope: "row" }, name), cells.map((c) => el("td", {}, c))))))),
  note(text)];
const versus = (x) => (x.none ? note(x.none) : change(x, ["Stronger teams", "Other games"], [`Stronger ${x.games}`, `Other ${x.other_games}`], x.note));
const last = ({ lately: x }) => (x.none ? [note(x.none)] : change(x, ["Last 5 games", `Earlier ${x.earlier_games}`], ["Last 5", `Earlier ${x.earlier_games}`],
  "Five games is a small sample, and the opponents differ. It shows what happened, not what comes next."));

let logGroup = LOG_GROUPS[0][0];
function log(p) {
  const box = el("div", { class: "table log" });
  const picks = LOG_GROUPS.map(([name]) => el("button", { type: "button", class: "pick", onclick: () => { logGroup = name; draw(); } }, name));
  function draw() {
    const columns = LOG_GROUPS.find(([name]) => name === logGroup)[1], at = columns.map((c) => p.log_columns.indexOf(c));
    for (const b of picks) b.setAttribute("aria-pressed", String(b.textContent === logGroup));
    box.replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ["Game", ...columns].map((c) => el("th", { scope: "col" }, c)))),
      el("tbody", {}, p.log.map(([when, against, result, cells]) => el("tr", {}, el("th", { scope: "row" }, against, el("span", { class: "side" }, `${when}, ${result}`)),
        at.map((i) => el("td", {}, cells[i])))))));
  }
  draw();
  return [el("div", { class: "picks", role: "group", "aria-label": "Columns to show" }, picks), box, note(`${p.log.length} ${p.log.length === 1 ? "game" : "games"} with minutes, newest first.`)];
}
const grid = ({ title, columns, rows }) => [heading(title), el("div", { class: "table shots" }, el("table", {},
  el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col" }, c)))),
  el("tbody", {}, rows.map(([name, ...cells]) => el("tr", {}, el("th", { scope: "row" }, name), cells.map((c) => el("td", {}, c)))))))];
const shots = ({ shots: s }) => (s.none ? [note(s.none)] : [grid(s.from), grid(s.passed), note(s.note), note(s.limits)]);
const report = ({ report: r }) => (r.none ? [note(r.none)] : [r.sections.map(([title, parts]) => [heading(title),
  parts.map((x) => (typeof x === "string" ? el("p", { class: "say" }, x) : el("ul", { class: "says" }, x.map((point) => el("li", {}, point)))))]), note(r.note)]);
const VIEWS = { overview, shots, last, log, report };

let worth = null; // the big picture, kept so its bars can grow or shrink from one player to the next
function drawWorth(p) {
  const l = p.stage, big = el("p", { class: "big" }, p.points, el("span", {}, "Points a game"));
  if (l.none) { worth = null; return el("div", { class: "worth" }, big, el("p", { class: "alone" }, l.none)); }
  const now = bars(l, ["His scoring", "His team"]);
  if (!worth) return (worth = el("div", { class: "worth" }, big, now));
  worth.querySelector(".big").replaceWith(big);
  const [was, will] = [worth, now].map((n) => [...n.querySelectorAll(".pair")]);
  was.forEach((pair, i) => {
    pair.querySelector(".num").textContent = will[i].querySelector(".num").textContent;
    pair.querySelector("i").style.setProperty("--to", will[i].querySelector("i").style.getPropertyValue("--to"));
  });
  return worth;
}

function player(p, s, where) {
  const { act, rest } = notes(p);
  const body = el("div", { class: "section", role: "tabpanel" }, VIEWS[s.s](p));
  return [el("p", { class: "place" }, where), el("h2", { class: "title", tabindex: "-1" }, p.name), el("p", { class: "meta" }, p.meta),
    p.small && el("p", { class: "small-sample" }, p.small), act, agent(p.id),
    el("p", { class: "verdict" }, p.stage.title && el("b", {}, `${p.stage.title} `), p.stage.said, p.stronger.said && ` ${p.stronger.said}`), drawWorth(p),
    el("dl", { class: "stats", style: { "--n": 4, "--phone": 4 } }, p.box.map(([label, value]) => el("div", {}, el("dt", {}, label), el("dd", {}, value)))),
    note(p.facts), note(p.tries),
    tabs("Section", SECTIONS, s.s, (k) => {
      history.replaceState(history.state, "", urlFor({ p: p.id, s: k }));
      body.replaceChildren(...VIEWS[k](p).flat(Infinity).filter(Boolean));
    }),
    body, rest].flat(Infinity).filter(Boolean);
}

// ------------------------------------------------------------------ render
let turn = 0, shownIn = null, shownId = null; // which render is newest; the screen and player drawn last
let openRow = null, emptied = false; // whose row is picked; whether they just emptied the search box, and may be typing again
const markOpen = (id) => {
  for (const a of $("rows").querySelectorAll("a[data-id]")) { if (a.dataset.id === id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); }
};

function drawStart() {
  $("about").textContent = info.about; $("checked").textContent = info.checked;
  counted(info.saved);
  $("recent-label").textContent = `Played in the last ${info.days} days`;
  if (!$("sort").options.length) $("sort").append(...info.sorts.map((name) => el("option", {}, name)));
  drawFilters ??= filterRow($("filters"), info.filters, (key, value) => {
    const f = read().f ?? {};
    go({ f: { ...f, [key]: key === "stats" ? { ...f.stats, ...value } : value }, p: null, c: null, n: FIRST });
  }, () => go({ ...START }));
  $("ideas").replaceChildren(...info.examples.map(({ label, query }) => el("a", { class: "idea", href: "./", onclick: follow({ ...START, q: query }) }, label)));
  $("how").replaceChildren(...info.how.flatMap(([what, why]) => [el("dt", {}, what), el("dd", {}, why)]));
  $("notices").replaceChildren(...info.warnings.map((text) => el("p", { class: "notice" }, text)));
}

/** Nothing can be shown: the app has stopped, no data has been built here, or the data is from older code. */
function drawNothing(title, text, ...more) {
  document.body.classList.remove("loading", "reading");
  $("split").hidden = $("tools").hidden = $("filters").hidden = true; $("tray").hidden = true;
  $("ideas").replaceChildren(); $("head").replaceChildren();
  $("summary").replaceChildren(message(title, text, more));
}

async function render({ back = false } = {}) {
  const mine = ++turn, look = document.body.classList;
  try {
    if (!info) { info = await ask("start"); if (info.state === "ready") {
      try { finds = await ask("agents"); findsProblem = null; } catch (e) { finds = {}; findsProblem = e.message; }
      try { looked = await ask("lookups"); lookedProblem = null; } catch (e) { looked = {}; lookedProblem = e.message; }
      drawStart();
    } }
  } catch (e) {
    drawNothing("Couldn't load the players", e.message, el("button", { type: "button", class: "primary", onclick: () => render() }, "Try again"));
    return;
  }
  if (mine !== turn) return;
  if (info.state === "empty") return drawNothing("No players here yet", "This Mac has no data for the season. “Get the latest games” downloads it, which can take a minute.");
  if (info.state === "outdated") {
    return drawNothing("This data needs a rebuild", "The app has changed since it was built. Rebuilding uses the files already on this Mac and takes a few seconds.",
      el("button", { type: "button", class: "primary", onclick: (e) => { e.target.disabled = true; update(true); } }, "Rebuild"));
  }

  const s = read(), home = s.v === "search" && !s.q && !s.f && !s.p && !s.c, wanted = keyFor(s);
  if (s.v === "search") Object.assign(kept, { search: { q: s.q, f: s.f, sort: s.sort, small: s.small, recent: s.recent, n: s.n } });
  if (s.v === "latest") kept.latest = { days: s.days, all: s.all, n: s.n };
  const softly = (promise) => promise.catch((e) => ({ failed: e.message })); // a problem with one half shouldn't take the other with it
  const gotList = wanted === listKey ? list : softly(askList(s));
  const about = s.c ? softly(ask("compare", { ids: s.c })) : s.p ? softly(ask(`player/${s.p}`)) : null;
  const newList = await gotList;
  if (mine !== turn) return;
  const id = s.c ? null : s.p, page = await about;
  if (mine !== turn) return;

  // Everything has arrived, so the whole screen changes at once and nothing moves afterwards.
  const redraw = newList !== list, reading = Boolean(s.p || s.c), was = look.contains("reading"), from = shownIn, now = `${info.built}|${s.c ?? id}`, changed = now !== shownId;
  list = newList; listKey = newList.failed ? null : wanted;
  const settle = from !== null && was !== reading && !narrow.matches && !back && steady(id ?? openRow);
  const closed = settle && !reading && $("detail").contains(document.activeElement) && openRow;
  look.remove("loading");
  look.toggle("reading", reading); // nothing above the list ever changes
  document.title = `${home ? "Real D1 players" : s.c ? "Side by side" : reading && narrow.matches ? "Player" : s.v === "search" ? "Search" : NAMES[s.v]} · ScoutAgent`;
  for (const a of document.querySelectorAll(".links a")) { if (a.dataset.view === s.v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  if (!emptied && $("q").value.trim() !== s.q) { $("q").value = s.q; stopSuggesting(); }
  $("q").setCustomValidity(""); emptied = false;
  if (list.failed) {
    $("summary").replaceChildren(message("Couldn't load the list", list.failed, el("button", { type: "button", class: "primary", onclick: () => render() }, "Try again")));
    $("head").replaceChildren(); $("rows").replaceChildren(); $("more").hidden = true;
  } else {
    drawSummary(s);
    drawControls(s);
    if (redraw) drawList(s);
  }
  $("split").hidden = !list.rows?.length && !page;
  $("filters").hidden = s.v !== "search" || !list.filters;
  if (list.filters) drawFilters(list.filters, Boolean(s.q || s.f));
  $("tools").hidden = !list.rows?.length && s.v !== "latest";
  markOpen(id);
  drawTray(s);

  const screen = reading && narrow.matches ? "one" : "list";
  const top = el("a", { class: "back", href: urlFor({ p: null, c: null }), onclick: (e) => {
    e.preventDefault();
    if (narrow.matches && history.state?.fromList) history.back(); else go({ p: null, c: null }, { replace: narrow.matches });
  } }, el("span", { class: "to" }, `‹ ${NAMES[s.v]}`), el("span", { class: "shut" }, "Close")); // in a small window a player is the whole screen, so there it's the way back
  if (!page) { $("detail").replaceChildren(); open = null; worth = null; } else if (page.failed) {
    open = null; worth = null;
    $("detail").replaceChildren(top, message(s.c ? "Couldn't compare them" : "Couldn't open this player", page.failed));
  } else {
    const spot = list.rows?.find((r) => r.id === id);
    const where = spot?.tag ?? (spot ? `No. ${spot.rank} of ${list.total.toLocaleString("en-US")}` : "Not in this list");
    if (changed) {
      if (s.c) { open = null; worth = null; }
      $("detail").replaceChildren(top, ...(s.c ? comparison(page) : player(page, s, where)));
    } else { // the same player in a new list: leave his page, and anything being typed on it, alone
      $("detail").querySelector(".back")?.replaceWith(top);
      if (!s.c) $("detail").querySelector(".place").textContent = where;
    }
  }
  shownIn = screen; openRow = id; shownId = page && !page.failed ? now : null;

  if (back) {
    scrollTo(0, history.state?.y ?? 0);
    if (history.state?.listY !== undefined) $("shortlist").scrollTop = history.state.listY;
  } else {
    if (redraw) $("shortlist").scrollTop = 0;
    if (from !== null && from !== shownIn) scrollTo(0, 0);
    else if (settle) settle(reading);
    else if (changed && reading && !narrow.matches && $("detail").getBoundingClientRect().top < 0) $("detail").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" });
  }
  if (closed) $("rows").querySelector(`a[data-id="${CSS.escape(closed)}"]`)?.focus({ preventScroll: true });
  if (screen === "one" && from !== shownIn && from !== null) {
    if (!calm.matches) $("detail").animate({ opacity: [0, 1] }, { duration: 180, easing: "ease-out" }); // the whole page fades in as one piece
    $("detail").querySelector(".title")?.focus({ preventScroll: true });
  }
}

/** The button: check the source, at most once a day, then show whatever is new. */
async function update(rebuild = false) {
  $("refresh").disabled = true;
  $("said").textContent = rebuild ? "" : "Checking for new games. It can take a minute.";
  let said;
  try {
    ({ said } = await ask("refresh", rebuild ? { rebuild: true } : {}, { method: "POST" }));
  } catch (e) {
    said = `That didn't work. ${e.message}`;
  }
  $("refresh").disabled = false;
  info = null; // read the dates and warnings again
  await render();
  $("said").textContent = typeset(said);
}

// ------------------------------------------------------------------ listening
$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) {
    $("q").setCustomValidity("Describe the player first, like: 6'5 wing who can shoot.");
    $("q").reportValidity(); // the browser shows it beside the box and puts the cursor there
    return;
  }
  if (narrow.matches) $("q").blur();
  const { sort, small, recent } = read().v === "search" ? read() : { ...START, ...kept.search };
  go({ ...START, sort, small, recent, q });
});
$("q").addEventListener("input", () => {
  $("q").setCustomValidity("");
  const s = read();
  if (!$("q").value && s.q && s.v === "search") { emptied = true; go({ q: "", f: null, p: null, c: null, n: FIRST }); } // emptying the box brings the first list back
});
// Schools, but never players' names: a name on screen should be one you typed or asked for.
const stopSuggesting = suggestIn($("q"), () => info?.examples && { queries: info.examples.map((e) => e.query), phrases: info.phrases, schools: info.schools });
$("home").addEventListener("click", follow(START));
for (const a of document.querySelectorAll(".links a")) a.addEventListener("click", follow(() => ({ ...START, ...kept[a.dataset.view], v: a.dataset.view })));
$("sorting").addEventListener("change", () => go({ sort: $("sort").selectedIndex ? $("sort").value : null, small: $("small").checked, recent: $("recent").checked, p: null, c: null, n: FIRST }, { replace: true }));
$("nights").addEventListener("click", ({ target: { dataset } }) => {
  if ("days" in dataset) go({ days: Number(dataset.days), p: null, n: FIRST }, { replace: true });
  else if ("all" in dataset) go({ all: Boolean(dataset.all), p: null, n: FIRST }, { replace: true });
});
$("more").addEventListener("click", async () => {
  const s = read(), asked = listKey;
  try {
    const next = list.rest ? { rows: list.rest.splice(0, MORE) } : await askList(s, list.rows.length, MORE);
    if (asked !== listKey) return; // the list has changed since
    list.rows.push(...next.rows);
    $("rows").querySelector("ol").append(...next.rows.map((r) => row(r, s)));
    history.replaceState({ ...history.state, n: list.rows.length }, "");
    if (kept[s.v]) kept[s.v].n = list.rows.length;
    drawMore();
  } catch (e) {
    $("more").textContent = "Couldn't load more. Try again";
  }
});
$("clear").addEventListener("click", () => {
  picked.clear();
  for (const box of $("rows").querySelectorAll("[data-pick]")) box.checked = false;
  drawTray(read());
});
$("compare").addEventListener("click", () => go({ p: null, c: [...picked.keys()].join(",") }));
$("refresh")?.addEventListener("click", () => update()); // the private site has no such button: it is updated from the Mac
addEventListener("popstate", () => render({ back: true }));
narrow.addEventListener("change", () => render());
addEventListener("pagehide", () => { remember(); for (const id of unsaved.keys()) saveNote(id); });
document.addEventListener("visibilitychange", () => { if (document.hidden) for (const id of unsaved.keys()) saveNote(id); });
addEventListener("beforeunload", (e) => { if (unsaved.size) e.preventDefault(); }); // a note that couldn't be saved
history.scrollRestoration = "manual";
render({ back: history.state?.y !== undefined });
