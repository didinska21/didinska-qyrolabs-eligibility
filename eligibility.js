#!/usr/bin/env node
/**
 * QyroLabs — $QYRO Allocation / Eligibility Checker (Node.js, zero dependency)
 * ==========================================================================
 * Hasil REA atas bundle LIVE https://qyrolabs.space/eligibility
 * (2 Des 2026, file eligibility-CRv7APmc.js — lihat REA-FINDINGS.md):
 *
 * Halaman /eligibility BUKAN cek login. Judul resminya
 * "$QYRO Allocation Checker", meta description-nya:
 * "Check your Season 01 $QYRO and Base active-user allocation.
 *  Register for the QyroLabs airdrop without signing in."
 *
 * Ceknya PUBLIK by EVM address, 2 serverFn POST tanpa auth middleware:
 *   1) game / Season 01  2fd4b511…  {address}
 *      -> {allowed, found, address, xp, total}
 *      -> error "Multiple accounts use this EVM address.
 *         Allocation requires review." bila 1 alamat dipakai >1 akun.
 *   2) Base active-user  6241b492…  {address}
 *      -> {address, transactions, tokens, blockNumber, checkedAt}
 *
 * Vonis di kode klien (fungsi oe() di bundle, dikutip persis):
 *   total    = (game?.total ?? 0) + (base?.tokens ?? 0)
 *   eligible = total > 0
 *   checked  = game !== null || base !== null
 *   complete = game !== null && base !== null
 *   game hanya dihitung bila game.allowed === true (Y = V?.allowed ? V : null)
 *
 * Protokol serverFn sama seperti versi lama (qyro_claim.py):
 *   POST https://qyrolabs.space/_serverFn/<sha256>
 *   header x-tsr-serverFn: true + Origin/Referer https://qyrolabs.space/
 *   (tanpa Origin -> 403, terverifikasi live), body amplop seroval
 *   {"t": <node>, "f": 0, "m": []}.
 *
 * Mode akun (--account) OPSIONAL: pakai token sesi Supabase untuk membaca
 * dashboard lama (GET 7268bb4e…) -> ambil ethereum_address dari profil,
 * lalu alamat itu dicek lewat jalur publik di atas. Tanpa token, mode
 * address tetap jalan penuh — memang begitu situsnya bekerja.
 *
 * Script ini READ-ONLY. Fungsi registrasi airdrop di bundle
 * (47ce1ab0…, {address, xUsername, receiptId}) SENGAJA tidak dipanggil:
 * itu penulisan/pendaftaran, bukan cek.
 *
 * Usage:
 *   node eligibility.js 0xAlamatEVM
 *   node eligibility.js --address 0xAlamatEVM [--json]
 *   node eligibility.js --account [--json]     # dari token di .env
 *   node eligibility.js --receipt <receiptId>  # cek registrasi (read-only)
 *   node eligibility.js --file wallets.txt [--json] [--out hasil.txt|hasil.json|hasil.csv] [--concurrency 3] [--no-progress] [--timeout 15] [--no-sort] [--no-out]
 *   node eligibility.js --batch wallets.txt    # alias --file
 *   node eligibility.js wallets.txt            # posisional .txt/.csv/.json = file batch
 *   node eligibility.js --selftest             # codec seroval + parser file offline
 *
 * Format hasil utama (permintaan Bos):
 *   total allocation | address | base elig/tidak | qyro elig/tidak
 * Hasil batch & single OTOMATIS tersimpan ke hasil.txt di CWD (format
 * tabel di atas, angka polos tanpa pemisah ribuan). --out <file>
 * MENGGANTIKAN nama default itu (.txt/.csv/.json). --no-out = tanpa file.
 *
 * Exit code single: 0 = ELIGIBLE · 1 = TIDAK ELIGIBLE · 2 = BELUM TAHU / INCOMPLETE / ERROR
 * Exit code batch: 2 bila ada BELUM TAHU/INVALID/error · 0 bila >=1 ELIGIBLE (dan bersih) · 1 bila semua TIDAK
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://qyrolabs.space";
const SUPABASE_URL = "https://zxoxvhbhazkkybhfbozu.supabase.co";
const SUPABASE_KEY = "sb_publishable_wkzFV7pvw8LrlSkDhnEmMA_EbnlwdrE";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

const FN = {
  // eligibility LIVE (eligibility-CRv7APmc.js, POST, tanpa auth middleware)
  game: "2fd4b5113341bf76703358e42ee0fcb3d2881c877acc78b1ce119925434501e9",
  base: "6241b492ccb92b52c48bba45948928d5e69bacbd7b2201f3d1555e2145d2294c",
  receipt: "017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2",
  // fungsi lama (ANALYSIS.md 14 Nov 2026) — hanya untuk mode --account
  dashboard:
    "7268bb4ec30f2d925d85ab83553e91dfb1b62644de6f0dabbae697ad38b92821",
};

// Rank XP versi halaman eligibility (array H di bundle) — BEDA dari badge lama.
// Initiate 0 · Operator 10K · Vanguard 25K · Architect 50K · Genesis 100K
const XP_TIERS = [
  { name: "Initiate", xp: 0 },
  { name: "Operator", xp: 10000 },
  { name: "Vanguard", xp: 25000 },
  { name: "Architect", xp: 50000 },
  { name: "Genesis", xp: 100000 },
];
// Konstanta bundle: ae = 5e3 — hanya untuk progress bar vault seal
// (min(100, xp/5000*100)), BUKAN ambang eligibility.
const VAULT_PROGRESS_XP = 5000;

// ------------------------------------------------------------ seroval codec
// Port setia dari qyro_claim.py (ser_encode / ser_decode).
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

// ------------------------------------------------------------ .env manual
// Parser .env tanpa dotenv, pola sama seperti load_env() versi Python.
export function loadEnv(envFile) {
  if (!fs.existsSync(envFile)) return;
  for (const raw of fs.readFileSync(envFile, "utf8").split("\n")) {
    const ln = raw.trim();
    if (!ln || ln.startsWith("#") || !ln.includes("=")) continue;
    const idx = ln.indexOf("=");
    const k = ln.slice(0, idx).trim();
    const v = ln.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}

function persistEnv(envFile, access, refresh) {
  try {
    const lines = [];
    if (fs.existsSync(envFile)) {
      for (const ln of fs.readFileSync(envFile, "utf8").split("\n")) {
        const k = ln.split("=", 1)[0].trim();
        if (k === "QYRO_ACCESS_TOKEN" || k === "QYRO_REFRESH_TOKEN") continue;
        if (ln.trim()) lines.push(ln);
      }
    }
    lines.push(`QYRO_ACCESS_TOKEN=${access}`);
    if (refresh) lines.push(`QYRO_REFRESH_TOKEN=${refresh}`);
    fs.writeFileSync(envFile, lines.join("\n") + "\n");
    fs.chmodSync(envFile, 0o600);
  } catch (e) {
    console.error(`[auth] tidak bisa simpan .env: ${e.message}`);
  }
}

// ------------------------------------------------------------ HTTP + client
// Default single mode: timeout 30 dtk x 3 percobaan (perilaku lama).
// Mode batch menimpa jadi 15 dtk x 2 percobaan (lihat runBatch/main):
// serverFn publik ini terbukti menjawab dalam hitungan detik, jadi
// 30x3x2 sumber = diam ber menit-menit hanya untuk satu wallet busuk.
// Vonis tidak berubah: yang timeout tetap BELUM TAHU, bukan TIDAK.
async function request(url, { method = "GET", body = null, headers = {}, timeoutMs = 30000, tries = 3 } = {}) {
  let last;
  const maxTries = Math.max(1, Math.floor(tries) || 1);
  for (let attempt = 0; attempt < maxTries; attempt++) {
    try {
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

class Qyro {
  constructor({ envFile }) {
    this.envFile = envFile;
    this.access = process.env.QYRO_ACCESS_TOKEN || "";
    this.refresh = process.env.QYRO_REFRESH_TOKEN || "";
  }

  async refreshSession() {
    if (!this.refresh) return false;
    const { status, text } = await request(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        body: JSON.stringify({ refresh_token: this.refresh }),
        headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      },
    );
    if (status !== 200) {
      console.error(`[auth] refresh gagal HTTP ${status}: ${text.slice(0, 200)}`);
      return false;
    }
    const d = JSON.parse(text);
    this.access = d.access_token || this.access;
    if (d.refresh_token) this.refresh = d.refresh_token;
    persistEnv(this.envFile, this.access, this.refresh);
    console.error("[auth] access token diperbarui via refresh_token ✔");
    return true;
  }

  /** Panggil serverFn. useAuth=true hanya untuk fungsi lama ber-middleware auth. */
  async call(hash, data, { method = "POST", useAuth = false, retry = true, timeoutMs, tries } = {}) {
    const headers = {
      "x-tsr-serverFn": "true",
      Origin: BASE,
      Referer: BASE + "/",
      accept: "application/json",
    };
    if (useAuth && this.access) headers.Authorization = `Bearer ${this.access}`;
    let url = `${BASE}/_serverFn/${hash}`;
    let body = null;
    if (method === "GET") {
      if (data !== undefined && data !== null) {
        url +=
          "?payload=" +
          encodeURIComponent(JSON.stringify(serEncode({ data })));
      }
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(serEncode({ data: data ?? {} }));
    }
    const { status, text } = await request(url, { method, body, headers, timeoutMs: timeoutMs ?? 30000, tries: tries ?? 3 });
    let out;
    try {
      out = serDecode(JSON.parse(text));
    } catch {
      return { __http__: status, __raw__: text.slice(0, 300) };
    }
    if (
      useAuth &&
      retry &&
      out &&
      typeof out === "object" &&
      out.error &&
      typeof out.error === "object" &&
      String(out.error.__error__ || "").includes("Unauthorized") &&
      (await this.refreshSession())
    ) {
      return this.call(hash, data, { method, useAuth, retry: false, timeoutMs, tries });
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
}

// ------------------------------------------------------------ logika vonis
// Port persis fungsi oe() dari bundle:
//   oe(e,t){ let n=(e?.total??0)+(t?.tokens??0);
//            return {total:n, eligible:n>0,
//                    checked:e!==null||t!==null, complete:e!==null&&t!==null} }
// dengan e = game yang lolos allowed (Y = V?.allowed ? V : null).
export function combineAllocation(gameAllowed, base) {
  const total = (gameAllowed?.total ?? 0) + (base?.tokens ?? 0);
  return {
    total,
    eligible: total > 0,
    checked: gameAllowed !== null || base !== null,
    complete: gameAllowed !== null && base !== null,
  };
}

export function xpTier(xp) {
  let idx = 0;
  XP_TIERS.forEach((tier, i) => {
    if (xp >= tier.xp) idx = i;
  });
  const tier = XP_TIERS[idx];
  const next = XP_TIERS[idx + 1] || null;
  const pct = next
    ? Math.min(100, Math.max(0, ((xp - tier.xp) / (next.xp - tier.xp)) * 100))
    : 100;
  return { index: idx, tier, next, pct };
}

const isEvmAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s.trim());

export async function checkAddress(q, address, callOpts = {}) {
  // Sama seperti J() di bundle: dua panggilan paralel, allSettled.
  const [g, b] = await Promise.allSettled([
    q.call(FN.game, { address }, callOpts),
    q.call(FN.base, { address }, callOpts),
  ]);
  const gameRaw = g.status === "fulfilled" ? g.value : null;
  const baseRaw = b.status === "fulfilled" ? b.value : null;
  const gameError =
    gameRaw && gameRaw.__error__
      ? String(gameRaw.__error__)
      : g.status === "rejected"
        ? String(g.reason?.message || g.reason)
        : null;
  const baseError =
    baseRaw && baseRaw.__error__
      ? String(baseRaw.__error__)
      : b.status === "rejected"
        ? String(b.reason?.message || b.reason)
        : null;
  const game = gameRaw && !gameRaw.__error__ ? gameRaw : null;
  const base = baseRaw && !baseRaw.__error__ ? baseRaw : null;
  // Aturan klien: game hanya dihitung bila allowed === true.
  const gameCounted = game && game.allowed ? game : null;
  const verdict = combineAllocation(gameCounted, base);
  return { address, game, gameError, base, baseError, verdict };
}

export function verdictLabel(r) {
  if (r.gameError && /Multiple accounts/i.test(r.gameError)) return "BELUM TAHU";
  if (!r.verdict.checked) return "BELUM TAHU";
  if (!r.verdict.complete) return r.verdict.eligible ? "BELUM TAHU" : "BELUM TAHU";
  return r.verdict.eligible ? "ELIGIBLE" : "TIDAK ELIGIBLE";
}

export const RESULT_HEADER = "total allocation | address | base elig/tidak | qyro elig/tidak";

export function baseElig(r) {
  if (!r || r.baseError || !r.base) return "?";
  return Number(r.base.tokens || 0) > 0 ? "ELIG" : "TIDAK";
}

export function qyroElig(r) {
  if (!r || r.gameError || !r.game) return "?";
  if (r.game.allowed === true && Number(r.game.total || 0) > 0) return "ELIG";
  return "TIDAK";
}

export function totalAllocation(r) {
  if (r && r.verdict && typeof r.verdict.total === "number") return Number(r.verdict.total || 0);
  const g = r && r.game && r.game.allowed === true ? Number(r.game.total || 0) : 0;
  const b = r && r.base ? Number(r.base.tokens || 0) : 0;
  return g + b;
}

export function flatFields(r) {
  return {
    total_allocation: totalAllocation(r),
    base_elig: baseElig(r),
    qyro_elig: qyroElig(r),
  };
}

export function resultRowLine(r) {
  const f = flatFields(r);
  return `${f.total_allocation.toLocaleString("en-US")} | ${r.address} | ${f.base_elig} | ${f.qyro_elig}`;
}

// ------------------------------------------------------------ file hasil .txt
// Isi hasil.txt BERSIH: header persis + satu baris per wallet, angka polos
// TANPA pemisah ribuan (1250, bukan 1,250) supaya gampang diparse/dijumlah.
// Menerima baris hasil batch (punya total_allocation/base_elig/qyro_elig)
// maupun hasil cek mentah (punya game/base/verdict).
export function formatTxtRow(r) {
  let total, baseE, qyroE;
  if (r && (r.base_elig !== undefined || r.qyro_elig !== undefined)) {
    total = Number(r.total_allocation ?? r.total ?? 0);
    baseE = r.base_elig ?? "?";
    qyroE = r.qyro_elig ?? "?";
  } else {
    const f = flatFields(r);
    total = f.total_allocation;
    baseE = f.base_elig;
    qyroE = f.qyro_elig;
  }
  return `${total} | ${r.address} | ${baseE} | ${qyroE}`;
}

export function formatTxtContent(rows) {
  return [RESULT_HEADER, ...rows.map(formatTxtRow)].join("\n") + "\n";
}

// Tulis file hasil sesuai ekstensi. Default (tanpa --out) = hasil.txt.
// Mengembalikan path absolut yang tertulis; throw bila gagal.
export function writeResultFile(targetPath, orderedResults, allResults, summary) {
  const abs = path.resolve(process.cwd(), targetPath);
  const ext = path.extname(abs).toLowerCase();
  if (ext === ".txt") {
    fs.writeFileSync(abs, formatTxtContent(orderedResults));
  } else if (ext === ".csv") {
    const header = "total_allocation,address,base_elig,qyro_elig,label,error";
    const rows = allResults.map((r) => [r.total_allocation ?? r.total ?? 0, r.address, r.base_elig ?? "?", r.qyro_elig ?? "?", r.label, r.error].map(csvEscape).join(","));
    fs.writeFileSync(abs, header + "\n" + rows.join("\n") + "\n");
  } else {
    fs.writeFileSync(abs, JSON.stringify({ summary, results: allResults }, null, 2) + "\n");
  }
  return abs;
}

// ------------------------------------------------------------ progress batch
// Baris progress yang menggulir ke bawah, satu per wallet SELESAI.
// label pendek: ELIGIBLE -> ELIG, TIDAK ELIGIBLE -> TIDAK, selain itu BELUM TAHU.
export function progressVerdictShort(verdictLabelText) {
  if (verdictLabelText === "ELIGIBLE") return "ELIG";
  if (verdictLabelText === "TIDAK ELIGIBLE") return "TIDAK";
  return "BELUM TAHU";
}

export function formatProgressLine(done, total, address, verdictLabelText, totalAlloc) {
  const short = progressVerdictShort(verdictLabelText);
  const alloc = Number(totalAlloc || 0).toLocaleString("en-US");
  return `[${done}/${total}] ${address} — ${short} · ${alloc} $QYRO`;
}

function printHuman(r) {
  const label = verdictLabel(r);
  console.log(RESULT_HEADER);
  console.log(resultRowLine(r));
  console.log(`\n═══ QYROLABS · CEK ELIGIBILITY / ALOKASI SEASON 01 ═══`);
  console.log(`EVM address : ${r.address}`);
  console.log(`Vonis       : ${label}${r.verdict.complete ? "" : " (cek belum lengkap)"}`);
  console.log(`Total       : ${r.verdict.checked ? r.verdict.total.toLocaleString("en-US") : "—"} $QYRO`);
  console.log(`\nPer sumber:`);
  // QyroLabs game
  if (r.gameError) {
    console.log(`  • QyroLabs Season 01 : ERROR — ${r.gameError}`);
    if (/Multiple accounts/i.test(r.gameError)) {
      console.log(`    Alamat ini dipakai >1 akun; server minta review manual.`);
    }
  } else if (r.game) {
    const t = xpTier(r.game.xp || 0);
    console.log(
      `  • QyroLabs Season 01 : ${r.game.found ? `${(r.game.total || 0).toLocaleString("en-US")} $QYRO` : "tidak ditemukan di snapshot (0 $QYRO)"}` +
        ` · XP ${Number(r.game.xp || 0).toLocaleString("en-US")}` +
        ` · rank ${t.tier.name}${t.next ? ` (${Math.max(0, t.next.xp - (r.game.xp || 0)).toLocaleString("en-US")} XP lagi ke ${t.next.name})` : " (tier tertinggi)"}` +
        ` · allowed=${r.game.allowed}`,
    );
    if (!r.game.allowed) {
      console.log(`    allowed=false -> sumber ini TIDAK dihitung klien (dianggap unavailable).`);
    }
  } else {
    console.log(`  • QyroLabs Season 01 : unavailable (tidak ada respons valid)`);
  }
  // Base
  if (r.baseError) {
    console.log(`  • Base active-user   : ERROR — ${r.baseError}`);
  } else if (r.base) {
    console.log(
      `  • Base active-user   : ${(r.base.tokens || 0).toLocaleString("en-US")} $QYRO` +
        ` · ${r.base.transactions} tx di Base` +
        (r.base.checkedAt ? ` · dicek server ${r.base.checkedAt}` : ""),
    );
  } else {
    console.log(`  • Base active-user   : unavailable (tidak ada respons valid)`);
  }
  console.log(`\nSyarat vonis (persis kode klien): total = QyroLabs.total + Base.tokens; ELIGIBLE bila total > 0 dan kedua sumber berhasil dicek.`);
  if (label === "ELIGIBLE") {
    console.log(`Langkah situs berikutnya (manual, TIDAK dilakukan script ini): registrasi airdrop di halaman /eligibility — join Telegram + follow X + isi username X. Deadline registrasi di bundle: 7 December 2026. Claim token: TBA.`);
  }
  console.log(`Catatan: snapshot Season 01 sudah diambil (Dec 1, menurut situs). $QYRO belum claimable; XP bukan jaminan nilai.`);
}


// ------------------------------------------------------------ parser file wallet (batch)
export const ADDRESS_RE = /0x[0-9a-fA-F]{40}/;
export const ADDRESS_RE_G = /0x[0-9a-fA-F]{40}/g;

function cleanLabel(raw) {
  if (raw === null || raw === undefined) return "";
  let t = String(raw).trim();
  // buang pemisah di ujung: koma, titik koma, tab, pagar komentar
  t = t.replace(/[\s,;:\t]+$/g, "").replace(/^[\s,;:\t]+/g, "").trim();
  if (t.startsWith("#")) t = t.slice(1).trim();
  return t;
}

function extractFromText(text, fallbackLabel = "") {
  const m = String(text).match(ADDRESS_RE);
  if (!m) return null;
  const address = m[0];
  const idx = String(text).indexOf(address);
  const before = cleanLabel(String(text).slice(0, idx));
  // label: utamakan teks sebelum alamat, kalau kosong pakai fallback
  return { label: before || fallbackLabel || "", address };
}

// Parse satu baris CSV menghormati quote "..."
export function parseCsvLine(line) {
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

function dedupeAndCollect(rawEntries) {
  // rawEntries: [{label, address|null, raw}]
  const seen = new Map();
  const entries = [];
  const invalid = [];
  let duplicates = 0;
  for (const item of rawEntries) {
    if (!item.address || !isEvmAddress(item.address)) {
      invalid.push({ label: item.label || "", address: item.address || "", raw: item.raw || "", verdict: "INVALID", error: item.error || "tidak ada alamat EVM valid (0x + 40 hex)" });
      continue;
    }
    const key = item.address.toLowerCase();
    if (seen.has(key)) { duplicates++; continue; }
    seen.set(key, true);
    entries.push({ label: item.label || "", address: item.address });
  }
  return { entries, invalid, duplicates };
}

export function parseTxtContent(content) {
  const raw = [];
  for (const lineRaw of String(content).split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line) continue;
    if (line.startsWith("#")) continue;
    const found = extractFromText(line);
    if (!found) raw.push({ label: "", address: null, raw: line });
    else raw.push({ label: found.label, address: found.address, raw: line });
  }
  return dedupeAndCollect(raw);
}

export function parseCsvContent(content) {
  const lines = String(content).split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!lines.length) return { entries: [], invalid: [], duplicates: 0 };
  const firstCells = parseCsvLine(lines[0]);
  const lower = firstCells.map((c) => c.toLowerCase());
  const addrIdx = lower.findIndex((c) => /address|wallet|evm/.test(c));
  const hasHeader = addrIdx >= 0 || lower.some((c) => /label|name|nama/.test(c));
  const raw = [];
  if (hasHeader) {
    const aIdx = addrIdx >= 0 ? addrIdx : 0;
    const labelIdx = lower.findIndex((c) => /label|name|nama/.test(c));
    for (const line of lines.slice(1)) {
      if (line.trim().startsWith("#")) continue;
      const cells = parseCsvLine(line);
      const addrCell = cells[aIdx] || "";
      const m = addrCell.match(ADDRESS_RE) || line.match(ADDRESS_RE);
      // label: kolom label/name bila ada, selain itu kolom pertama yang bukan kolom alamat
      let label = "";
      if (labelIdx >= 0) label = cells[labelIdx] || "";
      else {
        const other = cells.find((c, i) => i !== aIdx && c && !ADDRESS_RE.test(c));
        label = other || "";
      }
      if (!m) raw.push({ label: cleanLabel(label), address: null, raw: line });
      else raw.push({ label: cleanLabel(label), address: m[0], raw: line });
    }
  } else {
    for (const line of lines) {
      if (line.trim().startsWith("#")) continue;
      const cells = parseCsvLine(line);
      const m = line.match(ADDRESS_RE);
      if (!m) { raw.push({ label: "", address: null, raw: line }); continue; }
      const labelCell = cells.find((c) => c && !ADDRESS_RE.test(c));
      raw.push({ label: cleanLabel(labelCell || ""), address: m[0], raw: line });
    }
  }
  return dedupeAndCollect(raw);
}

export function parseJsonContent(content) {
  const data = JSON.parse(String(content));
  const raw = [];
  if (Array.isArray(data)) {
    for (const el of data) {
      if (typeof el === "string") {
        const m = el.match(ADDRESS_RE);
        if (!m) raw.push({ label: "", address: null, raw: el });
        else {
          const found = extractFromText(el);
          raw.push({ label: found ? found.label : "", address: m[0], raw: el });
        }
      } else if (el && typeof el === "object") {
        const label = el.label || el.name || el.nama || "";
        let addr = null;
        for (const k of ["address", "wallet", "evm", "evm_address", "ethereum_address"]) {
          if (typeof el[k] === "string" && ADDRESS_RE.test(el[k])) { addr = el[k].match(ADDRESS_RE)[0]; break; }
        }
        if (!addr) {
          for (const v of Object.values(el)) {
            if (typeof v === "string" && ADDRESS_RE.test(v)) { addr = v.match(ADDRESS_RE)[0]; break; }
          }
        }
        if (!addr) raw.push({ label: String(label || ""), address: null, raw: JSON.stringify(el) });
        else raw.push({ label: String(label || ""), address: addr, raw: JSON.stringify(el) });
      } else {
        raw.push({ label: "", address: null, raw: String(el) });
      }
    }
  } else if (data && typeof data === "object") {
    for (const [k, v] of Object.entries(data)) {
      const vs = typeof v === "string" ? v : JSON.stringify(v);
      const m = vs.match(ADDRESS_RE);
      if (!m) raw.push({ label: k, address: null, raw: `${k}: ${vs}` });
      else raw.push({ label: k, address: m[0], raw: `${k}: ${vs}` });
    }
  } else {
    throw new Error("JSON harus array atau objek {label: address}");
  }
  return dedupeAndCollect(raw);
}

export function parseWalletContent(content, filePath = "") {
  const ext = path.extname(String(filePath)).toLowerCase();
  if (ext === ".json") return parseJsonContent(content);
  if (ext === ".csv") return parseCsvContent(content);
  // .txt dan default: coba JSON bila konten diawali [ atau {
  const trimmed = String(content).trim();
  if (ext === ".txt" || ext === "") {
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try { return parseJsonContent(content); } catch { /* jatuh ke txt */ }
    }
    // csv berkemungkinan bila banyak koma & header address — tetap aman di txt parser karena regex sama
    return parseTxtContent(content);
  }
  return parseTxtContent(content);
}

export function parseWalletFile(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  return parseWalletContent(content, filePath);
}

function shortAddress(a) {
  if (!a || a.length < 10) return a || "-";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function csvEscape(v) {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toBatchResult(entry, r) {
  const label = verdictLabel(r);
  const flat = flatFields(r);
  const error = r.gameError || r.baseError || "";
  // bila salah satu error tapi vonis tetap dihitung, gabungkan
  const combinedError = [r.gameError, r.baseError].filter(Boolean).join(" | ");
  return {
    label: entry.label || "",
    address: entry.address,
    total_allocation: flat.total_allocation,
    base_elig: flat.base_elig,
    qyro_elig: flat.qyro_elig,
    verdict: label,
    xp: r.game ? Number(r.game.xp || 0) : 0,
    game_total: r.game && r.game.allowed ? Number(r.game.total || 0) : 0,
    base_tx: r.base ? Number(r.base.transactions || 0) : 0,
    base_tokens: r.base ? Number(r.base.tokens || 0) : 0,
    total: r.verdict ? Number(r.verdict.total || 0) : 0,
    error: combinedError || error || "",
    game: r.game || null,
    base: r.base || null,
    complete: r.verdict ? r.verdict.complete : false,
  };
}

// Urutan HASIL AKHIR batch: total allocation terbanyak -> paling sedikit.
// Stable: total yang sama mempertahankan urutan file asli (pakai indeks asal
// sebagai tie-breaker, jangan diacak). Baris progress [i/N] TIDAK ikut diurutkan.
export function sortByAllocationDesc(list) {
  return list
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => {
      const ta = Number(a.r.total_allocation ?? a.r.total ?? 0);
      const tb = Number(b.r.total_allocation ?? b.r.total ?? 0);
      if (tb !== ta) return tb - ta;
      return a.idx - b.idx;
    })
    .map(({ r }) => r);
}

async function runBatch(q, parsed, { concurrency = 3, jsonOut = false, outFile = null, noOut = false, showProgress = true, timeoutSec = 15, sortDesc = true } = {}) {
  const { entries, invalid } = parsed;
  const conc = Math.min(10, Math.max(1, Math.floor(concurrency) || 3));
  const results = new Array(entries.length);
  let nextIdx = 0;
  const total = entries.length;
  const logHuman = (...a) => (jsonOut ? console.error(...a) : console.log(...a));
  // Progress live: manusia -> stdout, --json -> stderr (stdout tetap JSON bersih).
  const logProgress = (...a) => (jsonOut ? console.error(...a) : console.log(...a));

  const timeoutMs = Math.max(1, Math.floor(timeoutSec) || 15) * 1000;
  const callOpts = { timeoutMs, tries: 2 };

  if (showProgress) {
    let opener = `Mengecek ${total} wallet...`;
    const extras = [];
    if (parsed.duplicates) extras.push(`${parsed.duplicates} duplikat dilewati`);
    if (invalid.length) extras.push(`${invalid.length} baris invalid`);
    if (extras.length) opener += ` (${extras.join(", ")})`;
    logProgress(opener);
  }

  let completed = 0;
  let inFlight = 0;
  let lastProgressAt = Date.now();
  let heartbeat = null;
  if (showProgress && total > 0) {
    heartbeat = setInterval(() => {
      if (completed >= total) return;
      if (Date.now() - lastProgressAt >= 10000) {
        logProgress(`... masih jalan: ${completed}/${total} selesai, ${inFlight} sedang dicek`);
        // jangan spam: anggap heartbeat ini kabar terakhir, tunggu 10 dtk lagi
        lastProgressAt = Date.now();
      }
    }, 10000);
    if (typeof heartbeat.unref === "function") heartbeat.unref();
  }

  async function worker() {
    while (true) {
      const i = nextIdx++;
      if (i >= entries.length) break;
      const entry = entries[i];
      inFlight++;
      try {
        const r = await checkAddress(q, entry.address, callOpts);
        results[i] = toBatchResult(entry, r);
      } catch (e) {
        results[i] = {
          label: entry.label || "", address: entry.address, verdict: "BELUM TAHU",
          total_allocation: 0, base_elig: "?", qyro_elig: "?",
          xp: 0, game_total: 0, base_tx: 0, base_tokens: 0, total: 0,
          error: String(e?.message || e), game: null, base: null, complete: false,
        };
      } finally {
        inFlight--;
      }
      completed++;
      lastProgressAt = Date.now();
      if (showProgress) {
        const br = results[i];
        logProgress(formatProgressLine(completed, total, entry.address, br.verdict, br.total_allocation ?? br.total ?? 0));
      }
      // jeda kecil wajar antar cek per worker
      if (nextIdx < entries.length) await new Promise((r) => setTimeout(r, 150));
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(conc, entries.length || 1) }, () => worker()));
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }

  const invalidResults = invalid.map((inv) => ({
    label: inv.label || "", address: inv.address || inv.raw || "", verdict: "INVALID",
    total_allocation: 0, base_elig: "?", qyro_elig: "?",
    xp: 0, game_total: 0, base_tx: 0, base_tokens: 0, total: 0,
    error: inv.error || "invalid", raw: inv.raw || "",
  }));
  // Hasil akhir (tabel + ekspor) diurutkan descending by total allocation;
  // baris INVALID tetap di ekor (tidak ada alamat/alokasi). --no-sort = urutan file.
  const orderedResults = sortDesc ? sortByAllocationDesc(results) : [...results];
  const allResults = [...orderedResults, ...invalidResults];

  const eligible = results.filter((r) => r.verdict === "ELIGIBLE");
  const summary = {
    total: allResults.length,
    checked: results.length,
    eligible: eligible.length,
    notEligible: results.filter((r) => r.verdict === "TIDAK ELIGIBLE").length,
    unknown: results.filter((r) => r.verdict === "BELUM TAHU").length,
    invalid: invalidResults.length,
    duplicatesSkipped: parsed.duplicates || 0,
    totalAllocationEligible: eligible.reduce((sum, r) => sum + (r.total || 0), 0),
    totalAllocationAll: results.reduce((sum, r) => sum + (r.total_allocation ?? r.total ?? 0), 0),
  };

  // Simpan hasil ke file: default hasil.txt di CWD; --out MENGGANTIKAN
  // nama default (.txt/.csv/.json); --no-out = tidak menyimpan apa pun.
  // --json (stdout) TIDAK mematikan penyimpanan default ini.
  let savedPath = null;
  let writeError = null;
  let writeTarget = null;
  if (!noOut) {
    writeTarget = outFile || "hasil.txt";
    try {
      savedPath = writeResultFile(writeTarget, orderedResults, allResults, summary);
    } catch (e) {
      writeError = e;
    }
  }

  if (jsonOut) {
    console.log(JSON.stringify({ summary, results: allResults }, null, 2));
  } else {
    if (showProgress) console.log("");
    console.log(RESULT_HEADER);
    for (const r of orderedResults) {
      console.log(`${Number(r.total_allocation ?? r.total ?? 0).toLocaleString("en-US")} | ${r.address} | ${r.base_elig ?? "?"} | ${r.qyro_elig ?? "?"}`);
    }
    const notes = orderedResults.filter((r) => r.error);
    if (notes.length) {
      console.log(`\nCatatan error:`);
      for (const r of notes) console.log(`  ${r.address} — ${r.error}`);
    }
    if (invalidResults.length) {
      console.log(`\nBaris INVALID (tidak masuk tabel):`);
      for (const r of invalidResults) console.log(`  ${r.address} — ${r.error}`);
    }
    if (parsed.duplicates) console.log(`(duplikat dilewati: ${parsed.duplicates})`);
    console.log(`\nRINGKASAN: total dicek ${summary.checked} · ELIGIBLE ${summary.eligible} · TIDAK ${summary.notEligible} · BELUM TAHU ${summary.unknown} · INVALID ${summary.invalid} · total alokasi semua wallet ${summary.totalAllocationAll.toLocaleString("en-US")} $QYRO · total alokasi eligible ${summary.totalAllocationEligible.toLocaleString("en-US")} $QYRO`);
  }

  if (writeError) {
    console.error(`Gagal menyimpan hasil ke ${path.resolve(process.cwd(), writeTarget || "hasil.txt")}: ${writeError.message}`);
  } else if (savedPath) {
    logHuman(`Hasil tersimpan: ${savedPath}`);
  }

  if (writeError) return 2;
  if (summary.unknown > 0 || summary.invalid > 0 || results.some((r) => r.error)) return 2;
  if (summary.eligible >= 1) return 0;
  return 1;
}

// ------------------------------------------------------------ selftest
function selftest() {
  const sample = {
    data: { username: "bos", score: 12, ok: true, none: null, list: [1, "dua"] },
  };
  const wire = JSON.stringify(serEncode(sample));
  const back = serDecode(JSON.parse(wire).t);
  console.assert(back.data.username === "bos", back);
  console.assert(back.data.score === 12, back);
  console.assert(back.data.ok === true, back);
  console.assert(JSON.stringify(back.data.list) === JSON.stringify([1, "dua"]), back);
  // Contoh respons persis bentuk server (dari probe live, alamat nol):
  const resp = {
    t: 10, i: 0,
    p: {
      k: ["result", "error", "context"],
      v: [
        { t: 10, i: 1, p: { k: ["allowed", "found", "address", "xp", "total"],
          v: [{ t: 2, s: 2 }, { t: 2, s: 2 }, { t: 1, s: "0x0000000000000000000000000000000000000000" }, { t: 0, s: 7338 }, { t: 0, s: 74 }] }, o: 0 },
        { t: 2, s: 1 },
        { t: 11, i: 2, p: { k: [], v: [] }, o: 0 },
      ],
    },
    o: 0,
  };
  const out = serDecode(resp);
  console.assert(out.result.xp === 7338 && out.result.total === 74, out);
  console.assert(out.result.allowed === true && out.result.found === true, out);
  // Vonis oe()
  const v1 = combineAllocation({ total: 74 }, { tokens: 0 });
  console.assert(v1.total === 74 && v1.eligible === true && v1.complete === true, v1);
  const v0 = combineAllocation({ total: 0 }, { tokens: 0 });
  console.assert(v0.eligible === false && v0.complete === true, v0);
  const vInc = combineAllocation(null, { tokens: 5 });
  console.assert(vInc.checked === true && vInc.complete === false, vInc);
  console.assert(xpTier(7338).tier.name === "Initiate", xpTier(7338));
  console.assert(xpTier(26000).tier.name === "Vanguard", xpTier(26000));
  // --- parser file wallet (offline) ---
  const A1 = "0x1111111111111111111111111111111111111111";
  const A2 = "0x000000000000000000000000000000000000dEaD";
  const A2low = "0x000000000000000000000000000000000000dead";
  const txtSample = [
    "# komentar diabaikan",
    "",
    A1,
    `utama,${A2}`,
    `cadangan ${A1} `,
    `${A2low} # duplikat beda case dari A2`,
    "baris-rusak-tanpa-alamat",
    `${A1} # komentar sesudah alamat`,
  ].join("\n");
  const pt = parseTxtContent(txtSample);
  console.assert(pt.entries.length === 2, pt);
  console.assert(pt.entries[0].address === A1 && pt.entries[1].address === A2, pt);
  console.assert(pt.entries[1].label === "utama", pt);
  console.assert(pt.invalid.length === 1 && pt.invalid[0].verdict === "INVALID", pt);
  console.assert(pt.duplicates >= 2, pt);
  const csvSample = "label,address\nfoo," + A1 + "\nbar," + A2 + "\n";
  const pc = parseCsvContent(csvSample);
  console.assert(pc.entries.length === 2 && pc.entries[0].label === "foo" && pc.entries[1].label === "bar", pc);
  const csvNoHead = A1 + ",foo\n" + A2 + "\n";
  const pc2 = parseCsvContent(csvNoHead);
  console.assert(pc2.entries.length === 2, pc2);
  const pj1 = parseJsonContent(JSON.stringify([A1, { label: "dua", address: A2 }, "rusak"]));
  console.assert(pj1.entries.length === 2 && pj1.entries[1].label === "dua" && pj1.invalid.length === 1, pj1);
  const pj2 = parseJsonContent(JSON.stringify({ dompet1: A1, dompet2: A2 }));
  console.assert(pj2.entries.length === 2 && pj2.entries[0].label === "dompet1", pj2);
  const pj3 = parseJsonContent(JSON.stringify([{ name: "tiga", wallet: A1 }]));
  console.assert(pj3.entries.length === 1 && pj3.entries[0].label === "tiga", pj3);
  const pw = parseWalletContent(txtSample, "wallets.txt");
  console.assert(pw.entries.length === 2, pw);
  // --- logika base_elig / qyro_elig (format Bos) ---
  const mk = (game, base, gameError = null, baseError = null) => ({ game, base, gameError, baseError, verdict: combineAllocation(game && game.allowed ? game : null, base) });
  let c1 = mk({ allowed: true, found: true, total: 100, xp: 5000 }, { tokens: 0, transactions: 0 });
  console.assert(qyroElig(c1) === "ELIG" && baseElig(c1) === "TIDAK" && totalAllocation(c1) === 100, c1);
  let c2 = mk({ allowed: true, found: false, total: 0, xp: 0 }, { tokens: 50, transactions: 3 });
  console.assert(qyroElig(c2) === "TIDAK" && baseElig(c2) === "ELIG" && totalAllocation(c2) === 50, c2);
  let c3 = mk({ allowed: true, found: false, total: 0, xp: 0 }, { tokens: 0, transactions: 0 });
  console.assert(qyroElig(c3) === "TIDAK" && baseElig(c3) === "TIDAK" && totalAllocation(c3) === 0, c3);
  let c4 = mk(null, { tokens: 0, transactions: 0 }, "Multiple accounts use this EVM address. Allocation requires review.", null);
  console.assert(qyroElig(c4) === "?" && baseElig(c4) === "TIDAK", c4);
  let c5 = mk({ allowed: true, found: true, total: 10, xp: 100 }, null, null, "network down");
  console.assert(baseElig(c5) === "?" && qyroElig(c5) === "ELIG", c5);
  let c6 = mk({ allowed: false, found: true, total: 999, xp: 100 }, { tokens: 0, transactions: 0 });
  console.assert(qyroElig(c6) === "TIDAK" && totalAllocation(c6) === 0, c6);
  console.assert(RESULT_HEADER === "total allocation | address | base elig/tidak | qyro elig/tidak");
  // --- formatter baris progress batch (offline) ---
  console.assert(formatProgressLine(3, 120, A1, "ELIGIBLE", 1250) === `[3/120] ${A1} — ELIG · 1,250 $QYRO`, formatProgressLine(3, 120, A1, "ELIGIBLE", 1250));
  console.assert(formatProgressLine(1, 6, A2, "TIDAK ELIGIBLE", 0) === `[1/6] ${A2} — TIDAK · 0 $QYRO`);
  console.assert(formatProgressLine(2, 6, A2, "BELUM TAHU", 0) === `[2/6] ${A2} — BELUM TAHU · 0 $QYRO`);
  console.assert(progressVerdictShort("ELIGIBLE") === "ELIG" && progressVerdictShort("apapun") === "BELUM TAHU");
  // --- urutan hasil: descending by total allocation, stable untuk tie ---
  const unsorted = [
    { address: "a0", total_allocation: 0 },
    { address: "a1", total_allocation: 1250 },
    { address: "a2", total_allocation: 74 },
    { address: "a3", total_allocation: 1250 },
  ];
  const sorted = sortByAllocationDesc(unsorted);
  console.assert(sorted.map((r) => r.total_allocation).join(",") === "1250,1250,74,0", sorted);
  console.assert(sorted[0].address === "a1" && sorted[1].address === "a3", sorted); // tie: urutan file asli dulu
  console.assert(unsorted[0].address === "a0", unsorted); // input tidak dimutasi urutannya
  // --- formatter file hasil .txt (offline) ---
  const txtRows = sortByAllocationDesc([
    { address: A1, total_allocation: 0, base_elig: "TIDAK", qyro_elig: "TIDAK" },
    { address: A2, total_allocation: 1250, base_elig: "ELIG", qyro_elig: "ELIG" },
    { address: "0x2222222222222222222222222222222222222222", total_allocation: 74, base_elig: "TIDAK", qyro_elig: "ELIG" },
  ]);
  const txtContent = formatTxtContent(txtRows);
  const txtLines = txtContent.trimEnd().split("\n");
  console.assert(txtLines[0] === "total allocation | address | base elig/tidak | qyro elig/tidak", txtLines);
  console.assert(txtLines.length === 4, txtLines); // header + 3 baris, tanpa ringkasan/progress
  console.assert(txtLines[1] === `1250 | ${A2} | ELIG | ELIG`, txtLines); // descending + angka polos
  console.assert(!txtContent.includes("1,250"), txtContent); // tanpa pemisah ribuan
  console.assert(txtLines[2].startsWith("74 | ") && txtLines[3].startsWith("0 | "), txtLines);
  console.assert(formatTxtRow({ ...c1, address: A1 }) === `100 | ${A1} | TIDAK | ELIG`, formatTxtRow({ ...c1, address: A1 }));
  console.log("SELFTEST OK — seroval codec + logika vonis oe() + parser file (txt/csv/json, dedup, invalid) + base_elig/qyro_elig + progress + sortir descending (stable) + formatter hasil.txt cocok ✔");
  return 0;
}

// ------------------------------------------------------------ main
function usage() {
  console.log(`QyroLabs $QYRO Allocation / Eligibility Checker

Pakai:
  node eligibility.js 0xAlamatEVM [--json]
  node eligibility.js --address 0xAlamatEVM [--json]
  node eligibility.js --account [--json]
  node eligibility.js --receipt <receiptId> [--json]
  node eligibility.js --file wallets.txt [--json] [--out hasil.txt|hasil.json|hasil.csv] [--concurrency 3] [--no-progress] [--timeout 15] [--no-sort] [--no-out]
  node eligibility.js --batch wallets.txt [--json] [--out custom.txt]
  node eligibility.js wallets.txt [--json]
  node eligibility.js --selftest

Mode address = mode ASLI situs /eligibility: publik, tanpa login,
tanpa token. Mode --account membaca dashboard pakai token sesi dari
.env (QYRO_ACCESS_TOKEN/QYRO_REFRESH_TOKEN) lalu mengecek
ethereum_address yang tersimpan di profilmu lewat mode address.
Mode batch (--file/--batch/file posisional .txt/.csv/.json): cek banyak
wallet dari file, concurrency default 3 (1-10).
Progress batch LIVE: baris "Mengecek N wallet..." lalu satu baris
[i/N] per wallet selesai (menggulir ke bawah), heartbeat bila diam
>=10 detik, lalu tabel final. --json: progress ke stderr.
HASIL AKHIR batch (tabel + --out + results JSON) terurut dari total
allocation TERBANYAK ke paling sedikit (tie = urutan file asli);
baris progress [i/N] tetap urutan selesai, tidak diurutkan.
--no-sort mengembalikan tabel + ekspor ke urutan file asli.
--no-progress mematikan progress+heartbeat. --timeout <detik> =
timeout per percobaan khusus batch (default 15 dtk, 2 percobaan;
single tetap 30 dtk x 3). Timeout -> BELUM TAHU, bukan TIDAK.
Format hasil utama: total allocation | address | base elig/tidak | qyro elig/tidak
  base_elig/qyro_elig = ELIG / TIDAK / ? (? = sumber error/unavailable, mis. Multiple accounts).
  --out CSV kolom: total_allocation,address,base_elig,qyro_elig,label,error
FILE HASIL: batch & single OTOMATIS menyimpan hasil.txt di CWD, isinya
  HANYA header + baris tabel di atas (angka polos tanpa pemisah ribuan,
  terurut alokasi descending; --no-sort = urutan file). Tanpa --out,
  file itu bernama persis hasil.txt. --out <file> MENGGANTIKAN default
  (--out hasil.csv hanya menulis csv itu, --out custom.txt hanya
  custom.txt itu). --no-out = tidak menyimpan file apa pun. --json
  tetap menyimpan hasil.txt kecuali --no-out. Gagal menulis file ->
  error ditampilkan + exit 2.
Exit code single: 0 ELIGIBLE · 1 TIDAK · 2 BELUM TAHU/error/gagal-tulis.
Exit code batch: 2 bila ada BELUM TAHU/INVALID/error/gagal-tulis · 0 bila >=1 ELIGIBLE · 1 bila semua TIDAK.`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--selftest")) return selftest();
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 2;
  }
  const jsonOut = args.includes("--json");
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const envFile = path.join(dir, ".env");
  loadEnv(envFile);
  const q = new Qyro({ envFile });

  // --receipt (read-only, fungsi 017a…)
  const ri = args.indexOf("--receipt");
  if (ri >= 0) {
    const receiptId = args[ri + 1];
    if (!receiptId) {
      console.error("--receipt butuh <receiptId>");
      return 2;
    }
    const r = await q.call(FN.receipt, { receiptId });
    if (jsonOut) console.log(JSON.stringify(r, null, 2));
    else if (r && r.__error__) console.log(`Registrasi tidak ditemukan / error: ${r.__error__}`);
    else console.log(`Registrasi ditemukan:\n${JSON.stringify(r, null, 2)}`);
    return r && !r.__error__ ? 0 : 2;
  }

  // Mode batch dari file: --file / --batch / posisional .txt/.csv/.json
  let batchFile = null;
  const fi = args.indexOf("--file");
  if (fi >= 0) batchFile = args[fi + 1] || null;
  const bi = args.indexOf("--batch");
  if (bi >= 0 && !batchFile) batchFile = args[bi + 1] || null;
  if (!batchFile) {
    // posisional file: lewati nilai milik flag lain (--out, --concurrency, --timeout, --receipt, --address)
    const valueFlags = new Set(["--out", "--concurrency", "--timeout", "--receipt", "--address"]);
    let skipNext = false;
    const posFile = args.find((a) => {
      if (skipNext) { skipNext = false; return false; }
      if (valueFlags.has(a)) { skipNext = true; return false; }
      return /\.(txt|csv|json)$/i.test(a) && !a.startsWith("--");
    });
    if (posFile) batchFile = posFile;
  }
  if (batchFile || args.includes("--file") || args.includes("--batch")) {
    if (!batchFile) { console.error("--file/--batch butuh <path file>"); return 2; }
    if (!fs.existsSync(batchFile)) { console.error(`File tidak ditemukan: ${batchFile}`); return 2; }
    let parsed;
    try { parsed = parseWalletFile(batchFile); }
    catch (e) { console.error(`Gagal parse file ${batchFile}: ${e.message}`); return 2; }
    const oi = args.indexOf("--out");
    const outFile = oi >= 0 ? (args[oi + 1] || null) : null;
    const ci = args.indexOf("--concurrency");
    let concurrency = 3;
    if (ci >= 0) concurrency = Math.min(10, Math.max(1, parseInt(args[ci + 1], 10) || 3));
    const showProgress = !args.includes("--no-progress");
    const ti = args.indexOf("--timeout");
    let timeoutSec = 15;
    if (ti >= 0) timeoutSec = Math.min(120, Math.max(1, parseInt(args[ti + 1], 10) || 15));
    if (!parsed.entries.length && !parsed.invalid.length) {
      console.error(`File ${batchFile} kosong / tidak ada entri.`);
      return 2;
    }
    const sortDesc = !args.includes("--no-sort");
    const noOut = args.includes("--no-out");
    return runBatch(q, parsed, { concurrency, jsonOut, outFile, noOut, showProgress, timeoutSec, sortDesc });
  }

  // Tentukan alamat target
  let address = null;
  const ai = args.indexOf("--address");
  if (ai >= 0) address = args[ai + 1] || null;
  if (!address) {
    const positional = args.find((a) => /^0x/i.test(a));
    if (positional) address = positional;
  }

  if (!address && args.includes("--account")) {
    if (!q.access && !q.refresh) {
      console.log(`Mode --account butuh token sesi, dan .env masih kosong.

Yang bisa dilakukan sekarang TANPA token (dan memang cara situsnya):
  node eligibility.js 0xAlamatEVMMu

Kalau tetap mau mode akun:
  1) Login di https://qyrolabs.space/ dari browser.
  2) DevTools (F12) -> Console, jalankan:
     const s = JSON.parse(localStorage.getItem('sb-zxoxvhbhazkkybhfbozu-auth-token'));
     console.log(s.access_token); console.log(s.refresh_token);
  3) Isi .env (lihat .env.example), lalu jalankan lagi --account.
Token jangan pernah dikirim lewat chat.`);
      return 2;
    }
    if (!q.access && q.refresh) await q.refreshSession();
    const dash = await q.call(FN.dashboard, { referralCode: null }, { method: "GET", useAuth: true });
    if (!dash || dash.__error__ || !dash.profile) {
      console.error(`Dashboard gagal: ${JSON.stringify(dash).slice(0, 300)}`);
      return 2;
    }
    const p = dash.profile;
    console.log(
      `Akun: ${p.display_name || "(tanpa nama)"} · XP profil ${Number(p.xp_balance || 0).toLocaleString("en-US")} · referral ${p.referral_code || "-"}`,
    );
    address = p.ethereum_address || null;
    if (!address) {
      console.log(`Profil ini BELUM menyimpan ethereum_address, jadi cek eligibility by-address tidak bisa jalan.
Isi alamat EVM di profil QyroLabs, atau cek langsung: node eligibility.js 0xAlamatEVM`);
      return 2;
    }
    console.log(`ethereum_address di profil: ${address} -> dicek lewat jalur publik…`);
  }

  if (!address) {
    usage();
    console.log(`\nBelum ada alamat yang dicek. Cek eligibility QyroLabs TIDAK butuh login/token — cukup alamat EVM publik seperti di atas.`);
    return 2;
  }
  if (!isEvmAddress(address)) {
    console.error(`Alamat tidak valid: "${address}" — harus 42 karakter, mulai 0x, hex saja.`);
    return 2;
  }

  const result = await checkAddress(q, address.trim());
  const label = verdictLabel(result);
  if (jsonOut) {
    console.log(
      JSON.stringify(
        { ...result, ...flatFields(result), total_allocation: totalAllocation(result), verdictLabel: label, vaultProgressXp: VAULT_PROGRESS_XP },
        null,
        2,
      ),
    );
  } else {
    printHuman(result);
  }
  // Single juga otomatis menyimpan hasil.txt (header + 1 baris), kecuali
  // --no-out. --out menggantikan nama default (.txt/.csv/.json — untuk
  // csv/json single, isinya baris tunggal hasil ini dalam format itu).
  let writeFailed = false;
  if (!args.includes("--no-out")) {
    const oi2 = args.indexOf("--out");
    const target = oi2 >= 0 ? (args[oi2 + 1] || "hasil.txt") : "hasil.txt";
    try {
      const flat = { address: result.address, ...flatFields(result), label: "", error: result.gameError || result.baseError || "" };
      const saved = writeResultFile(target, [flat], [flat], null);
      if (jsonOut) console.error(`Hasil tersimpan: ${saved}`);
      else console.log(`Hasil tersimpan: ${saved}`);
    } catch (e) {
      writeFailed = true;
      console.error(`Gagal menyimpan hasil ke ${path.resolve(process.cwd(), target)}: ${e.message}`);
    }
  }
  if (writeFailed) return 2;
  if (label === "ELIGIBLE") return 0;
  if (label === "TIDAK ELIGIBLE") return 1;
  return 2;
}

main()
  .then((code) => process.exit(code ?? 0))
  .catch((e) => {
    console.error(`ERROR: ${e.message}`);
    process.exit(2);
  });
