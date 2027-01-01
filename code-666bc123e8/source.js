// Where the private site gets what it shows. It answers the same questions as the server on the Mac
// (local_app/server.py), from the files open.js has unlocked. Nothing typed here is sent anywhere, and the
// watchlist stays in this browser.

import { read } from "./open.js";
import { open, searchPage, watchlistPage } from "./search.js";

const SAVED = "scoutagent-private:watchlist", AGENTS = "scoutagent-private:agents"; // every site on this address shares storage, so the names have to be its own
const STALE_DAYS = 3;
export const MARK = "#"; // browsers never send what comes after a #, so the host can't see which player is open
export const WORDS = {
  saved: "Saved on this device.",
  hint: "Saved only on this device, so it won't show up on your others. Writing a note also adds him to your watchlist.",
  agents: "Saved only on this device, so nobody else who opens this site can see it. Clearing this browser's data erases it, and Safari can too if you don't open the site for a week.",
};

let site = null;
async function ready() { return (site ??= open(await read("players"))); }

const written = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
function warnings(latest) {
  const now = new Date(), days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.parse(`${latest}T00:00:00Z`)) / 864e5);
  return days > STALE_DAYS ? [`This data is ${days} days old. The latest game here is from ${written.format(new Date(`${latest}T00:00:00Z`))}.`] : [];
}

function saved(what = SAVED) {
  let text;
  try { text = localStorage.getItem(what); } catch { throw new Error("This browser isn't letting the page save anything. Private windows often don't."); }
  try { return text ? JSON.parse(text) : {}; } catch { throw new Error(`${what === AGENTS ? "What you saved about agents" : "The watchlist saved"} in this browser is damaged, so it was left alone.`); }
}
function keep(what, all) {
  try { localStorage.setItem(what, JSON.stringify(all)); } catch { throw new Error("This browser is out of room, or isn't letting the page save anything."); }
}
/** Add one find about his agent, or take one away. The same save sent twice is still one find. */
function saveFind(id, at, find) {
  const all = saved(AGENTS), finds = (all[id] ?? []).filter((x) => x.at !== at);
  if (find) finds.push(find);
  if (finds.length) all[id] = finds.sort((a, b) => a.at - b.at); else delete all[id];
  keep(AGENTS, all);
  return { finds };
}
function save(id, change) {
  const all = saved();
  change(all);
  keep(SAVED, all);
  return { saved: id in all, note: all[id]?.note ?? "", count: Object.keys(all).length };
}

async function person(id) {
  const { byId, per_file } = await ready(), at = byId.get(id);
  if (at === undefined) throw new Error("That player isn't on this season's board.");
  return (await read(`detail-${Math.floor(at / per_file)}`))[at % per_file];
}

const answers = {
  async start() {
    const { start, latest_game } = await ready(), said = warnings(latest_game);
    let count = 0;
    try { count = Object.keys(saved()).length; } catch (e) { said.push(e.message); }
    return { ...start, state: "ready", warnings: said, saved: count };
  },
  async search({ f, ...asked }) { return searchPage(await ready(), { ...asked, f: f ? JSON.parse(f) : null }); },
  async latest({ days, everywhere, first, limit }) {
    const list = (await read("latest"))[`${days}-${everywhere ? "all" : "smaller"}`];
    return { ...list, rows: list.rows.slice(first, first + limit) };
  },
  async agents() { return saved(AGENTS); },
  async lookups() { return (await read("players")).lookups; },
  async watchlist() { return watchlistPage(await ready(), saved()); },
  async compare({ ids }) {
    const { note } = await ready(), wanted = [...new Set(ids.split(","))];
    if (wanted.length < 2 || wanted.length > 3) throw new Error("Pick two or three players to compare.");
    const people = await Promise.all(wanted.map(person));
    return { players: people.map(({ page }) => ({ id: page.id, name: page.name })), rows: people[0].side.map(([name], i) => [name, people.map((p) => p.side[i][1])]), note };
  },
};

/** The same call the page makes on the Mac. Anything that goes wrong comes back as a sentence that can be shown. */
export async function ask(path, params = {}, { method = "GET", body } = {}) {
  const [what, id] = path.split("/");
  if (what === "player") {
    const { page } = await person(id);
    try {
      const mine = saved()[id];
      return { ...page, saved: Boolean(mine), note: mine?.note ?? "", problem: null };
    } catch (e) {
      return { ...page, saved: false, note: "", problem: e.message };
    }
  }
  if (method === "GET") return answers[what](params);
  if (what === "agents") return method === "DELETE" ? saveFind(id, params.at) : saveFind(id, body.at, body);
  const added = (all) => (all[id] ??= { note: "", added: new Date().toISOString().slice(0, 10) });
  if (method === "DELETE") return save(id, (all) => { delete all[id]; });
  return save(id, (all) => { const mine = added(all); if (what === "note") mine.note = body.note.trim(); });
}
