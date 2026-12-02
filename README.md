# QyroLabs — Cek Eligibility / Alokasi $QYRO Season 01 (Node.js)

Checker kecil **zero dependency** (Node ≥ 18, cuma `fetch` bawaan) untuk
halaman https://qyrolabs.space/eligibility — hasil REA atas bundle live
2 Des 2026. Temuan lengkap, bukti bundle, dan hash serverFn ada di
[`REA-FINDINGS.md`](./REA-FINDINGS.md).

## Fakta utamanya dulu

Cek eligibility QyroLabs **tidak butuh login dan tidak butuh token**.
Situsnya sendiri menulis *"without signing in"* dan *"No login required"*.
Yang dicek adalah **alamat EVM publik** kamu, dari 2 sumber:

1. **QyroLabs Season 01** — alamatmu ketemu nggak di snapshot profil
   (field `ethereum_address`), berapa XP-nya, berapa alokasi `total`-nya.
2. **Base active-user** — aktivitas alamatmu di Base, jadi `tokens`.

Vonis persis seperti kode situsnya:

```
total = QyroLabs.total + Base.tokens
ELIGIBLE bila total > 0 dan kedua sumber berhasil dicek
```

Rank XP di halaman eligibility: Initiate 0 · Operator 10K · Vanguard 25K ·
Architect 50K · Genesis 100K. (Ini rank tampilan halaman eligibility —
beda dari tier badge lama.)

## Jalanin

```bash
node eligibility.js --selftest                 # tes codec offline
node eligibility.js 0xAlamatEVMMu              # cek (mode utama)
node eligibility.js --address 0xAlamatEVMMu --json
node eligibility.js --receipt <receiptId>      # cek status registrasi airdrop
```

Exit code: `0` = ELIGIBLE · `1` = TIDAK ELIGIBLE · `2` = BELUM TAHU /
cek belum lengkap / error (mis. alamat dipakai banyak akun →
*"Multiple accounts use this EVM address. Allocation requires review."*).

Contoh output (alamat acak baru, bukan akun siapa-siapa):

```
═══ QYROLABS · CEK ELIGIBILITY / ALOKASI SEASON 01 ═══
EVM address : 0xac04…
Vonis       : TIDAK ELIGIBLE
Total       : 0 $QYRO
  • QyroLabs Season 01 : tidak ditemukan di snapshot (0 $QYRO) · XP 0 · rank Initiate …
  • Base active-user   : 0 $QYRO · 0 tx di Base …
```

## Mode akun (opsional, `--account`)

Kalau kamu nggak hafal alamat EVM yang kamu daftarkan di profil QyroLabs,
mode ini membaca dashboard pakai token sesimu, mengambil `ethereum_address`
dari profil, lalu mengeceknya lewat jalur publik di atas.

Ambil token sesi di browser yang sudah login https://qyrolabs.space/ —
DevTools (F12) → Console:

```js
const s = JSON.parse(localStorage.getItem('sb-zxoxvhbhazkkybhfbozu-auth-token'));
console.log(s.access_token); console.log(s.refresh_token);
```

Isi `.env` (salin dari `.env.example`, jangan kirim token lewat chat,
jangan di-commit — sudah masuk `.gitignore`):

```
QYRO_ACCESS_TOKEN=...
QYRO_REFRESH_TOKEN=...
```

Lalu:

```bash
node eligibility.js --account
```

access_token umurnya pendek (±1 jam); script memperbaruinya sendiri
pakai refresh_token (rotasi Supabase) dan menyimpan hasilnya balik ke
`.env` dengan chmod 600, sama seperti versi Python lamanya.

## Yang TIDAK dilakukan script ini

- **Tidak registrasi airdrop.** Fungsi registrasi di situs
  (`{address, xUsername, receiptId}`, deadline 7 Des 2026 di bundle) itu
  penulisan data — lakukan manual di halaman /eligibility kalau vonismu
  ELIGIBLE: join Telegram, follow X, isi username X.
- Tidak login, tidak membuat akun, tidak menyentuh wallet, tidak ada
  transaksi on-chain. Semua panggilan di sini read-only.
- Tidak mengarang hasil: sumber yang gagal dicek dilaporkan apa adanya
  dan vonisnya jadi BELUM TAHU, bukan ditebak.

## Catatan jujur

Snapshot Season 01 sudah diambil (kata situs: Dec 1), claim token masih
TBA, dan $QYRO belum launch — angka alokasi ini catatan server proyek,
bukan jaminan nilai. Hash serverFn bisa berubah saat situs deploy ulang;
bila checker mulai error, cek `REA-FINDINGS.md` untuk cara REA ulangnya.
