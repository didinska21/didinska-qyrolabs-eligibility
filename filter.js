#!/usr/bin/env node
/**
 * QyroLabs — Filter hasil eligibility (Node.js, zero dependency)
 * =================================================================
 * Bekerja OFFLINE atas file hasil yang SUDAH ada (hasil.txt dari
 * eligibility.js) — TIDAK memanggil server sama sekali, tidak cek ulang.
 *
 * Gunanya: hapus baris yang tidak ada balance-nya (total allocation 0 /
 * di bawah ambang) supaya hasil 34k address gampang dibaca/dipakai.
 *
 * Format input (persis hasil.txt dari eligibility.js):
 *   total allocation | address | base elig/tidak | qyro elig/tidak
 *   74 | 0x... | TIDAK | ELIG
 *   0  | 0x... | TIDAK | TIDAK
 *
 * Usage:
 *   node filter.js                                  # hasil.txt -> hasil-filter.txt
 *   node filter.js <input.txt> [output.txt]         # nama file bebas
 *   node filter.js hasil.txt --out bersih.txt       # nama output bebas
 *   node filter.js hasil.txt --in-place             # timpa file input langsung
 *   node filter.js hasil.txt --min 2                # simpan total >= 2 (default --min 1)
 *   node filter.js --selftest                       # tes offline parser/filter
 *
 * Exit code: 0 = sukses (termasuk hasil saringan kosong)
 *            2 = file input tidak ditemukan/tidak bisa dibaca/argumen salah
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const HEADER =
  "total allocation | address | base elig/tidak | qyro elig/tidak";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function parseAmount(firstCol) {
  if (typeof firstCol !== "string") return NaN;
  // Buang pemisah ribuan (1,250 / 1.250 / 1 250) + simbol mata uang bila ada.
  const cleaned = firstCol
    .trim()
    .replace(/\$?QYRO/gi, "")
    .trim()
    .replace(/[.,\s]/g, "");
  if (!/^-?\d+$/.test(cleaned)) return NaN;
  return Number(cleaned);
}

function isHeaderLine(line) {
  const t = line.trim().toLowerCase();
  return t.startsWith("total allocation") && t.includes("|");
}

/**
 * Saring isi file hasil.
 * @returns {{header:string, kept:string[], totalData:number, keptCount:number,
 *   deletedBalance:number, deletedBroken:number, totalAllocation:number}}
 */
export function filterContent(text, min = 1) {
  let header = HEADER;
  let headerSeen = false;
  const kept = [];
  let totalData = 0;
  let deletedBalance = 0;
  let deletedBroken = 0;
  let totalAllocation = 0;

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue; // baris kosong diabaikan
    if (isHeaderLine(line)) {
      if (!headerSeen) {
        header = line;
        headerSeen = true;
      }
      continue;
    }
    totalData++;
    const parts = line.split("|");
    if (parts.length < 2) {
      deletedBroken++;
      continue;
    }
    const amount = parseAmount(parts[0]);
    const address = (parts[1] || "").trim();
    if (!Number.isFinite(amount) || !ADDRESS_RE.test(address)) {
      deletedBroken++;
      continue;
    }
    if (amount >= min) {
      kept.push(line);
      totalAllocation += amount;
    } else {
      deletedBalance++;
    }
  }

  return {
    header,
    kept,
    totalData,
    keptCount: kept.length,
    deletedBalance,
    deletedBroken,
    totalAllocation,
  };
}

export function formatFilteredContent(result) {
  return [result.header, ...result.kept].join("\n") + "\n";
}

// ------------------------------------------------------------ selftest
function selftest() {
  const sample = [
    HEADER,
    "1,250 | 0x0000000000000000000000000000000000000001 | ELIG | ELIG",
    "74 | 0x0000000000000000000000000000000000000002 | TIDAK | ELIG",
    "1 | 0x0000000000000000000000000000000000000003 | ELIG | TIDAK",
    "0 | 0x0000000000000000000000000000000000000004 | TIDAK | TIDAK",
    "0 | 0x000000000000000000000000000000000000dEaD | TIDAK | ?",
    "baris rusak tanpa alamat sama sekali",
    "",
  ].join("\n");

  const r1 = filterContent(sample, 1);
  console.assert(r1.keptCount === 3, r1);
  console.assert(r1.deletedBalance === 2, r1);
  console.assert(r1.deletedBroken === 1, r1);
  console.assert(r1.totalAllocation === 1325, r1);
  console.assert(r1.totalData === 6, r1);
  const out1 = formatFilteredContent(r1);
  console.assert(out1.split("\n")[0] === HEADER, out1);
  console.assert(out1.endsWith("\n"), out1);
  console.assert(!out1.includes("0004"), out1);

  const r2 = filterContent(sample, 2);
  console.assert(r2.keptCount === 2, r2);
  console.assert(r2.totalAllocation === 1324, r2);
  console.assert(r2.deletedBalance === 3, r2);

  const allZero = [HEADER, "0 | 0x0000000000000000000000000000000000000004 | TIDAK | TIDAK"].join("\n");
  const r0 = filterContent(allZero, 1);
  console.assert(r0.keptCount === 0, r0);
  console.assert(formatFilteredContent(r0) === HEADER + "\n", r0);

  console.assert(parseAmount("1,250") === 1250);
  console.assert(parseAmount("1.250") === 1250);
  console.assert(parseAmount(" 74 ") === 74);
  console.assert(Number.isNaN(parseAmount("abc")));

  console.log("SELFTEST OK — parser + filter hasil (min, rusak, kosong) cocok ✔");
  return 0;
}

// ------------------------------------------------------------ main
function usage() {
  console.log(`QyroLabs — Filter hasil eligibility (offline, tanpa cek ulang ke server)

Pakai:
  node filter.js                                  # hasil.txt -> hasil-filter.txt
  node filter.js <input.txt> [output.txt]
  node filter.js hasil.txt --out bersih.txt
  node filter.js hasil.txt --in-place
  node filter.js hasil.txt --min 2                # default --min 1 (simpan >= 1)
  node filter.js --selftest

Yang disimpan hanya baris dengan total allocation >= min dan alamat EVM valid.
Header selalu dipertahankan. File asli TIDAK tertimpa kecuali --in-place.`);
}

function parseArgs(argv) {
  const positional = [];
  let out = null;
  let inPlace = false;
  let min = 1;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--selftest") return { selftest: true };
    if (a === "--help" || a === "-h") help = true;
    else if (a === "--in-place") inPlace = true;
    else if (a === "--out") {
      if (i + 1 >= argv.length) throw new Error("--out butuh nama file output");
      out = argv[++i];
    } else if (a === "--min") {
      if (i + 1 >= argv.length) throw new Error("--min butuh angka, mis. --min 2");
      const v = argv[++i];
      if (!/^\d+$/.test(v)) throw new Error(`--min tidak valid: "${v}" — harus angka bulat >= 0`);
      min = Number(v);
    } else if (a.startsWith("--")) {
      throw new Error(`Argumen tidak dikenal: ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length > 2) {
    throw new Error("Terlalu banyak argumen — formatnya: node filter.js <input.txt> [output.txt]");
  }
  if (out && positional.length > 1) {
    throw new Error("Nama output dobel: pakai --out saja ATAU argumen output posisional saja, jangan dua-duanya");
  }
  if (inPlace && (out || positional.length > 1)) {
    throw new Error("--in-place tidak bisa digabung dengan nama output lain");
  }
  return {
    selftest: false,
    help,
    input: positional[0] || "hasil.txt",
    output: positional[1] || null,
    out,
    inPlace,
    min,
  };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`Error: ${e.message}`);
    usage();
    return 2;
  }
  if (args.selftest) return selftest();
  if (args.help) {
    usage();
    return 0;
  }

  const inputPath = path.resolve(process.cwd(), args.input);
  const outputPath = args.inPlace
    ? inputPath
    : path.resolve(process.cwd(), args.out || args.output || "hasil-filter.txt");

  let text;
  try {
    text = fs.readFileSync(inputPath, "utf8");
  } catch (e) {
    console.error(`Error: file input tidak bisa dibaca: ${inputPath}`);
    console.error(`  (${e.code === "ENOENT" ? "file tidak ditemukan" : e.message})`);
    console.error(`  Pastikan kamu menjalankannya di folder tempat file hasil berada.`);
    return 2;
  }

  const result = filterContent(text, args.min);
  const content = formatFilteredContent(result);

  try {
    fs.writeFileSync(outputPath, content);
  } catch (e) {
    console.error(`Error: file output tidak bisa ditulis: ${outputPath} (${e.message})`);
    return 2;
  }

  const deletedTotal = result.deletedBalance + result.deletedBroken;
  console.log(`Filter hasil QyroLabs — hapus yang tidak ada balance-nya (offline, tanpa cek ulang)`);
  console.log(`Input              : ${inputPath}`);
  console.log(`Ambang simpan      : total allocation >= ${args.min}`);
  console.log(`Baris data terbaca : ${result.totalData}`);
  console.log(`Disimpan           : ${result.keptCount} baris`);
  console.log(
    `Dihapus            : ${deletedTotal} baris (balance 0/kurang dari ${args.min}: ${result.deletedBalance} · rusak: ${result.deletedBroken})`,
  );
  console.log(
    `Total allocation tersimpan: ${result.totalAllocation.toLocaleString("en-US")} $QYRO`,
  );
  if (result.keptCount === 0) {
    console.log(`Hasil saringan KOSONG — tidak ada baris dengan balance >= ${args.min}; file output hanya berisi header.`);
  }
  console.log(`File hasil         : ${outputPath}`);
  return 0;
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  main()
    .then((code) => process.exit(code ?? 0))
    .catch((e) => {
      console.error(`ERROR: ${e.message}`);
      process.exit(2);
    });
}
