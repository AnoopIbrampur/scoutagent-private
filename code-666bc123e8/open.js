// The lock. Everything about players is encrypted before it is uploaded (scripts/private_site.py), and the password
// is what turns it back. There is nothing to skip past: without the password, the files are noise.
//
// "Stay signed in" keeps the key in this browser, not the password, and in a form scripts can use but not copy out.

const $ = (id) => document.getElementById(id);
const DB = "scoutagent-private", STORE = "keys";
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** Capitals, spaces and hyphens don't matter, because phones add them. scripts/private_site.py does the same. */
const plain = (password) => new TextEncoder().encode(password.toLowerCase().replace(/[^a-z0-9]/g, ""));

let lock = null, key = null;
const files = new Map(); // name -> what was in it

const NO_ANSWER = "Couldn't reach the site. Check your connection, then try again.";
const told = (text) => Object.assign(new Error(text), { told: true }); // a problem already written for the person reading it
/** Fetch something and give up after a while, so a bad connection ends in a sentence and not a blank page. */
async function get(address, what, seconds = 20, options = {}) {
  let r;
  try {
    r = await fetch(address, { ...options, signal: AbortSignal.timeout(seconds * 1000) });
    if (r.ok) return await r[what]();
  } catch { throw told(NO_ANSWER); }
  throw told(r.status === 404 ? "The site has been updated since you opened it. Reload the page." : "The site didn't answer. Try again in a minute.");
}
const getLock = () => get("lock.json", "json", 20, { cache: "no-cache" });
const CODE = ["app.js", "source.js", "search.js", "filters.js", "steady.js", "suggest.js"];

/** One of the encrypted files, unlocked. */
export function read(name) {
  if (!files.has(name)) files.set(name, fetchFile(name).catch((e) => { files.delete(name); throw e; }));
  return files.get(name);
}
async function fetchFile(name) {
  const at = lock.files.indexOf(name);
  const data = new Uint8Array(await get(`d/${lock.build}/${at}.bin`, "arrayBuffer", 45));
  const opened = new Blob([await decrypt(data, `${lock.build}/${name}`)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(opened).json();
}
/** The first 12 bytes are the nonce. The name is checked too, so one file can't be passed off as another. */
const decrypt = (data, name, using = key) => crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: new TextEncoder().encode(name) }, using, data.slice(12));

async function fits(candidate) {
  try { await decrypt(bytes(lock.check), "check", candidate); return true; } catch { return false; }
}
async function keyFrom(password) {
  const base = await crypto.subtle.importKey("raw", plain(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes(lock.salt), iterations: lock.rounds }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

/** Keep, find or forget the key in this browser. If the browser won't, the page just asks again next time. */
function kept(mode, act) {
  return new Promise((done) => {
    setTimeout(done, 3000); // some browsers never answer, and the password screen shouldn't wait on that
    const opening = indexedDB.open(DB, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => done(undefined);
    opening.onsuccess = () => {
      const work = opening.result.transaction(STORE, mode), asked = act(work.objectStore(STORE));
      work.oncomplete = () => { opening.result.close(); done(asked.result); };
      work.onerror = work.onabort = () => { opening.result.close(); done(undefined); };
    };
  }).catch(() => undefined);
}

function tooOld() {
  if (!globalThis.crypto?.subtle) return "This page only works over https. Check that the address starts with https.";
  try { new RegExp("(?<=a)b"); new DecompressionStream("gzip"); return null; } catch { return "This browser is too old for this page. Update it and try again. On an iPhone, that means iOS 16.4 or later."; }
}

function say(text) {
  $("wrong").textContent = text.replaceAll("'", "’");
  $("password").setAttribute("aria-invalid", String(Boolean(text) && !text.startsWith("Couldn")));
}

/** Open the page. The lock stays up until everything it needs has arrived, so there is always somewhere to say what went wrong. */
async function enter(using) {
  key = using;
  const here = new URL("./", import.meta.url);
  await Promise.all([read("players"), ...CODE.map((name) => get(new URL(name, here), "text"))]);
  document.activeElement?.blur();
  document.body.classList.remove("locked", "checking");
  scrollTo(0, 0); // a phone's keyboard pushes the password screen up, and the page would open partway down
  try { await import("./app.js"); } catch { document.body.classList.add("locked"); throw told("The page didn't load properly. Reload it to try again."); }
  $("lock").remove();
}

let busy = false;
function opening(on) {
  busy = on;
  $("enter").disabled = on;
  $("enter").textContent = on ? "Opening…" : "Open";
}
/** Try something that ends with the page open. Whatever stops it is said under the password. */
async function attempt(what) {
  opening(true); say("");
  try { await what(); } catch (e) {
    opening(false);
    say(e.told ? e.message : "Something went wrong opening the page. Reload it to try again.");
    document.body.classList.remove("checking");
  }
}

async function signIn() {
  lock ??= await getLock();
  const tried = await keyFrom($("password").value);
  if (!await fits(tried)) { $("password").select(); throw told("That password didn't work. Try again."); }
  await enter(tried);
  if (stay) await kept("readwrite", (store) => store.put(tried, "key"));
}
let stay = false;

async function resume() {
  const before = await kept("readonly", (store) => store.get("key"));
  if (!before) return;
  lock ??= await getLock();
  if (!await fits(before)) throw told("The password has changed since you last signed in. Enter the new one.");
  await enter(before);
}

async function begin() {
  $("unready").remove();
  $("show").addEventListener("click", () => {
    const hidden = $("password").type === "password";
    $("password").type = hidden ? "text" : "password";
    $("show").textContent = hidden ? "Hide" : "Show";
    $("show").setAttribute("aria-label", hidden ? "Hide the password" : "Show the password");
  });
  $("sign-out").addEventListener("click", async () => {
    await kept("readwrite", (store) => store.clear());
    location.replace("./");
  });
  $("lock").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    if (!plain($("password").value).length) { say("Enter the password first."); $("password").focus(); return; }
    stay = $("stay").checked;
    attempt(signIn);
  });
  const problem = tooOld();
  if (problem) { document.body.classList.remove("checking"); say(problem); $("enter").disabled = true; return; }
  const slow = setTimeout(() => document.body.classList.remove("checking"), 1200); // show the form if this is taking a while
  await attempt(resume);
  clearTimeout(slow);
  if (!$("lock")) return;
  opening(false);
  document.body.classList.remove("checking");
  if (matchMedia("(pointer: fine)").matches) $("password").focus();
}
if (typeof document !== "undefined") begin();
