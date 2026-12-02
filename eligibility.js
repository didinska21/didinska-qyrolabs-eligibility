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
 *   node eligibility.js --selftest             # codec seroval offline
 *
 * Exit code: 0 = ELIGIBLE · 1 = TIDAK ELIGIBLE · 2 = BELUM TAHU / INCOMPLETE / ERROR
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
async function request(url, { method = "GET", body = null, headers = {} } = {}) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { "User-Agent": UA, ...headers },
        signal: AbortSignal.timeout(30000),
      });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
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
  async call(hash, data, { method = "POST", useAuth = false, retry = true } = {}) {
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
    const { status, text } = await request(url, { method, body, headers });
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
      return this.call(hash, data, { method, useAuth, retry: false });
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

async function checkAddress(q, address) {
  // Sama seperti J() di bundle: dua panggilan paralel, allSettled.
  const [g, b] = await Promise.allSettled([
    q.call(FN.game, { address }),
    q.call(FN.base, { address }),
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

function verdictLabel(r) {
  if (r.gameError && /Multiple accounts/i.test(r.gameError)) return "BELUM TAHU";
  if (!r.verdict.checked) return "BELUM TAHU";
  if (!r.verdict.complete) return r.verdict.eligible ? "BELUM TAHU" : "BELUM TAHU";
  return r.verdict.eligible ? "ELIGIBLE" : "TIDAK ELIGIBLE";
}

function printHuman(r) {
  const label = verdictLabel(r);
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
  console.log("SELFTEST OK — seroval codec + logika vonis oe() cocok ✔");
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
  node eligibility.js --selftest

Mode address = mode ASLI situs /eligibility: publik, tanpa login,
tanpa token. Mode --account membaca dashboard pakai token sesi dari
.env (QYRO_ACCESS_TOKEN/QYRO_REFRESH_TOKEN) lalu mengecek
ethereum_address yang tersimpan di profilmu lewat mode address.`);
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
        { ...result, verdictLabel: label, vaultProgressXp: VAULT_PROGRESS_XP },
        null,
        2,
      ),
    );
  } else {
    printHuman(result);
  }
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
