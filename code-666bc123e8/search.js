// Search in the browser. It follows scout/live_search.py and scout/live_page.py step by step, and has to give
// the same answers: tests/web/private.test.mjs compares the two, whole pages at a time. The patterns, names and
// limits aren't written here. scripts/private_site.py sends them along with the players.

const uniq = (list) => [...new Set(list)];
const blank = (v) => v === null || v === undefined;
const cap = (text) => text[0].toUpperCase() + text.slice(1).toLowerCase();
const and = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words.join(""));
const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const short = (v) => String(Number(v.toPrecision(6))); // Python's :g
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const phrase = (words) => new RegExp(`(?<![\\p{L}\\p{N}_])${literal(words)}(?![\\p{L}\\p{N}_])`, "gu");

/** Lower case, without accents or punctuation, for comparing names. */
export const fold = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("-", " ").replace(/[^a-z0-9 ]/g, "").split(" ").filter(Boolean).join(" ");
const within = (name, words) => ` ${name} `.includes(` ${words} `);

/** Round a half to the even digit, as Python does. Only exact halves differ from what JavaScript does. */
function fixed(v, digits) {
  const n = Math.abs(v), twice = n * 2 * 10 ** digits;
  let said = n.toFixed(digits);
  if (Number.isInteger(n * 2 ** (digits + 1)) && Number.isInteger(twice) && twice % 2 === 1 && ((twice - 1) / 2) % 2 === 0) said = ((twice - 1) / 2 / 10 ** digits).toFixed(digits);
  return (v < 0 || Object.is(v, -0) ? "-" : "") + said;
}
const even = (v) => { const low = Math.floor(v); return v - low === 0.5 ? low + (low % 2) : Math.round(v); };
const tenth = (v) => even(v * 10) / 10;

/** A number the way the page writes it. `form` is one of Python's, from the columns that came with the players. */
function number(v, form = "{:.1f}") {
  if (blank(v)) return "–";
  if (form === "%") return `${fixed(100 * v, 1)}%`;
  const [, plus, digits] = /^\{:(\+?)\.(\d)f\}$/.exec(form), said = fixed(v, Number(digits));
  if (!Number(said)) return said.replace(/^[+-]/, "");
  return (plus && v > 0 ? "+" : "") + said.replace("-", "−");
}
const stat = (p, column) => number(p[column], column.endsWith("_pct") ? "%" : "{:.1f}");

/** Unpack the players and compile the patterns, once. */
export function open(data) {
  const { rules } = data, re = (source, flags = "gu") => new RegExp(source, flags);
  const players = data.players.map((values) => Object.fromEntries(data.fields.map((name, i) => [name, values[i]])));
  for (const p of players) p.folded = fold(p.name);
  const patterns = Object.fromEntries(Object.entries(rules.patterns).map(([name, source]) => [name, re(source)]));
  const pairs = (list) => list.map(([source, what]) => [re(source), what]);
  return {
    ...data, players, byId: new Map(players.map((p, i) => [p.id, i])),
    rules: {
      ...rules, patterns, power: new Set(rules.power), filler: new Set(rules.filler), years: pairs(rules.years), positions: pairs(rules.positions), skill_words: pairs(rules.skill_words),
      three: re(rules.three, "giu"), center: re(rules.center, "u"), stat_words: Object.entries(rules.stat_words).map(([column, words]) => [column, re(`^(?:${words})$`, "u")]),
      said: rules.said.map(([words, conference]) => [phrase(words), conference]), places: rules.places.map((place) => [phrase(place.toLowerCase()), place]),
    },
  };
}

// ------------------------------------------------------------------ reading a sentence
const nothing = () => ({ text: "", positions: [], height_min: null, height_max: null, years: [], conferences: [], level: null, team: null, school: null, name: null,
  limits: [], skills: [], role: null, lately: false, against: false, signable: false, small_stage: false, lower_divisions: [], unused: [] });
const understood = (q) => Object.entries(q).some(([k, v]) => !["text", "unused", "lower_divisions"].includes(k) && (Array.isArray(v) ? v.length : v));

/** ">=" unless he said otherwise. A bare number of turnovers is a maximum. */
function op(g, column) {
  if (g.less) return /^(?:at most|no more|up to|max|<=)/.test(g.less) ? "<=" : "<";
  if (g.less2) return "<=";
  if (g.more) return /^(?:at least|no less|min|>=)/.test(g.more) ? ">=" : ">";
  return column === "turnovers_pg" && !g.more2 ? "<=" : ">=";
}
function percentColumn(where) {
  if (where && /^(?:three|3|deep|downtown|(?:beyond )?(?:the )?arc)/.test(where)) return "three_pct";
  return where && /free|ft|foul|line|stripe/.test(where) ? "ft_pct" : "fg_pct";
}

export function parse(text, site) {
  const { rules, players } = site, p = rules.patterns, q = { ...nothing(), text: text.trim() }, whole = fold(q.text);
  if (whole.includes(" ") && players.some((x) => within(x.folded, whole))) return { ...q, name: q.text };

  // The sentence, with used phrases blanked out by spaces so positions never shift.
  const original = q.text.replace(/[’‘]/g, "'").replace(/[”“]/g, '"').replace(rules.three, "three");
  let left = original.toLowerCase();
  const take = (pattern) => {
    const found = [...left.matchAll(pattern)];
    for (const m of found) left = left.slice(0, m.index) + " ".repeat(m[0].length) + left.slice(m.index + m[0].length);
    return found;
  };
  const took = (pattern) => take(pattern).length > 0;
  const columnFor = (said) => rules.stat_words.find(([, words]) => words.test(said))[0];

  const between = take(p.heights); // first, or the "2 to" in "6 ft 2 to 6 ft 6" reads as two turnovers
  for (const { groups: g } of take(p.range)) { const c = columnFor(g.stat); q.limits.push([c, ">=", Number(g.a)], [c, "<=", Number(g.b)]); }
  for (const pattern of [p.percent_back, p.percent]) for (const { groups: g } of take(pattern)) { const c = percentColumn(g.where); q.limits.push([c, op(g, c), Number(g.n)]); }
  for (const { groups: g } of take(p.limit)) { const c = columnFor(g.stat); q.limits.push([c, op(g, c), Number(g.n)]); }
  for (const { groups: g } of take(p.scores)) q.limits.push(["points_pg", op(g, "points_pg"), Number(g.n)]);
  take(p.top);

  if (between.length) {
    const [, over, ft, inch, under, ft2, inch2] = between[0];
    const [low, high] = [12 * Number(ft) + Number(inch), 12 * Number(ft2) + Number(inch2)].sort((a, b) => a - b);
    q.height_min = low + (over ? 1 : 0); q.height_max = high - (under ? 1 : 0);
  } else if (took(p.seven)) q.height_min = 84;
  else {
    for (const { groups: g } of left.matchAll(p.height)) {
      const h = 12 * Number(g.ft) + Number(g.inch || 0);
      if (g.maxb) q.height_max = rules.strict_max.includes(g.maxb) ? h - 1 : h;
      else if (g.minb) q.height_min = rules.strict_min.includes(g.minb) ? h + 1 : h;
      else if (g.maxa) q.height_max = h;
      else if (g.mina) q.height_min = h;
      else [q.height_min, q.height_max] = [h - 1, h + 1];
    }
    if (q.height_min && q.height_max && q.height_min > q.height_max) q.height_min = q.height_max = null;
    take(p.height);
  }

  for (const [pattern, years] of rules.years) if (took(pattern)) q.years.push(...years);
  q.years = uniq(q.years);
  q.small_stage = took(p.stage);
  q.signable = took(p.signable);
  q.against = took(p.against); // before "good teams", or it would mean the team he plays for
  q.lately = took(p.lately);
  q.role = took(p.starter) ? "starter" : took(p.bench) ? "bench" : null;
  q.team = took(p.weaker) ? "weaker" : took(p.stronger) ? "stronger" : null;
  for (const level of ["low", "smaller", "power"]) if (took(p[level]) && !q.level) q.level = level;
  for (const [pattern, c] of rules.said) if (took(pattern) && !q.conferences.includes(c)) q.conferences.push(c);
  for (const [pattern, place] of rules.places) if (took(pattern)) { q.school = place; break; }

  for (const { groups: g } of take(p.division)) {
    const n = g.naia ? "NAIA" : `D${{ i: "1", ii: "2", iii: "3" }[g.n] ?? g.n}`;
    if (n !== "D1" && !q.lower_divisions.includes(n)) q.lower_divisions.push(n);
  }
  for (const [pattern, positions] of rules.positions) if (took(pattern)) q.positions.push(...positions);
  const center = rules.center.exec([...original].map((c, i) => (left[i] === " " ? " " : c)).join(""));
  if (center) {
    q.positions.push("C");
    left = left.slice(0, center.index) + " ".repeat(center[0].length) + left.slice(center.index + center[0].length);
  }
  q.positions = ["PG", "SG", "SF", "PF", "C"].filter((x) => q.positions.includes(x));
  q.skills = uniq(rules.skill_words.filter(([pattern]) => took(pattern)).map(([, tag]) => tag));

  // Whole words no phrase touched, minus filler.
  q.unused = [...original.matchAll(/[^\s,;:!?()"]+/g)].filter((m) => left.slice(m.index, m.index + m[0].length) === m[0].toLowerCase())
    .map((m) => m[0].replace(/^[.'&/+-]+|[.'&/+-]+$/g, "")).filter((w) => w && !rules.filler.has(w.toLowerCase()));
  // A name inside a longer sentence needs a first and last name in a row. One word could be anything.
  const named = q.unused.slice(0, -1).map((w, i) => `${w} ${q.unused[i + 1]}`)
    .find((pair) => original.toLowerCase().includes(pair.toLowerCase()) && players.some((x) => x.folded === fold(pair)));
  if (named) { q.name = named; q.unused = q.unused.filter((w) => !named.split(" ").includes(w)); } else if (!understood(q) && q.unused.length) {
    const words = fold(q.unused.join(" "));
    if (words && players.some((x) => within(x.folded, words))) { q.name = q.unused.join(" "); q.unused = []; }
  }
  return q;
}

// ------------------------------------------------------------------ saying it back
const isPercent = (rules, column) => column in rules.percents;
function tries(q, rules) {
  const used = [...q.limits.map(([c]) => c), ...q.skills.flatMap((s) => rules.compare[s])];
  return Object.keys(rules.percents).filter((c) => used.includes(c));
}
const enough = (q, rules) => tries(q, rules).map((c) => `At least ${rules.tries[c][1]} ${rules.percents[c][1]} a game`);
const boxed = ([column, op], rules) => op[0] === (rules.at_most.includes(column) ? "<" : ">");

function order(q, rules) {
  if (q.lately) return ["trend", "points in his last 5 games against his earlier ones"];
  if (q.against || q.signable) return ["strong_points", rules.ranked_by["Against stronger teams"]];
  if (q.skills.length === 1) return rules.skills[q.skills[0]];
  if (q.skills.length) return ["skills", `${q.skills.map((s) => rules.skills[s][1]).join(" and ")}, averaged as percentiles`];
  return ["points_pg", "points per game"];
}

/** What the search is using that no filter shows. */
function inWords(q, rules) {
  const out = q.name ? [`Named "${q.name}"`] : [], limits = q.limits.filter((x) => !boxed(x, rules));
  if (q.school) out.push(q.school);
  const counts = [];
  for (const [column, op, value] of limits) {
    const label = isPercent(rules, column) ? rules.percents[column][0] : cap(rules.stat_names[column]), n = short(value) + (isPercent(rules, column) ? "%" : "");
    counts.push(`${label}: ${{ ">=": `${n} or more`, ">": `over ${n}`, "<=": `${n} or less`, "<": `under ${n}` }[op]}`);
  }
  return uniq([...out, ...(q.against ? [`At least ${rules.fewest} games against the stronger half of D1`] : []), ...counts, ...enough({ ...q, limits, skills: [] }, rules), ...enough(q, rules)]);
}

/** What each filter is set to. */
function inUse(q, rules) {
  const wheres = [q.level, ...q.conferences].filter(Boolean);
  const names = wheres.map((w) => rules.conferences[w] ?? { smaller: "Smaller conferences", low: "Weakest half", power: "Power conferences" }[w]);
  return {
    positions: q.positions, years: q.years, skills: q.skills, height_min: q.height_min, height_max: q.height_max,
    where: !wheres.length ? "" : wheres.length === 1 ? wheres[0] : "several", where_text: and(names), team: q.team, role: q.role, lately: q.lately ? "yes" : null, small_stage: q.small_stage ? "yes" : null, signable: q.signable ? "yes" : null,
    stats: Object.fromEntries(q.limits.filter((x) => boxed(x, rules)).map(([c, op, v]) => [c, Number(fixed(v + ({ ">": 0.1, "<": -0.1 }[op] ?? 0), 1))])),
  };
}

function amounts(q, percent, rules) {
  const out = [], limits = q.limits.filter(([c]) => isPercent(rules, c) === percent);
  limits.forEach(([column, op, value], i) => {
    const n = short(value) + (percent ? "%" : ""), what = percent ? rules.from[column] : rules.stat_names[column], before = limits[i - 1];
    if (op === "<=" && before && before[0] === column && before[1] === ">=") out[out.length - 1] = `${short(before[2])} to ${n} ${what}`;
    else out.push({ ">=": `${n}+ ${what}`, ">": `over ${n} ${what}`, "<=": `at most ${n} ${what}`, "<": `under ${n} ${what}` }[op]);
  });
  return out;
}

/** What the search asked for, as the heading over its results: "Freshman wings who can shoot". */
function headline(q, rules) {
  if (q.name) return `Players named “${q.name}”`;
  let people = rules.people[q.positions.join(" ")] ?? and(q.positions.map((p) => rules.people[p])), years = q.years.map((y) => y.toLowerCase());
  if (years.length && !people && !q.role) years = years.map((y) => (y === "freshman" ? "freshmen" : `${y}s`));
  else if (!people) people = "players";
  const leagues = q.conferences.map((c) => (["america-east", "cusa"].includes(c) ? "" : "the ") + rules.conferences[c]);
  const skills = q.skills.filter((s) => s !== "scoring" || !q.skills.includes("efficiency"));
  const [low, high] = [q.height_min, q.height_max].map((h) => (h ? tall(h) : "")), counts = amounts(q, false, rules), shares = amounts(q, true, rules);
  const text = [
    { starter: "starting", bench: "bench" }[q.role], and(years), people, low && high ? `${low} to ${high}` : low ? `${low} or taller` : high ? `${high} or shorter` : "",
    q.school && `at ${q.school}`, leagues.length && `in ${and(leagues)}`,
    { smaller: "from smaller conferences", low: "from the weakest conferences", power: "from the power conferences" }[q.level], q.team && `on ${q.team} teams`,
    skills.length && `who can ${and(skills.map((s) => rules.can[s]))}`, counts.length && `with ${and(counts)}`, shares.length && `shooting ${and(shares)}`, q.small_stage && "putting up big numbers on a small stage", q.against && "against stronger teams", q.lately && "heating up lately", q.signable && "to reach out to first",
  ].filter(Boolean).join(" ");
  return text === "players" ? "All players" : text[0].toUpperCase() + text.slice(1);
}
const tall = (inches) => `${Math.floor(inches / 12)}'${inches % 12}"`;

/** The search with the clicked filters in place of what the words said. */
function choose(q, picked, rules) {
  const sent = { ...picked };
  if ("where" in sent) {
    const w = sent.where;
    q = { ...q, level: ["smaller", "low", "power"].includes(w) ? w : null, conferences: w in rules.conferences ? [w] : [] };
    delete sent.where;
  }
  if ("stats" in sent) {
    const { stats } = sent;
    q = { ...q, limits: [...q.limits.filter((x) => !(x[0] in stats) || !boxed(x, rules)),
      ...Object.entries(stats).filter(([, v]) => v !== null).map(([c, v]) => [c, rules.at_most.includes(c) ? "<=" : ">=", v])] };
    delete sent.stats;
  }
  for (const key of ["lately", "small_stage", "signable"]) if (key in sent) sent[key] = Boolean(sent[key]);
  return { ...q, ...sent };
}

// ------------------------------------------------------------------ finding and ranking players
const least = { ">=": (a, b) => a >= b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, "<": (a, b) => a < b };

/** Highest first, then most minutes, then ID. Anyone without the number goes last. */
function ranked(rows, by) {
  return rows.map((p) => [by(p), p]).sort(([a, p], [b, q]) => (blank(a) - blank(b)) || (blank(a) ? 0 : b - a) || q.minutes - p.minutes || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0)).map(([, p]) => p);
}
function byColumn(rows, column, rules) { // a percentage on too few tries goes last, so a 2-for-2 can't lead
  const [attempts, fewest] = rules.tries[column] ?? [];
  return ranked(rows, (p) => (attempts && !(p[attempts] >= fewest) ? null : p[column]));
}

/** Big numbers on a small stage. Blank percentiles (under 200 minutes) never count. */
const onSmallStage = (p, { stage }) => !blank(p.pct_points_pg) && p.pct_points_pg >= stage.points && !blank(p.pct_ts_pct) && p.pct_ts_pct >= stage.shooting && !blank(p.team_pct) && p.team_pct < stage.team;

function find(site, q, small) {
  const { rules } = site, name = q.name && fold(q.name), needed = tries(q, rules).map((c) => rules.tries[c]);
  let rows = site.players.filter((p) => (!q.name || within(p.folded, name)) && (!q.school || p.place === q.school) && (!q.positions.length || q.positions.includes(p.position))
    && (!q.height_min || (!blank(p.height_in) && p.height_in >= q.height_min)) && (!q.height_max || (!blank(p.height_in) && p.height_in <= q.height_max))
    && (!q.years.length || q.years.includes(p.year)) && (!q.conferences.length || q.conferences.includes(p.conference))
    && (!q.level || (q.level === "low" ? !blank(p.conference_strength) && p.conference_strength <= 0.5 : rules.power.has(p.conference) === (q.level === "power")))
    && (!q.team || (!blank(p.team_pct) && (q.team === "weaker" ? p.team_pct <= 50 : p.team_pct > 50)))
    && (!q.role || (p.starts >= p.games / 2) === (q.role === "starter"))
    && (!q.signable || !blank(p.reason)) && (!q.against || !blank(p.strong_points)) && (!q.small_stage || onSmallStage(p, rules))
    && q.limits.every(([c, op, v]) => !blank(p[c]) && least[op](tenth(p[c] * (isPercent(rules, c) ? 100 : 1)), v))
    && needed.every(([attempts, fewest]) => p[attempts] >= fewest) && (!q.lately || p.trend > 0));
  let hidden = 0;
  if (!small && !q.name) { const all = rows.length; rows = rows.filter((p) => !p.small); hidden = all - rows.length; }
  const [column] = order(q, rules);
  if (column === "steals_blocks") rows = rows.map((p) => ({ ...p, steals_blocks: p.steals_pg + p.blocks_pg }));
  if (column === "skills") {
    const parts = q.skills.flatMap((s) => rules.compare[s]).map((c) => `pct_${c}`);
    rows = rows.map((p) => { const have = parts.map((c) => p[c]).filter((v) => !blank(v)); return { ...p, skills: have.length ? have.reduce((a, b) => a + b, 0) / have.length : null }; });
  }
  return [ranked(rows, (p) => p[column]), hidden];
}

function otherColumns(column) {
  const beside = column === "points_pg" ? "minutes_pg" : "points_pg";
  return [beside, ["minutes_pg", "rebounds_pg", "assists_pg", "three_pct"].filter((c) => c !== column && c !== beside).slice(0, 3)];
}
function headings(column, rules) {
  const [beside, others] = otherColumns(column);
  return { main: rules.columns[column][0], beside: rules.columns[beside][0], more: others.map((c) => rules.columns[c][0]) };
}
function scaleFor(rows, usual, columns = ["earlier_points", "last_points"]) {
  const top = Math.max(-1, ...rows.flatMap((p) => columns.map((c) => p[c])).filter((v) => !blank(v)));
  return top <= usual ? usual : Math.ceil(top / 10) * 10;
}
const onScale = (v, scale) => Number(fixed((100 * Math.min(Math.max(v, 0), scale)) / scale, 2));

const share = (v) => `${fixed(Math.min(Math.max(v, 1), 99), 0)}%`; // nobody is ahead of all of D1, himself included

/** Which picture the rows get, and how far its line runs. */
const picture = (rows, column, rules) => (column === "strong_points" ? { picture: "stronger", scale: scaleFor(rows, rules.average_scale, ["other_points", "strong_points"]) } : column === "trend" ? { picture: "lately", scale: scaleFor(rows, rules.average_scale) } : { picture: "stage", scale: 100 });

/** One row per player: the number the list is ranked by, and his team's strength beside his scoring, or his points per game before and during his last five. */
function averages(rows, column, first, scale, rules) {
  const [beside, others] = otherColumns(column);
  return rows.map((p, i) => {
    const [drawn, none, a, b, write] = column === "strong_points"
      ? [!blank(p.other_points) && !blank(p.strong_points), blank(p.strong_points) ? `${plural(p.strong_games, "game")} against them` : "Too few other games", p.other_points, p.strong_points, number]
      : column === "trend" ? [!blank(p.trend), `${plural(p.games, "game")} so far`, p.earlier_points, p.last_points, number]
      : [!blank(p.pct_points_pg), `Under ${rules.minutes} minutes`, p.team_pct, p.pct_points_pg, share];
    return {
      id: p.id, rank: first + i + 1, name: p.name, sub: p.sub, main: number(p[column], rules.columns[column][1]), side: number(p[beside]), unit: beside === "minutes_pg" ? "min" : "pts",
      a: drawn ? onScale(a, scale) : null, b: drawn ? onScale(b, scale) : null, a_text: drawn ? write(a) : null, b_text: drawn ? write(b) : null,
      none: drawn ? null : none, more: others.map((c) => stat(p, c)),
    };
  });
}

export function searchPage(site, { q: text = "", f = null, sort = "Best for this search", small = false, recent = false, first = 0, limit = 50 } = {}) {
  const { rules } = site;
  text = text.trim().slice(0, 500);
  let q = parse(text || rules.start, site);
  if (f) q = choose(q, f, rules);
  const asked = Boolean(text || f);
  const out = { facts: asked ? inWords(q, rules) : [], filters: inUse(q, rules), unused: text ? q.unused : [], rows: [], total: 0, warning: null,
    title: asked ? headline(q, rules) : rules.stage_title, why: q.signable ? rules.signable_why : q.small_stage ? rules.stage_why : null };
  if (q.lower_divisions.length) out.warning = `This data only covers D1, so nobody from ${q.lower_divisions.join(" or ")} is here. These are D1 players who match the rest.`;
  if (text && !f && !understood(q)) {
    return { ...out, title: null, empty: ["That search didn't match anything here",
      "Try a position, a height, a class, a school or conference, a number like “12+ points” or “38% from three”, or a player's name."] };
  }
  let [rows, hidden] = find(site, q, small);
  if (recent) rows = rows.filter((p) => p.active);
  let [column, ranking] = order(q, rules);
  if (rules.sorts[sort]) {
    column = rules.sorts[sort]; ranking = rules.ranked_by[sort] ?? sort.toLowerCase();
    rows = byColumn(rows, column, rules);
  }
  if (hidden) { out.under = hidden; out.hidden = `${hidden.toLocaleString("en-US")} more ${hidden === 1 ? "has" : "have"} under ${rules.minutes} minutes.`; }
  if (!rows.length) return { ...out, empty: ["Nobody matches", `Loosen a filter${hidden ? ", or include small samples." : "."}`] };
  const drawn = picture(rows, column, rules);
  return { ...out, total: rows.length, said: `${plural(rows.length, "player")}, ranked by ${ranking}`, ...headings(column, rules), ...drawn, rows: averages(rows.slice(first, first + limit), column, first, drawn.scale, rules).map((r, i) => (q.signable ? { ...r, note: rows[first + i].reason } : r)) };
}

/** Everyone saved on this device, with notes. A player who has left the board keeps his note. */
export function watchlistPage(site, saved) {
  const count = Object.keys(saved).length, { rules } = site;
  if (!count) return { rows: [], total: 0, empty: ["Nobody on your watchlist yet", "Open a player and press “Add to watchlist”, or write a note on him."] };
  const rows = byColumn(site.players.filter((p) => p.id in saved), "points_pg", rules), missing = count - rows.length;
  const warning = missing ? `${plural(missing, "saved player")} ${missing === 1 ? "isn" : "aren"}'t on this season's board right now. Your notes are kept.` : null;
  if (!rows.length) return { rows: [], total: 0, warning };
  const drawn = picture(rows, "points_pg", rules);
  return { rows: averages(rows, "points_pg", 0, drawn.scale, rules).map((r) => ({ ...r, note: saved[r.id].note })), total: rows.length,
    said: `${plural(rows.length, "player")}, ranked by points per game`, warning, ...headings("points_pg", rules), ...drawn };
}
