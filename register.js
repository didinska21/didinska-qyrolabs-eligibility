#!/usr/bin/env node
/**
 * QyroLabs — $QYRO Airdrop REGISTRATION (Node.js, zero dependency)
 * =================================================================
 * Pendamping eligibility.js. Checker itu READ-ONLY; script INI yang
 * melakukan registrasi airdrop (satu-satunya penulisan ke server).
 *
 * Hasil REA bundle LIVE https://qyrolabs.space/eligibility
 * (2 Des 2026 + REA ulang 6 Des 2026 — lihat REA-FINDINGS.md):
 *
 * Registrasi di situs = POST serverFn PUBLIK tanpa auth:
 *   register  47ce1ab0de6bb548a0389b52ddf4f8f1745f0c9aa1d2861218248eb44ba77321
 *             input {address, xUsername, receiptId}
 *   receipt   017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2
 *             input {receiptId} -> objek registrasi {wallet_address, x_username, ...}
 *
 * receiptId di situs = crypto.randomUUID() yang disimpan per alamat di
 * localStorage key `qyro-airdrop-receipt:<address-lowercase>`. Di sini
 * receiptId disimpan di file state (default registrasi.json) — SIMPAN
 * FILE ITU AMAN: receiptId adalah bukti/kredensial registrasi untuk
 * dipakai saat claim dibuka ("Wallet ownership will be checked when
 * claiming opens").
 *
 * Username X dinormalisasi persis fungsi O() di bundle live:
 *   trim -> buang prefix https?://(www.)?(x|twitter).com/ -> buang @
 *   -> buang /?... sesudahnya -> wajib ^[A-Za-z0-9_]{1,15}$ -> lowercase.
 * Join Telegram + follow X di situs dilacak LOKAL (visited-link) —
 * script ini tidak bisa dan tidak berpura-pura melakukannya; yang
 * dikirim server cuma {address, xUsername, receiptId}.
 *
 * Transport sama persis seperti eligibility.js: POST
 * https://qyrolabs.space/_serverFn/<hash>, header x-tsr-serverFn: true
 * + Origin/Referer https://qyrolabs.space/ (tanpa Origin -> 403),
 * body amplop seroval {"t":...,"f":0,"m":[]}. Codec seroval di bawah
 * adalah salinan pola eligibility.js (file itu menjalankan main() saat
 * di-import, jadi tidak bisa di-import sebagai library).
 *
 * Alur per alamat: submit registrasi -> VERIFIKASI dengan memanggil
 * fungsi receipt memakai receiptId yang sama -> cocokkan
 * wallet_address (case-insensitive):
 *   cocok          -> TERCATAT
 *   tidak cocok / kosong / error dari fungsi receipt -> GAGAL_VERIF
 *   error server saat submit -> ERROR (pesan server dicatat apa adanya)
 * State ditulis ulang SETIAP alamat selesai — run terputus tidak
 * menghilangkan catatan. Rerun: alamat TERCATAT dilewati (kecuali
 * --force); ERROR/GAGAL_VERIF dicoba lagi (receiptId lama dipakai
 * ulang, sama seperti situs memakai ulang yang tersimpan).
 *
 * TIDAK ADA private key di script ini — registrasi memang tidak
 * membutuhkannya (tidak ada tanda tangan apa pun di protokolnya).
 *
 * Usage:
 *   node register.js --file hasil.txt --x didinska0610
 *   node register.js --file hasil.txt --x didinska0610 --limit 5
 *   node register.js --file hasil.txt --x didinska0610 --dry-run
 *   node register.js --file hasil.txt --x-file x.txt --tail-x <ekor> --fallback-random
 *   node register.js --receipt-only <receiptId>
 *   node register.js --selftest
 *
 * Multi-X (v1.8.0): --x-file memuat username "head" (1:1 untuk wallet
 * pertama sebanyak baris file), --tail-x satu username untuk semua
 * wallet sisanya. Username tiap alamat disimpan di state SEBELUM
 * submit dan tidak pernah diganti diam-diam (pengecualian:
 * --force + --reassign-x). --fallback-random: bila pemakaian ulang
 * username ditolak server (bukan eligibility, bukan error jaringan),
 * alamat itu + semua berikutnya beralih ke username acak generate
 * yang disimpan permanen di state (meta.fallbackRandom).
 *
 * Exit code: 0 = bersih & >=1 TERCATAT · 1 = bersih tapi 0 TERCATAT ·
 *            2 = ada ERROR/GAGAL_VERIF/INVALID / argumen / file error
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import https from "node:https";

const BASE = "https://qyrolabs.space";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

const FN = {
  register: "47ce1ab0de6bb548a0389b52ddf4f8f1745f0c9aa1d2861218248eb44ba77321",
  receipt: "017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2",
};

// ------------------------------------------------------------ tampilan (v1.10.0)
// Warna ANSI + spinner + progress bar. Warna & spinner HANYA aktif di
// terminal interaktif (TTY) dan mati otomatis bila output diarahkan ke
// file/pipe, bila NO_COLOR di-set, atau dengan --no-color — log tetap
// bersih untuk dibaca mesin.
const IS_TTY = !!process.stdout.isTTY && !process.env.NO_COLOR;
let colorEnabled = IS_TTY;
export function setColorEnabled(v) { colorEnabled = !!v; }
const paint = (code) => (s) => (colorEnabled ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const col = {
  green: paint(32), red: paint(31), yellow: paint(33), cyan: paint(36),
  magenta: paint(35), dim: paint(2), bold: paint(1),
};
export function statusBadge(status) {
  switch (status) {
    case "TERCATAT": return col.green("✔ TERCATAT");
    case "ERROR": return col.red("✖ ERROR");
    case "GAGAL_VERIF": return col.yellow("⚠ GAGAL_VERIF");
    case "DILEWATI": return col.dim("» SUDAH TERCATAT (dilewati)");
    default: return String(status);
  }
}
export function progressBar(done, total, width = 24) {
  if (!total) return "";
  const ratio = Math.min(1, Math.max(0, done / total));
  const filled = Math.round(ratio * width);
  return `[${"█".repeat(filled)}${"░".repeat(width - filled)}] ${done}/${total} (${(ratio * 100).toFixed(1)}%)`;
}
const SPIN_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export function createSpinner() {
  if (!IS_TTY) return { start() {}, stop() {}, setText() {}, clearLine() {} };
  let timer = null;
  let frame = 0;
  let current = "";
  const render = () => {
    process.stdout.write(`\r\x1b[K${col.cyan(SPIN_FRAMES[frame++ % SPIN_FRAMES.length])} ${current}`);
  };
  return {
    start(t) { if (t !== undefined) current = t; if (!timer) { render(); timer = setInterval(render, 80); if (typeof timer.unref === "function") timer.unref(); } },
    stop() { if (timer) { clearInterval(timer); timer = null; process.stdout.write("\r\x1b[K"); } },
    setText(t) { current = t; },
    clearLine() { if (timer) process.stdout.write("\r\x1b[K"); },
  };
}
export const spinner = createSpinner();

/** Jeda adaptif mode drip (aturan Bos): sesudah run GAGAL/limit ->
 *  jeda mulai 1 menit; bila jeda itu belum membuka jalan, jeda naik
 *  bertingkat (x2: 1, 2, 4, 8, ... sampai cap); begitu ada kemajuan,
 *  jeda RESET ke 1 menit seperti awal. Murni — bisa di-selftest. */
export function nextPauseMs({ gained, zeroStreak, baseMs, maxMs }) {
  if (gained > 0) return { pauseMs: baseMs, zeroStreak: 0 };
  const streak = zeroStreak + 1;
  return { pauseMs: Math.min(maxMs, baseMs * 2 ** (streak - 1)), zeroStreak: streak };
}

// ------------------------------------------------------------ seroval codec
// Salinan setia codec eligibility.js (port dari qyro_claim.py).
const SER_CONST = { 0: null, 1: null, 2: true, 3: false }; // 1 = undefined -> null

export function serEncode(value) {
  let nextId = 0;
  const enc = (v) => {
    if (v === null || v === undefined) return { t: 2, s: v === undefined ? 1 : 0 };
    if (v === true) return { t: 2, s: 2 };
    if (v === false) return { t: 2, s: 3 };
    if (typeof v === "number") return { t: 0, s: v };
    if (typeof v === "string") return { t: 1, s: v };
    if (Array.isArray(v)) {
      const i = nextId++;
      return { t: 9, i, a: v.map(enc) };
    }
    if (typeof v === "object") {
      const i = nextId++;
      const keys = Object.keys(v);
      return { t: 10, i, p: { k: keys, v: keys.map((k) => enc(v[k])) }, o: 0 };
    }
    throw new TypeError(`cannot seroval-encode ${typeof v}`);
  };
  return { t: enc(value), f: 0, m: [] };
}

export function serDecode(node) {
  if (!node || typeof node !== "object" || !("t" in node)) return node;
  const t = node.t;
  if (t === 0) {
    const s = node.s;
    return typeof s === "string" && (s.includes(".") || s.includes("e"))
      ? Number(s)
      : s;
  }
  if (t === 1) return node.s;
  if (t === 2) return SER_CONST[node.s] ?? null;
  if (t === 3) return Number(node.s);
  if (t === 5) return node.s; // Date -> ISO string
  if (t === 9) return (node.a || []).map(serDecode);
  if (t === 10 || t === 11) {
    const p = node.p || {};
    const out = {};
    (p.k || []).forEach((k, idx) => {
      out[k] = serDecode((p.v || [])[idx]);
    });
    return out;
  }
  if (t === 25) {
    const s = node.s || {};
    const msg = s.message;
    return {
      __error__:
        msg && typeof msg === "object" ? serDecode(msg) : String(msg),
    };
  }
  return node;
}

// ------------------------------------------------------------ HTTP + client
// Pola request() eligibility.js; timeout/retry diatur pemanggil
// (registrasi: 15 dtk x 2 percobaan per panggilan, pola batch checker).
async function request(url, { method = "GET", body = null, headers = {}, timeoutMs = 15000, tries = 2, proxyProvider = null } = {}) {
  let last;
  const maxTries = Math.max(1, Math.floor(tries) || 1);
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
      const proxy = proxyProvider ? proxyProvider() : null;
      if (proxy) {
        return await proxiedRequestOnce(url, { method, body, headers, timeoutMs }, proxy);
      }
      const res = await fetch(url, {
        method,
        body,
        headers: { "User-Agent": UA, ...headers },
        signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
      });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      last = e;
      if (attempt + 1 < maxTries) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw last;
}

/** Panggil serverFn POST publik (tanpa auth), kembalikan result / {__error__} / {__http__,__raw__}. */
async function callFn(hash, data, callOpts = {}) {
  const headers = {
    "x-tsr-serverFn": "true",
    Origin: BASE,
    Referer: BASE + "/",
    accept: "application/json",
    "Content-Type": "application/json",
  };
  const body = JSON.stringify(serEncode({ data: data ?? {} }));
  const { status, text } = await request(`${BASE}/_serverFn/${hash}`, {
    method: "POST",
    body,
    headers,
    timeoutMs: callOpts.timeoutMs ?? 15000,
    tries: callOpts.tries ?? 2,
    proxyProvider: callOpts.proxyProvider ?? null,
  });
  let out;
  try {
    out = serDecode(JSON.parse(text));
  } catch {
    return { __http__: status, __raw__: text.slice(0, 300) };
  }
  if (out && typeof out === "object" && "result" in out) {
    const err = out.error;
    if (err && typeof err === "object" && err.__error__) {
      return { __error__: err.__error__ };
    }
    return out.result;
  }
  return out;
}

// ------------------------------------------------------------ proxy (v1.11.0)
// fetch bawaan Node tidak bisa lewat proxy, jadi jalur proxy memakai
// https.request + agen CONNECT (terowongan TLS lewat proxy HTTP).
// Kredensial proxy TIDAK PERNAH dicetak — label hanya host:port.
export function parseProxyUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return {
      host: u.hostname,
      port: Number(u.port) || (u.protocol === "https:" ? 443 : 80),
      auth: u.username ? `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password || "")}` : null,
    };
  } catch {
    return null;
  }
}
export function proxyLabel(p) {
  return p ? `${p.host}:${p.port}` : "direct";
}
export function parseProxyFileContent(content) {
  const proxies = [];
  const errors = [];
  String(content).split(/\r?\n/).forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const p = parseProxyUrl(line);
    if (!p) errors.push({ line: idx + 1, raw: rawLine, error: "URL proxy tidak valid (bentuk: http://user:pass@host:port)" });
    else proxies.push(p);
  });
  return { proxies, errors };
}

/** Pengelola proxy: mode langsung / selalu / auto (aktif sesudah
 *  rate-limit pertama) + rotasi round-robin tiap rate-limit. */
export class ProxyManager {
  constructor({ single = null, list = [], auto = false } = {}) {
    this.list = list.length ? list : single ? [single] : [];
    this.auto = !!auto;
    this.idx = 0;
    this.active = !this.auto && this.list.length > 0;
  }
  current() {
    return this.active && this.list.length ? this.list[this.idx % this.list.length] : null;
  }
  describe() {
    if (!this.list.length) return "direct (tanpa proxy)";
    if (this.auto && !this.active) return `auto — direct dulu, ${this.list.length} proxy siap aktif sesudah rate-limit pertama`;
    return `${this.list.length} proxy, aktif: ${proxyLabel(this.current())}`;
  }
  /** Dipanggil tiap run kena rate-limit. Mengembalikan aksi yang diambil. */
  onRateLimit() {
    if (!this.list.length) return null;
    if (!this.active) {
      this.active = true;
      return { action: "AKTIF", label: proxyLabel(this.current()) };
    }
    if (this.list.length > 1) {
      this.idx = (this.idx + 1) % this.list.length;
      return { action: "ROTASI", label: proxyLabel(this.current()) };
    }
    return null;
  }
}

function createConnectAgent(proxy) {
  return new (class extends https.Agent {
    createConnection(options, cb) {
      const targetHost = options.host;
      const targetPort = options.port || 443;
      const socket = net.connect(proxy.port, proxy.host, () => {
        let req = `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\n`;
        if (proxy.auth) req += `Proxy-Authorization: Basic ${Buffer.from(proxy.auth).toString("base64")}\r\n`;
        req += "\r\n";
        socket.write(req);
      });
      let buf = Buffer.alloc(0);
      const onData = (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const idx = buf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        socket.removeListener("data", onData);
        const head = buf.slice(0, idx).toString("latin1");
        if (!/^HTTP\/1\.\d 200/.test(head)) {
          socket.destroy();
          cb(new Error(`proxy CONNECT ditolak: ${head.split("\r\n")[0]}`));
          return;
        }
        const tlsSocket = tls.connect({ socket, servername: targetHost }, () => cb(null, tlsSocket));
        tlsSocket.on("error", cb);
      };
      socket.on("data", onData);
      socket.on("error", cb);
    }
  })();
}

function proxiedRequestOnce(urlStr, { method = "GET", body = null, headers = {}, timeoutMs = 15000 } = {}, proxy) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: 443,
        path: u.pathname + u.search,
        method,
        headers: { "User-Agent": UA, ...headers },
        agent: createConnectAgent(proxy),
        timeout: Math.max(1000, timeoutMs),
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      }
    );
    req.on("timeout", () => req.destroy(new Error(`proxy request timeout ${timeoutMs}ms`)));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

// ------------------------------------------------------------ username X
// Persis fungsi O() di bundle live (6 Des 2026):
//   e.trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i,"")
//     .replace(/^@/,"").replace(/[/?].*$/,"")
//   lalu /^[A-Za-z0-9_]{1,15}$/ ? lowercase : null
export function normalizeXUsername(input) {
  if (typeof input !== "string") return null;
  const t = input
    .trim()
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?].*$/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(t) ? t.toLowerCase() : null;
}

// ------------------------------------------------------------ multi-X (v1.8.0)
// Skema Bos: N username pertama dari --x-file dipakai 1:1 untuk N wallet
// pertama (urutan file input); semua wallet sesudahnya memakai SATU
// username ekor (--tail-x). Bila server terbukti menegakkan
// 1 username = 1 wallet (pemakaian ulang username ekor DITOLAK),
// --fallback-random mengalihkan wallet itu + semua sesudahnya ke
// username acak yang di-generate per wallet (tersimpan permanen di
// state SEBELUM submit, jadi tidak pernah digambar ulang).

/** Pesan penolakan eligibility yang sudah dikenal persis dari probe live. */
export const ELIGIBILITY_REJECT_MSG = "This wallet is not eligible for the airdrop.";

/** Parse isi x-file: 1 username/baris, # komentar & baris kosong diabaikan.
 *  Mengembalikan {usernames, errors:[{line, raw, error}]} — baris invalid
 *  TIDAK dibuang diam-diam; pemanggil wajib menggagalkan run. */
export function parseXFileContent(content) {
  const usernames = [];
  const errors = [];
  const seen = new Set();
  const lines = String(content).split(/\r?\n/);
  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const u = normalizeXUsername(line);
    if (!u) {
      errors.push({ line: idx + 1, raw: rawLine, error: "username X tidak valid (harus 1-15 karakter [A-Za-z0-9_], boleh @user / URL x.com)" });
      return;
    }
    if (seen.has(u)) return; // duplikat pasca-normalisasi: dedup, urutan pertama menang
    seen.add(u);
    usernames.push(u);
  });
  return { usernames, errors };
}

/** Username rencana berdasar indeks alamat (0-based): head 1:1, lalu ekor. */
export function assignUsername(index, usernames, tailUsername) {
  if (index < usernames.length) return usernames[index];
  return tailUsername ?? null;
}

/** Generate username acak format-valid (huruf kecil/angka/underscore,
 *  12-15 char, huruf di depan), unik terhadap himpunan `taken`. */
export function generateRandomUsername(taken = new Set()) {
  const first = "abcdefghijklmnopqrstuvwxyz";
  const rest = "abcdefghijklmnopqrstuvwxyz0123456789_";
  for (let attempt = 0; attempt < 500; attempt++) {
    const len = 12 + crypto.randomInt(4); // 12..15
    let s = first[crypto.randomInt(first.length)];
    for (let i = 1; i < len; i++) s += rest[crypto.randomInt(rest.length)];
    if (!taken.has(s) && normalizeXUsername(s) === s) return s;
  }
  throw new Error("gagal men-generate username acak yang unik");
}

/** Tentukan username satu alamat. Prioritas:
 *  1. username TERSIMPAN di state (kecuali --force + --reassign-x bersama)
 *  2. username acak, bila fallback sudah aktif (source "random", username null)
 *  3. penugasan berdasar indeks (head/tail) */
export function resolveUsername(prevEntry, { force = false, reassignX = false, byIndex = null, fallbackActive = false } = {}) {
  if (prevEntry && prevEntry.xUsername && !(force && reassignX)) {
    return { username: prevEntry.xUsername, source: "state" };
  }
  if (fallbackActive) return { username: null, source: "random" };
  return { username: byIndex, source: "index" };
}

/** Keputusan picu fallback — murni. Picu HANYA bila: username ini sudah
 *  punya >=1 TERCATAT (ini pemakaian ulang) DAN kegagalannya penolakan
 *  definitif server (failKind "server") DAN pesannya BUKAN pesan
 *  eligibility yang dikenal. Timeout/jaringan/5xx/rate-limit tidak
 *  pernah memicu. */
export function shouldTriggerFallback({ usernameHasRecorded, failKind, serverMessage } = {}) {
  if (!usernameHasRecorded) return false;
  if (failKind !== "server") return false;
  if (String(serverMessage ?? "").trim() === ELIGIBILITY_REJECT_MSG) return false;
  return true;
}

/** Pola pesan rate-limit server (gangguan SEMENTARA, bukan penolakan). */
export const RATE_LIMIT_RE = /too many|rate.?limit|try again later|try later|slow down/i;

/** Klasifikasi kegagalan submit — murni, dari bentuk respons callFn.
 *  failKind: "server" (penolakan definitif) · "ratelimit" (dibatasi
 *  server, coba lagi nanti) · "network" (lemparan/5xx). */
export function classifySubmitFailure(submit) {
  if (submit && typeof submit === "object" && submit.__error__) {
    const serverMessage = String(submit.__error__);
    return {
      failKind: RATE_LIMIT_RE.test(serverMessage) ? "ratelimit" : "server",
      serverMessage,
      message: serverMessage,
    };
  }
  const status = submit?.__http__;
  const message = `submit HTTP ${status ?? "?"}: ${submit?.__raw__ ?? ""}`;
  if (typeof status === "number" && status >= 500) {
    return { failKind: "network", serverMessage: null, message };
  }
  if (RATE_LIMIT_RE.test(String(submit?.__raw__ ?? ""))) {
    return { failKind: "ratelimit", serverMessage: message, message };
  }
  return { failKind: "server", serverMessage: message, message };
}

// ------------------------------------------------------------ username generate (v1.9.0)
// Username lanjutan pola <prefix> + angka / 1 kata bebas / kata+angka,
// dipakai mode --drip sesudah username ekor mencapai limitnya.
export const GEN_WORDS = ["qyro", "labs", "moon", "star", "nova", "base", "koin", "cuan", "gas", "pro", "max", "alfa", "beta", "zeta", "orbit", "web3", "defi", "bos", "x", "sky", "fox", "neo", "rex", "leo", "ara", "nia", "rio", "ken", "zen"];

/** Satu username generate dari prefix: format-valid, <=15 char, unik thd `taken`. */
export function genPatternUsername(prefix, taken = new Set()) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const pick = Math.random();
    let cand;
    if (pick < 0.4) cand = prefix + String(10 + Math.floor(Math.random() * 989));
    else if (pick < 0.75) cand = prefix + GEN_WORDS[Math.floor(Math.random() * GEN_WORDS.length)];
    else cand = prefix + GEN_WORDS[Math.floor(Math.random() * GEN_WORDS.length)] + Math.floor(Math.random() * 10);
    if (cand.length > 15) continue;
    if (taken.has(cand)) continue;
    if (normalizeXUsername(cand) !== cand) continue;
    return cand;
  }
  throw new Error(`gagal men-generate username unik dari prefix "${prefix}"`);
}

/** Alihkan entri ERROR ber-username `fromUsername` ke username generate
 *  (blok `perUser` alamat per username). Entri TERCATAT & username lain
 *  TIDAK disentuh. Mengembalikan {dialihkan, usernames:[...]}. */
export function reassignErrorsToGenerated(state, fromUsername, prefix, perUser = 15) {
  const errs = Object.values(state.entries).filter((e) => e && e.status === "ERROR" && e.xUsername === fromUsername);
  const taken = new Set(Object.values(state.entries).map((e) => e && e.xUsername).filter(Boolean));
  const usernames = [];
  errs.forEach((e, i) => {
    const block = Math.floor(i / Math.max(1, perUser));
    while (usernames.length <= block) {
      const u = genPatternUsername(prefix, taken);
      taken.add(u);
      usernames.push(u);
    }
    e.xUsername = usernames[block];
  });
  return { dialihkan: errs.length, usernames };
}

// ------------------------------------------------------------ parser file input
// Menerima: (1) hasil.txt checker v1.5+ "total | address | base | qyro"
// (+ baris headernya), (2) CSV hasil checker (header
// total_allocation,address,...), (3) daftar alamat polos 1/baris
// (label & komentar # boleh). Urutan file DIPERTAHANKAN persis —
// hasil.txt sudah terurut alokasi terbesar dulu, jangan diacak.
// Dedup case-insensitive; baris rusak = INVALID tercatat, tidak crash.
export const ADDRESS_RE = /0x[0-9a-fA-F]{40}/;
const isEvmAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s.trim());

function parseCsvLine(line) {
  const cells = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { cells.push(cur); cur = ""; }
    else cur += ch;
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function toNumberOrNull(v) {
  if (v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

export function parseRegisterContent(content) {
  const lines = String(content).split(/\r?\n/);
  const raw = [];
  let csvHeader = null; // {addrIdx, totalIdx}
  for (const lineRaw of lines) {
    const line = lineRaw.trim();
    if (!line) continue;
    if (line.startsWith("#")) continue;
    // Header CSV checker
    if (/^total_allocation\s*,/i.test(line) || (csvHeader === null && /^[^0x]*address/i.test(line) && line.includes(",") && !ADDRESS_RE.test(line))) {
      const cells = parseCsvLine(line).map((c) => c.toLowerCase());
      const addrIdx = cells.findIndex((c) => /address|wallet|evm/.test(c));
      const totalIdx = cells.findIndex((c) => /total/.test(c));
      csvHeader = { addrIdx: addrIdx >= 0 ? addrIdx : 1, totalIdx };
      continue;
    }
    // Header tabel hasil.txt checker: "total allocation | address | ..."
    if (line.includes("|") && !ADDRESS_RE.test(line) && /total allocation/i.test(line)) continue;
    const m = line.match(ADDRESS_RE);
    if (!m) {
      raw.push({ address: null, total: null, raw: line });
      continue;
    }
    const address = m[0];
    let total = null;
    if (csvHeader) {
      const cells = parseCsvLine(line);
      if (csvHeader.totalIdx >= 0) total = toNumberOrNull(cells[csvHeader.totalIdx]);
    } else if (line.includes("|")) {
      const cells = line.split("|").map((c) => c.trim());
      total = toNumberOrNull(cells[0]);
    } else {
      // daftar polos: angka polos di awal baris (sebelum alamat) dianggap total
      const before = line.slice(0, line.indexOf(address)).trim();
      if (/^[\d.,]+$/.test(before)) total = toNumberOrNull(before);
    }
    raw.push({ address, total, raw: line });
  }
  const seen = new Map();
  const entries = [];
  const invalid = [];
  let duplicates = 0;
  for (const item of raw) {
    if (!item.address || !isEvmAddress(item.address)) {
      invalid.push({ raw: item.raw, error: "tidak ada alamat EVM valid (0x + 40 hex)" });
      continue;
    }
    const key = item.address.toLowerCase();
    if (seen.has(key)) { duplicates++; continue; }
    seen.set(key, true);
    entries.push({ address: item.address, total: item.total ?? null });
  }
  return { entries, invalid, duplicates };
}

// ------------------------------------------------------------ state file
// registrasi.json: {version, updatedAt, entries: {<addr-lowercase>: {...}}}
export function loadState(stateFile) {
  try {
    if (fs.existsSync(stateFile)) {
      const data = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      if (data && typeof data === "object" && data.entries && typeof data.entries === "object") {
        return data;
      }
    }
  } catch (e) {
    console.error(`Peringatan: state ${stateFile} tidak terbaca (${e.message}) — mulai dari kosong.`);
  }
  return { version: 1, updatedAt: null, entries: {} };
}

export function saveState(stateFile, state) {
  state.updatedAt = new Date().toISOString();
  const tmp = `${stateFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n");
  fs.renameSync(tmp, stateFile);
  try { fs.chmodSync(stateFile, 0o600); } catch { /* abaikan */ }
}

/** Alamat dilewati bila sudah TERCATAT (kecuali --force). */
export function shouldSkip(stateEntry, force) {
  return !force && !!stateEntry && stateEntry.status === "TERCATAT";
}

function shortJson(v, max = 400) {
  try {
    const s = JSON.stringify(v);
    return s.length > max ? s.slice(0, max) + "…" : s;
  } catch {
    return String(v);
  }
}

// ------------------------------------------------------------ satu alamat
async function registerOne(address, xUsername, prevEntry, callOpts) {
  // receiptId: pakai ulang yang lama bila ada (persis perilaku situs),
  // kalau belum ada buat UUID v4 baru.
  const receiptId =
    prevEntry && typeof prevEntry.receiptId === "string" && prevEntry.receiptId
      ? prevEntry.receiptId
      : crypto.randomUUID();
  const base = {
    address,
    xUsername,
    receiptId,
    total: prevEntry && prevEntry.total !== undefined ? prevEntry.total : undefined,
    at: new Date().toISOString(),
  };
  // 1) submit registrasi
  let submit;
  try {
    submit = await callFn(FN.register, { address, xUsername, receiptId }, callOpts);
  } catch (e) {
    return { ...base, status: "ERROR", failKind: "network", serverMessage: null, message: `submit gagal jaringan: ${e?.message || e}` };
  }
  if (!submit || typeof submit !== "object" || submit.__error__ || submit.__http__) {
    const { failKind, serverMessage, message: msg } = classifySubmitFailure(submit);
    return { ...base, status: "ERROR", failKind, serverMessage, message: msg, submitResponse: shortJson(submit) };
  }
  // 2) verifikasi lewat fungsi receipt
  let receipt;
  try {
    receipt = await callFn(FN.receipt, { receiptId }, callOpts);
  } catch (e) {
    return { ...base, status: "GAGAL_VERIF", message: `receipt gagal jaringan: ${e?.message || e}`, submitResponse: shortJson(submit) };
  }
  if (
    receipt &&
    typeof receipt === "object" &&
    !receipt.__error__ &&
    typeof receipt.wallet_address === "string" &&
    receipt.wallet_address.toLowerCase() === address.toLowerCase()
  ) {
    return {
      ...base,
      status: "TERCATAT",
      message: "",
      submitResponse: shortJson(submit),
      receiptResponse: shortJson(receipt),
    };
  }
  const msg = receipt?.__error__
    ? `receipt error: ${String(receipt.__error__)}`
    : `receipt tidak cocok/kosong: ${shortJson(receipt, 200)}`;
  return { ...base, status: "GAGAL_VERIF", message: msg, submitResponse: shortJson(submit), receiptResponse: shortJson(receipt) };
}

// ------------------------------------------------------------ batch
async function runBatch(entries, parsed, opts) {
  const { usernames, tailUsername, limit, concurrency, stateFile, dryRun, force, reassignX, fallbackRandom, showProgress, proxyManager = null } = opts;
  const state = loadState(stateFile);
  if (!state.meta || typeof state.meta !== "object") state.meta = {};
  const todoAll = limit > 0 ? entries.slice(0, limit) : entries;
  const total = todoAll.length;
  const conc = Math.min(5, Math.max(1, Math.floor(concurrency) || 2));
  const callOpts = { timeoutMs: 15000, tries: 2, proxyProvider: () => (proxyManager ? proxyManager.current() : null) };

  const counts = { tercatat: 0, gagalVerif: 0, error: 0, dilewati: 0, dry: 0 };
  const outcomes = []; // {address, username, status} untuk rincian per username
  const logProgress = (...a) => { spinner.clearLine(); console.log(...a); };
  const fallbackWasActive = !!state.meta.fallbackRandom;
  let fallbackTriggeredThisRun = false;
  let stopForRateLimit = false;

  const usedUsernames = () => {
    const s = new Set([...usernames, ...(tailUsername ? [tailUsername] : [])]);
    for (const e of Object.values(state.entries)) if (e && e.xUsername) s.add(e.xUsername);
    return s;
  };
  const usernameHasRecorded = (u) =>
    Object.values(state.entries).some((e) => e && e.xUsername === u && e.status === "TERCATAT");

  if (showProgress) {
    let opener = dryRun
      ? `DRY-RUN: menampilkan ${total} alamat yang AKAN didaftarkan (tanpa mengirim apa pun)...`
      : `Mendaftarkan ${total} alamat...`;
    const extras = [];
    if (parsed.duplicates) extras.push(`${parsed.duplicates} duplikat dilewati`);
    if (parsed.invalid.length) extras.push(`${parsed.invalid.length} baris invalid`);
    if (extras.length) opener += ` (${extras.join(", ")})`;
    logProgress(opener);
    const modeLine = usernames.length > 1 || tailUsername !== usernames[0]
      ? `Username X: ${usernames.length} head (${usernames.map((u) => "@" + u).join(", ")}) · ekor @${tailUsername}`
      : `Username X: @${usernames[0]}`;
    logProgress(col.dim(`${modeLine} · state: ${stateFile}${force ? " · --force" : ""}${reassignX ? " · --reassign-x" : ""}${fallbackRandom ? " · --fallback-random" : ""}`));
    if (proxyManager) logProgress(col.dim(`Proxy: ${proxyManager.describe()}`));
    if (fallbackWasActive) {
      logProgress(`CATATAN: fallback acak SUDAH aktif dari run sebelumnya (pemicu: ${state.meta.fallbackRandom.address} — "${state.meta.fallbackRandom.serverMessage}"). Alamat baru memakai username acak.`);
    }
  }

  let completed = 0;
  let inFlight = 0;
  let lastProgressAt = Date.now();
  let heartbeat = null;
  if (showProgress && total > 0 && !dryRun) {
    heartbeat = setInterval(() => {
      if (completed >= total) return;
      if (Date.now() - lastProgressAt >= 10000) {
        logProgress(`... masih jalan: ${completed}/${total} selesai, ${inFlight} sedang diproses`);
        lastProgressAt = Date.now();
      }
    }, 5000);
    if (typeof heartbeat.unref === "function") heartbeat.unref();
  }

  let nextIdx = 0;
  async function worker() {
    while (true) {
      if (stopForRateLimit) break;
      const i = nextIdx++;
      if (i >= todoAll.length) break;
      const entry = todoAll[i];
      const key = entry.address.toLowerCase();
      const prev = state.entries[key];
      inFlight++;
      try {
        const byIndex = assignUsername(i, usernames, tailUsername);
        const resolved = resolveUsername(prev, {
          force,
          reassignX,
          byIndex,
          fallbackActive: !!state.meta.fallbackRandom,
        });
        let username = resolved.username;
        if (resolved.source === "random") {
          username = generateRandomUsername(usedUsernames());
        }
        if (dryRun) {
          const rid = prev?.receiptId || "<uuid-baru-saat-run-asli>";
          const shown = resolved.source === "random" ? "<acak-generate-saat-run-asli>" : username;
          console.log(`[${i + 1}/${total}] DRY-RUN ${entry.address} — akan POST register {address, xUsername:"${shown}", receiptId:${rid}}${entry.total !== null ? ` · total ${entry.total}` : ""}`);
          counts.dry++;
          completed++;
          lastProgressAt = Date.now();
          continue;
        }
        if (shouldSkip(prev, force)) {
          counts.dilewati++;
          outcomes.push({ address: entry.address, username: prev.xUsername || username, status: "DILEWATI" });
          completed++;
          lastProgressAt = Date.now();
          if (showProgress) logProgress(`[${completed}/${total}] ${entry.address} @${prev.xUsername || username} — ${statusBadge("DILEWATI")}`);
          continue;
        }
        // Username (dan receiptId) WAJIB tersimpan di state SEBELUM submit
        // pertama — acakan/penugasan tidak pernah digambar ulang di rerun.
        const receiptId = prev?.receiptId || crypto.randomUUID();
        const preEntry = {
          ...(prev || {}),
          address: entry.address,
          xUsername: username,
          receiptId,
          total: entry.total ?? prev?.total ?? undefined,
          status: prev?.status || "PENDING",
          at: new Date().toISOString(),
        };
        if (preEntry.total === undefined) delete preEntry.total;
        state.entries[key] = preEntry;
        saveState(stateFile, state);

        let res = await registerOne(entry.address, username, preEntry, callOpts);

        // ---- picu fallback acak (sekali per run; meta membuatnya permanen)
        if (
          fallbackRandom &&
          !state.meta.fallbackRandom &&
          res.status === "ERROR" &&
          shouldTriggerFallback({
            usernameHasRecorded: usernameHasRecorded(username),
            failKind: res.failKind,
            serverMessage: res.serverMessage,
          })
        ) {
          state.meta.fallbackRandom = {
            triggeredAt: new Date().toISOString(),
            address: entry.address,
            serverMessage: res.serverMessage,
            previousUsername: username,
          };
          fallbackTriggeredThisRun = true;
          saveState(stateFile, state);
          logProgress(col.magenta(`!! FALLBACK ACAK AKTIF — pemakaian ulang @${username} ditolak server di alamat ${entry.address}: "${res.serverMessage}". Alamat ini dan semua alamat berikutnya memakai username acak generate.`));
          const randomName = generateRandomUsername(usedUsernames());
          const preEntry2 = { ...preEntry, xUsername: randomName };
          state.entries[key] = preEntry2;
          saveState(stateFile, state);
          res = await registerOne(entry.address, randomName, preEntry2, callOpts);
          username = randomName;
        }

        if (entry.total !== null && entry.total !== undefined) res.total = entry.total;
        else if (res.total === undefined) delete res.total;
        // jangan simpan field internal keputusan fallback mentah-mentah berlebih
        const { failKind, serverMessage, ...resClean } = res;
        state.entries[key] = resClean;
        saveState(stateFile, state); // tulis SETIAP alamat selesai
        if (res.status === "TERCATAT") counts.tercatat++;
        else if (res.status === "GAGAL_VERIF") counts.gagalVerif++;
        else counts.error++;
        outcomes.push({ address: entry.address, username: resClean.xUsername || username, status: res.status });
        completed++;
        lastProgressAt = Date.now();
        if (showProgress) {
          const extra = res.status === "TERCATAT" ? "" : ` — ${res.message}`;
          logProgress(`[${completed}/${total}] ${entry.address} @${resClean.xUsername || username} — ${statusBadge(res.status)}${extra}`);
          spinner.setText(`memproses ${completed}/${total}...`);
        }
        if (res.failKind === "ratelimit" && !stopForRateLimit) {
          stopForRateLimit = true;
          logProgress(col.yellow(`!! SERVER MEMBATASI (rate-limit): "${res.message}" — run DIHENTIKAN DINI supaya sisa alamat tidak ikut terbakar sebagai ERROR. Jalankan lagi nanti; yang belum dicoba tidak tersentuh sama sekali.`));
          if (proxyManager) {
            const act = proxyManager.onRateLimit();
            if (act) logProgress(col.cyan(`⇄ Proxy ${act.action}: sekarang lewat ${act.label} (kredensial tidak ditampilkan).`));
          }
        }
      } finally {
        inFlight--;
      }
      if (nextIdx < todoAll.length) await new Promise((r) => setTimeout(r, 150));
    }
  }
  if (showProgress && !dryRun && total > 0) spinner.start(`memproses 0/${total}...`);
  try {
    await Promise.all(Array.from({ length: Math.min(conc, todoAll.length || 1) }, () => worker()));
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    spinner.stop();
  }

  console.log("");
  if (parsed.invalid.length) {
    console.log(`Baris INVALID (tidak diproses):`);
    for (const inv of parsed.invalid) console.log(`  ${inv.raw} — ${inv.error}`);
  }
  if (dryRun) {
    console.log(`RINGKASAN DRY-RUN: ${counts.dry} alamat akan didaftarkan · ${parsed.invalid.length} INVALID · tidak ada yang dikirim ke server, state tidak diubah.`);
    return { code: parsed.invalid.length ? 2 : 0, tercatatNow: 0, stoppedRateLimit: false, completed, total };
  }
  console.log(col.bold(`RINGKASAN: diproses ${total} · TERCATAT ${counts.tercatat} · SUDAH TERCATAT (dilewati) ${counts.dilewati} · GAGAL_VERIF ${counts.gagalVerif} · ERROR ${counts.error} · INVALID ${parsed.invalid.length}${total - completed > 0 ? ` · BELUM DICOBA ${total - completed} (run berhenti dini — rate-limit)` : ""}`));
  {
    const tercatatDiState = Object.values(state.entries).filter((e) => e && e.status === "TERCATAT").length;
    const totalDiState = Object.keys(state.entries).length;
    console.log(`Total tercatat di state: ${col.green(progressBar(tercatatDiState, Math.max(totalDiState, total)))}`);
  }
  // rincian per username
  const perUser = new Map();
  for (const o of outcomes) {
    const u = o.username || "?";
    if (!perUser.has(u)) perUser.set(u, { tercatat: 0, dilewati: 0, gagal: 0 });
    const rec = perUser.get(u);
    if (o.status === "TERCATAT") rec.tercatat++;
    else if (o.status === "DILEWATI") rec.dilewati++;
    else rec.gagal++;
  }
  if (perUser.size) {
    console.log(`Rincian per username X:`);
    for (const [u, rec] of perUser) {
      console.log(`  @${u}: TERCATAT ${rec.tercatat} · dilewati ${rec.dilewati} · gagal ${rec.gagal}`);
    }
  }
  if (state.meta.fallbackRandom) {
    const acak = outcomes.filter((o) => o.username && !usernames.includes(o.username) && o.username !== tailUsername).length;
    console.log(`FALLBACK ACAK: ${fallbackTriggeredThisRun ? "baru terpicu di run ini" : "sudah aktif dari run sebelumnya"} — pemicu ${state.meta.fallbackRandom.address}: "${state.meta.fallbackRandom.serverMessage}" · ${acak} alamat run ini memakai username acak.`);
  }
  console.log(`State tersimpan: ${path.resolve(stateFile)} — SIMPAN FILE INI AMAN (receiptId = bukti registrasi untuk claim nanti).`);
  const gagal = counts.gagalVerif + counts.error + parsed.invalid.length;
  let code;
  if (gagal > 0) code = 2;
  else if (counts.tercatat + counts.dilewati >= 1) code = 0;
  else code = 1;
  return { code, tercatatNow: counts.tercatat, stoppedRateLimit: stopForRateLimit, completed, total };
}

// ------------------------------------------------------------ selftest
function selftest() {
  // normalisasi username X (fungsi O() bundle)
  console.assert(normalizeXUsername("@Didinska0610") === "didinska0610");
  console.assert(normalizeXUsername("didinska0610") === "didinska0610");
  console.assert(normalizeXUsername("https://x.com/Didinska0610") === "didinska0610");
  console.assert(normalizeXUsername("https://www.twitter.com/Foo_Bar/") === "foo_bar");
  console.assert(normalizeXUsername("https://x.com/Foo_Bar?ref=1") === "foo_bar");
  console.assert(normalizeXUsername("  @Some_User9  ") === "some_user9");
  console.assert(normalizeXUsername("bad name") === null);
  console.assert(normalizeXUsername("bad-name") === null);
  console.assert(normalizeXUsername("") === null);
  console.assert(normalizeXUsername("a".repeat(16)) === null);
  console.assert(normalizeXUsername(null) === null);
  // UUID v4
  const u = crypto.randomUUID();
  console.assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u), u);
  // parser: hasil.txt checker (pipe + header)
  const A1 = "0x1111111111111111111111111111111111111111";
  const A2 = "0x000000000000000000000000000000000000dEaD";
  const A2low = "0x000000000000000000000000000000000000dead";
  const A3 = "0x2222222222222222222222222222222222222222";
  const txt = [
    "total allocation | address | base elig/tidak | qyro elig/tidak",
    `1250 | ${A2} | ELIG | ELIG`,
    `74 | ${A3} | TIDAK | ELIG`,
    `0 | ${A1} | TIDAK | TIDAK`,
  ].join("\n");
  const p1 = parseRegisterContent(txt);
  console.assert(p1.entries.length === 3 && p1.invalid.length === 0, p1);
  console.assert(p1.entries[0].address === A2 && p1.entries[0].total === 1250, p1); // urutan file dipertahankan
  console.assert(p1.entries[1].total === 74 && p1.entries[2].total === 0, p1);
  // parser: CSV checker
  const csv = [
    "total_allocation,address,base_elig,qyro_elig,label,error",
    `1250,${A2},ELIG,ELIG,,`,
    `74,${A3},TIDAK,ELIG,,`,
  ].join("\n");
  const p2 = parseRegisterContent(csv);
  console.assert(p2.entries.length === 2 && p2.entries[0].total === 1250 && p2.entries[1].address === A3, p2);
  // parser: daftar polos + label + komentar + dedup + invalid
  const plain = [
    "# komentar",
    "",
    A1,
    `utama, ${A2}`,
    `${A2low} # duplikat beda case`,
    "baris-rusak",
    A1,
  ].join("\n");
  const p3 = parseRegisterContent(plain);
  console.assert(p3.entries.length === 2 && p3.entries[0].address === A1 && p3.entries[1].address === A2, p3);
  console.assert(p3.duplicates === 2 && p3.invalid.length === 1, p3);
  console.assert(p3.entries[0].total === null, p3);
  // logika skip state
  console.assert(shouldSkip({ status: "TERCATAT" }, false) === true);
  console.assert(shouldSkip({ status: "TERCATAT" }, true) === false);
  console.assert(shouldSkip({ status: "ERROR" }, false) === false);
  console.assert(shouldSkip({ status: "GAGAL_VERIF" }, false) === false);
  console.assert(shouldSkip(null, false) === false);
  // state roundtrip di memori (tanpa file): struktur loadState default
  const st = loadState(path.join("/tmp", `qyro-reg-selftest-nonexistent-${Date.now()}.json`));
  console.assert(st.version === 1 && Object.keys(st.entries).length === 0, st);
  // codec seroval roundtrip untuk payload registrasi
  const wire = JSON.stringify(serEncode({ data: { address: A1, xUsername: "didinska0610", receiptId: u } }));
  const back = serDecode(JSON.parse(wire).t);
  console.assert(back.data.address === A1 && back.data.xUsername === "didinska0610" && back.data.receiptId === u, back);
  // ---- multi-X (v1.8.0): parser x-file
  const xf = parseXFileContent(["# daftar X", "", "@Head_A", "head_b", "https://x.com/Head_C/", "head_a", "  "].join("\n"));
  console.assert(xf.errors.length === 0 && xf.usernames.join(",") === "head_a,head_b,head_c", xf);
  const xfBad = parseXFileContent(["ok_user", "bad name!", "juga_ok_1"].join("\n"));
  console.assert(xfBad.usernames.join(",") === "ok_user,juga_ok_1" && xfBad.errors.length === 1 && xfBad.errors[0].line === 2, xfBad);
  // penugasan head/tail: 3 head atas 6 alamat -> 0,1,2 head; 3,4,5 tail
  const pool = ["head_a", "head_b", "head_c"];
  const assigned = [0, 1, 2, 3, 4, 5].map((i) => assignUsername(i, pool, "tail_x"));
  console.assert(assigned.join(",") === "head_a,head_b,head_c,tail_x,tail_x,tail_x", assigned);
  console.assert(assignUsername(5, pool, null) === null);
  // resolveUsername: state menang; force saja tidak mengganti; force+reassign mengganti; fallback aktif -> random
  console.assert(resolveUsername({ xUsername: "tersimpan" }, { byIndex: "head_a" }).username === "tersimpan");
  console.assert(resolveUsername({ xUsername: "tersimpan" }, { force: true, byIndex: "head_a" }).username === "tersimpan");
  console.assert(resolveUsername({ xUsername: "tersimpan" }, { force: true, reassignX: true, byIndex: "head_a" }).username === "head_a");
  const rz = resolveUsername(null, { byIndex: "tail_x", fallbackActive: true });
  console.assert(rz.source === "random" && rz.username === null, rz);
  console.assert(resolveUsername(null, { byIndex: "tail_x" }).username === "tail_x");
  // keputusan picu fallback (murni)
  console.assert(shouldTriggerFallback({ usernameHasRecorded: true, failKind: "server", serverMessage: "X username already used" }) === true);
  console.assert(shouldTriggerFallback({ usernameHasRecorded: true, failKind: "server", serverMessage: ELIGIBILITY_REJECT_MSG }) === false);
  console.assert(shouldTriggerFallback({ usernameHasRecorded: true, failKind: "network", serverMessage: null }) === false);
  console.assert(shouldTriggerFallback({ usernameHasRecorded: false, failKind: "server", serverMessage: "apapun" }) === false);
  // klasifikasi kegagalan submit: rate-limit BUKAN penolakan (kasus live 6 Des:
  // "Too many registrations" sempat memicu fallback secara keliru di v1.8.0)
  console.assert(classifySubmitFailure({ __error__: "Too many registrations. Please try later." }).failKind === "ratelimit");
  console.assert(classifySubmitFailure({ __error__: ELIGIBILITY_REJECT_MSG }).failKind === "server");
  console.assert(classifySubmitFailure({ __error__: "X username already used" }).failKind === "server");
  console.assert(classifySubmitFailure({ __http__: 503, __raw__: "upstream error" }).failKind === "network");
  console.assert(classifySubmitFailure({ __http__: 429, __raw__: "Too Many Requests" }).failKind === "ratelimit");
  console.assert(shouldTriggerFallback({ usernameHasRecorded: true, failKind: classifySubmitFailure({ __error__: "Too many registrations. Please try later." }).failKind, serverMessage: "Too many registrations. Please try later." }) === false);
  // username generate pola prefix (v1.9.0): format valid + unik 100x
  const takenP = new Set(["didinska", "didinskaqyro"]);
  const genP = new Set();
  for (let k = 0; k < 100; k++) {
    const g = genPatternUsername("didinska", new Set([...takenP, ...genP]));
    console.assert(g.startsWith("didinska") && g.length <= 15 && normalizeXUsername(g) === g, g);
    genP.add(g);
  }
  console.assert(genP.size === 100);
  // reassignErrorsToGenerated: hanya ERROR ber-username ekor yang dialihkan, per blok
  const fakeState = { version: 1, entries: {
    a: { address: "a", xUsername: "ekor_x", status: "ERROR" },
    b: { address: "b", xUsername: "ekor_x", status: "ERROR" },
    c: { address: "c", xUsername: "ekor_x", status: "ERROR" },
    d: { address: "d", xUsername: "ekor_x", status: "TERCATAT" },
    e: { address: "e", xUsername: "head_a", status: "ERROR" },
  } };
  const rr = reassignErrorsToGenerated(fakeState, "ekor_x", "didinska", 2);
  console.assert(rr.dialihkan === 3 && rr.usernames.length === 2, rr);
  console.assert(fakeState.entries.a.xUsername === rr.usernames[0] && fakeState.entries.b.xUsername === rr.usernames[0] && fakeState.entries.c.xUsername === rr.usernames[1], fakeState);
  console.assert(fakeState.entries.d.xUsername === "ekor_x" && fakeState.entries.e.xUsername === "head_a", fakeState);
  // jeda adaptif drip (v1.10.0): 1 -> 2 -> 4 -> 8 -> cap; kemajuan = reset
  const M = 60000;
  let np = nextPauseMs({ gained: 0, zeroStreak: 0, baseMs: M, maxMs: 30 * M });
  console.assert(np.pauseMs === 1 * M && np.zeroStreak === 1, np);
  np = nextPauseMs({ gained: 0, zeroStreak: np.zeroStreak, baseMs: M, maxMs: 30 * M });
  console.assert(np.pauseMs === 2 * M && np.zeroStreak === 2, np);
  np = nextPauseMs({ gained: 0, zeroStreak: np.zeroStreak, baseMs: M, maxMs: 30 * M });
  console.assert(np.pauseMs === 4 * M, np);
  np = nextPauseMs({ gained: 0, zeroStreak: 10, baseMs: M, maxMs: 30 * M });
  console.assert(np.pauseMs === 30 * M, np); // cap
  np = nextPauseMs({ gained: 7, zeroStreak: np.zeroStreak, baseMs: M, maxMs: 30 * M });
  console.assert(np.pauseMs === 1 * M && np.zeroStreak === 0, np); // reset
  // progress bar + badge (tanpa warna di selftest — string polos tetap terbaca)
  console.assert(progressBar(0, 100).includes("0/100 (0.0%)"), progressBar(0, 100));
  console.assert(progressBar(50, 100).includes("50/100 (50.0%)") && progressBar(100, 100).includes("█"), progressBar(50, 100));
  console.assert(statusBadge("TERCATAT").includes("TERCATAT") && statusBadge("ERROR").includes("ERROR"));
  // proxy (v1.11.0): parser + label tanpa kredensial + rotasi/auto
  const px = parseProxyUrl("http://user:secretpass@proxy.example.com:8080");
  console.assert(px && px.host === "proxy.example.com" && px.port === 8080 && px.auth === "user:secretpass", px);
  console.assert(proxyLabel(px) === "proxy.example.com:8080" && !proxyLabel(px).includes("secretpass"));
  console.assert(parseProxyUrl("http://1.2.3.4:3128").auth === null);
  console.assert(parseProxyUrl("socks5://1.2.3.4:1080") === null && parseProxyUrl("bukan-url") === null && parseProxyUrl("") === null);
  const pf = parseProxyFileContent(["# daftar", "http://a.example:1000", "", "rusak total", "http://b.example:2000"].join("\n"));
  console.assert(pf.proxies.length === 2 && pf.errors.length === 1 && pf.errors[0].line === 4, pf);
  const pm = new ProxyManager({ list: pf.proxies, auto: false });
  console.assert(pm.current().host === "a.example");
  console.assert(pm.onRateLimit().action === "ROTASI" && pm.current().host === "b.example");
  console.assert(pm.onRateLimit().action === "ROTASI" && pm.current().host === "a.example"); // muter balik
  const pmAuto = new ProxyManager({ list: pf.proxies, auto: true });
  console.assert(pmAuto.current() === null); // direct dulu
  console.assert(pmAuto.onRateLimit().action === "AKTIF" && pmAuto.current().host === "a.example");
  const pmSingle = new ProxyManager({ single: px, auto: false });
  console.assert(pmSingle.current().host === "proxy.example.com" && pmSingle.onRateLimit() === null);
  // generator username acak: format valid + unik 100x
  const taken = new Set(pool);
  const gen = new Set();
  for (let k = 0; k < 100; k++) {
    const g = generateRandomUsername(new Set([...taken, ...gen]));
    console.assert(/^[a-z][a-z0-9_]{11,14}$/.test(g) && normalizeXUsername(g) === g, g);
    gen.add(g);
  }
  console.assert(gen.size === 100);
  console.log("SELFTEST OK — normalisasi username X (O()) + UUID v4 + parser 3 format (hasil.txt/CSV/polos, dedup, invalid, urutan dipertahankan) + logika skip state + codec seroval + multi-X (x-file, head/tail, resolve, picu fallback, generator acak) ✔");
  return 0;
}

// ------------------------------------------------------------ main
function usage() {
  console.log(`QyroLabs $QYRO Airdrop Registration

Pakai:
  node register.js --file hasil.txt --x <usernameX> [--limit n] [--concurrency n] [--state registrasi.json] [--dry-run] [--force] [--no-progress]
  node register.js --file hasil.txt --x-file x.txt --tail-x <usernameEkor> [--fallback-random] [--limit n] [--state registrasi.json] [--dry-run] [--force] [--reassign-x]
  node register.js --receipt-only <receiptId>
  node register.js --selftest

--file <path>     File alamat: hasil.txt checker (total | address | ...),
                  CSV checker (total_allocation,address,...), atau daftar
                  alamat polos 1/baris. Urutan file dipertahankan
                  (hasil.txt = alokasi terbesar dulu).
--x <username>    Satu username X untuk SEMUA alamat. Boleh @user, user,
                  atau URL x.com/twitter.com — dinormalisasi persis situs.
--x-file <file>   Daftar username X "head": 1/baris (# komentar boleh).
                  Wallet ke-1..N memakai username ke-1..N (1:1, urutan
                  file). Wajib digabung --tail-x.
--tail-x <user>   Username ekor: semua wallet sesudah N memakai username
                  ini terus.
--fallback-random Hanya bersama --x-file/--tail-x. Bila pemakaian ulang
                  username DITOLAK server (bukti 1 username = 1 wallet),
                  wallet itu + semua sesudahnya memakai username ACAK
                  generate per wallet (tersimpan permanen di state).
                  Penolakan eligibility / error jaringan TIDAK memicu.
--reassign-x      Bersama --force: alamat yang diproses ulang boleh
                  ganti username mengikuti penugasan run ini. Tanpa ini,
                  username tersimpan di state tidak pernah diganti.
--drip            Mode tetesan: ulangi batch otomatis dengan jeda
                  ADAPTIF sampai semua alamat TERCATAT (Ctrl-C aman,
                  jalankan lagi untuk melanjutkan). Aturannya: sesudah
                  run yang kena limit/gagal -> jeda 1 menit; bila masih
                  gagal, jeda naik bertingkat x2 (1, 2, 4, 8, ... maks
                  --pause-max-min, default 30); begitu ada kemajuan,
                  jeda RESET ke 1 menit seperti awal. --pause-min
                  mengubah menit awal (default 1). --drip-until <ISO>
                  = tenggat berhenti. Selama jeda ada animasi hitung
                  mundur di terminal.
--no-color        Matikan warna & penanda warna (otomatis mati juga
                  bila output diarahkan ke file/pipe atau NO_COLOR).
--proxy <url>     Lewat proxy HTTP: http://user:pass@host:port (atau
                  env QYRO_PROXY). Cocok untuk gateway rotating (satu
                  URL, IP berganti di sisi penyedia).
--proxy-file <f>  Daftar proxy 1/baris (# komentar boleh) — dipakai
                  round-robin, ROTASI ke proxy berikutnya tiap run
                  kena rate-limit. File ini berisi kredensial:
                  sudah masuk .gitignore, jangan di-commit.
--proxy-auto      Direct dulu; proxy baru AKTIF sesudah rate-limit
                  pertama (hemat kuota proxy). Butuh --proxy/--proxy-file.
--no-proxy        Paksa direct, abaikan --proxy & env.
--gen-prefix <p>  Bersama --drip + --tail-x: sesudah username ekor
                  mencapai limitnya, sisa ERROR dialihkan ke username
                  generate pola <p>+angka / <p>+1 kata (maks 15 char),
                  --gen-per-user alamat per username (default 15).
--limit <n>       Proses n alamat pertama saja (anjuran run pertama: 10).
--concurrency <n> Default 2, maks 5.
--state <file>    Default registrasi.json di folder kerja. Isinya
                  receiptId per alamat = bukti registrasi untuk claim.
                  SIMPAN AMAN, jangan dishare, jangan di-commit.
--dry-run         Cetak yang AKAN dikirim per alamat, tanpa POST apa pun.
--force           Proses ulang juga alamat yang sudah TERCATAT.
--receipt-only    Cek status satu receiptId lewat fungsi receipt server.

Per alamat: submit registrasi lalu verifikasi via fungsi receipt.
Status: TERCATAT / GAGAL_VERIF / ERROR — dicatat apa adanya di state.
Rerun aman: yang TERCATAT dilewati; yang gagal dicoba lagi dengan
username + receiptId yang tersimpan.
Deadline registrasi (bundle situs): 7 December 2026.
Exit code: 0 bersih & >=1 TERCATAT · 1 bersih tapi 0 TERCATAT · 2 ada gagal/argumen error.`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--no-color")) setColorEnabled(false);
  if (args.includes("--selftest")) return selftest();
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 2;
  }
  const getVal = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] || null : null;
  };

  // ---- proxy (v1.11.0): --proxy <url> / env QYRO_PROXY, --proxy-file,
  // --proxy-auto (direct dulu, proxy aktif sesudah rate-limit pertama).
  let proxyManager = null;
  if (!args.includes("--no-proxy")) {
    const proxyRaw = getVal("--proxy") || process.env.QYRO_PROXY || null;
    const proxyFile = getVal("--proxy-file");
    const proxyAuto = args.includes("--proxy-auto");
    let single = null;
    let list = [];
    if (proxyRaw) {
      single = parseProxyUrl(proxyRaw);
      if (!single) {
        console.error(`--proxy tidak valid: harus bentuk http://user:pass@host:port.`);
        return 2;
      }
    }
    if (proxyFile) {
      if (!fs.existsSync(proxyFile)) {
        console.error(`File proxy tidak ditemukan: ${proxyFile}`);
        return 2;
      }
      const pp = parseProxyFileContent(fs.readFileSync(proxyFile, "utf8"));
      if (pp.errors.length) {
        for (const e of pp.errors) console.error(`proxy-file baris ${e.line}: ${e.error}`);
        return 2;
      }
      if (!pp.proxies.length) {
        console.error(`File ${proxyFile} tidak berisi proxy valid satu pun.`);
        return 2;
      }
      list = pp.proxies;
    }
    if (proxyAuto && !single && !list.length) {
      console.error(`--proxy-auto butuh --proxy atau --proxy-file sebagai sumber proxy-nya.`);
      return 2;
    }
    if (single || list.length) proxyManager = new ProxyManager({ single, list, auto: proxyAuto });
  }

  // --receipt-only
  const receiptOnly = getVal("--receipt-only");
  if (receiptOnly) {
    const r = await callFn(FN.receipt, { receiptId: receiptOnly }, { proxyProvider: () => (proxyManager ? proxyManager.current() : null) });
    console.log(JSON.stringify(r, null, 2));
    if (r && !r.__error__ && !r.__http__ && typeof r === "object") {
      if (r.wallet_address) console.log(`\nTercatat untuk wallet: ${r.wallet_address} · X: @${r.x_username ?? "?"}`);
      return 0;
    }
    console.log(`\nRegistrasi tidak ditemukan / error.`);
    return 2;
  }

  const file = getVal("--file");
  if (!file) {
    usage();
    console.error(`\n--file wajib diisi.`);
    return 2;
  }
  if (!fs.existsSync(file)) {
    console.error(`File tidak ditemukan: ${file}`);
    return 2;
  }
  const xRaw = getVal("--x");
  const xFile = getVal("--x-file");
  const tailRaw = getVal("--tail-x");
  let usernames = null;
  let tailUsername = null;
  if (xRaw && (xFile || tailRaw)) {
    console.error(`--x tidak boleh digabung --x-file/--tail-x. Pilih satu mode.`);
    return 2;
  }
  if (xFile) {
    if (!tailRaw) {
      console.error(`--x-file wajib digabung --tail-x <usernameEkor> (username untuk wallet sesudah daftar head habis).`);
      return 2;
    }
    if (!fs.existsSync(xFile)) {
      console.error(`File username tidak ditemukan: ${xFile}`);
      return 2;
    }
    const xp = parseXFileContent(fs.readFileSync(xFile, "utf8"));
    if (xp.errors.length) {
      for (const e of xp.errors) console.error(`x-file baris ${e.line}: ${e.raw} — ${e.error}`);
      console.error(`Perbaiki ${xFile} dulu — baris invalid tidak dibuang diam-diam.`);
      return 2;
    }
    if (!xp.usernames.length) {
      console.error(`File ${xFile} tidak berisi username valid satu pun.`);
      return 2;
    }
    tailUsername = normalizeXUsername(tailRaw);
    if (!tailUsername) {
      console.error(`Username ekor tidak valid: "${tailRaw}".`);
      return 2;
    }
    usernames = xp.usernames;
  } else if (tailRaw) {
    console.error(`--tail-x hanya berlaku bersama --x-file.`);
    return 2;
  } else if (xRaw) {
    const xUsername = normalizeXUsername(xRaw);
    if (!xUsername) {
      console.error(`Username X tidak valid: "${xRaw}" — harus 1-15 karakter [A-Za-z0-9_] (boleh diberi @ atau URL x.com).`);
      return 2;
    }
    usernames = [xUsername];
    tailUsername = xUsername;
  } else {
    console.error(`Wajib salah satu: --x <usernameX> ATAU --x-file <file> + --tail-x <usernameEkor>.`);
    return 2;
  }
  let parsed;
  try {
    parsed = parseRegisterContent(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`Gagal membaca file ${file}: ${e.message}`);
    return 2;
  }
  if (!parsed.entries.length && !parsed.invalid.length) {
    console.error(`File ${file} kosong / tidak ada entri.`);
    return 2;
  }
  const limit = Math.max(0, parseInt(getVal("--limit") || "0", 10) || 0);
  const concurrency = Math.min(5, Math.max(1, parseInt(getVal("--concurrency") || "2", 10) || 2));
  const stateFile = getVal("--state") || "registrasi.json";
  const batchOpts = {
    usernames,
    tailUsername,
    limit,
    concurrency,
    stateFile,
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
    reassignX: args.includes("--reassign-x"),
    fallbackRandom: args.includes("--fallback-random"),
    showProgress: !args.includes("--no-progress"),
    proxyManager,
  };

  // ---- mode sekali jalan (perilaku lama)
  if (!args.includes("--drip")) {
    const stats = await runBatch(parsed.entries, parsed, batchOpts);
    return stats.code;
  }

  // ---- mode --drip (v1.9.0): ulangi batch dengan jeda sampai semua
  // TERCATAT. Bila --gen-prefix diisi dan username ekor terbukti mencapai
  // limitnya (TERCATAT >= --gen-per-user dan satu run penuh berhenti
  // rate-limit tanpa tambahan), sisa ERROR ber-username ekor dialihkan
  // ke username generate pola prefix (blok --gen-per-user per username).
  if (batchOpts.dryRun) {
    console.error(`--drip tidak bisa digabung --dry-run.`);
    return 2;
  }
  const genPrefixRaw = getVal("--gen-prefix");
  const genPrefix = genPrefixRaw ? normalizeXUsername(genPrefixRaw) : null;
  if (genPrefixRaw && !genPrefix) {
    console.error(`--gen-prefix tidak valid: "${genPrefixRaw}" (harus awalan username valid, total hasil generate <= 15 karakter).`);
    return 2;
  }
  const genPerUser = Math.min(50, Math.max(1, parseInt(getVal("--gen-per-user") || "15", 10) || 15));
  const pauseBaseMs = Math.max(0, parseFloat(getVal("--pause-min") || "1")) * 60000;
  const pauseMaxMs = Math.max(pauseBaseMs, parseFloat(getVal("--pause-max-min") || "30")) * 60000;
  const untilRaw = getVal("--drip-until");
  const untilMs = untilRaw ? new Date(untilRaw).getTime() : NaN;
  const sleepCountdown = async (ms, label) => {
    if (ms <= 0) return;
    const end = Date.now() + ms;
    spinner.start("");
    while (Date.now() < end) {
      const left = Math.ceil((end - Date.now()) / 1000);
      spinner.setText(`${label} — lanjut dalam ${left} dtk`);
      await new Promise((r) => setTimeout(r, Math.min(250, Math.max(1, end - Date.now()))));
    }
    spinner.stop();
  };
  const totalEntries = parsed.entries.length;
  const stateCounts = () => {
    const st = loadState(stateFile);
    let tercatat = 0;
    for (const e of Object.values(st.entries)) if (e && e.status === "TERCATAT") tercatat++;
    return { st, tercatat };
  };
  console.log(col.cyan(col.bold(`MODE DRIP: target ${totalEntries} alamat · jeda mulai ${Math.round(pauseBaseMs / 60000)} mnt, naik bertingkat x2 bila gagal (maks ${Math.round(pauseMaxMs / 60000)} mnt), reset ke awal bila ada kemajuan${genPrefix ? ` · generate pola "${genPrefix}*" (${genPerUser}/username) sesudah ekor @${tailUsername} mencapai limit` : ""}${Number.isFinite(untilMs) ? ` · berhenti ${new Date(untilMs).toISOString()}` : ""}. Ctrl-C aman — jalankan lagi untuk melanjutkan.`)));
  let iter = 0;
  let switched = false;
  let zeroStreak = 0;
  while (true) {
    iter++;
    if (Number.isFinite(untilMs) && Date.now() > untilMs) {
      console.log(col.yellow(`DRIP berhenti: tenggat --drip-until tercapai.`));
      break;
    }
    const before = stateCounts().tercatat;
    if (before >= totalEntries) break;
    const stats = await runBatch(parsed.entries, parsed, batchOpts);
    const { st, tercatat } = stateCounts();
    const gained = stats.tercatatNow;
    console.log(col.cyan(`[drip ${iter}] ${progressBar(tercatat, totalEntries)} · +${gained} run ini${stats.stoppedRateLimit ? col.yellow(" · run berhenti rate-limit") : ""}`));
    if (tercatat >= totalEntries) break;
    // transisi fase generate
    if (genPrefix && !switched && tailUsername) {
      const tailRecorded = Object.values(st.entries).filter((e) => e && e.xUsername === tailUsername && e.status === "TERCATAT").length;
      if (tailRecorded >= genPerUser && gained === 0 && stats.stoppedRateLimit) {
        const r = reassignErrorsToGenerated(st, tailUsername, genPrefix, genPerUser);
        saveState(stateFile, st);
        switched = true;
        console.log(col.magenta(`[drip] EKOR @${tailUsername} mencapai limit (${tailRecorded} TERCATAT). ${r.dialihkan} sisa ERROR dialihkan ke ${r.usernames.length} username generate: ${r.usernames.slice(0, 5).join(", ")}${r.usernames.length > 5 ? ", ..." : ""}`));
        await sleepCountdown(30000, "jeda ganti fase");
        continue;
      }
    }
    const { pauseMs, zeroStreak: zs } = nextPauseMs({ gained, zeroStreak, baseMs: pauseBaseMs, maxMs: pauseMaxMs });
    zeroStreak = zs;
    await sleepCountdown(pauseMs, gained > 0 ? "jeda (ada kemajuan — reset ke awal)" : `jeda bertingkat (gagal ke-${zeroStreak})`);
  }
  const end = stateCounts().tercatat;
  console.log(col.bold(col.green(`DRIP SELESAI: TERCATAT ${end}/${totalEntries}.`)));
  return end >= totalEntries ? 0 : 2;
}

main()
  .then((code) => process.exit(code ?? 0))
  .catch((e) => {
    console.error(`ERROR: ${e.message}`);
    process.exit(2);
  });
