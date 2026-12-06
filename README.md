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
node eligibility.js --selftest                 # tes codec + parser file offline
node eligibility.js 0xAlamatEVMMu              # cek (mode utama)
node eligibility.js --address 0xAlamatEVMMu --json
node eligibility.js --receipt <receiptId>      # cek status registrasi airdrop
node eligibility.js --file wallets.txt         # cek BANYAK wallet dari file
```

Setiap cek (batch maupun single) **otomatis menyimpan `hasil.txt`** di
folder tempat perintah dijalankan — isinya cuma tabel 4 kolom di bawah,
siap dibuka/dibagikan. Detail lengkapnya di bagian
[File hasil](#file-hasil-otomatis-hasilttxt-baru-v150).

Exit code: `0` = ELIGIBLE · `1` = TIDAK ELIGIBLE · `2` = BELUM TAHU /
cek belum lengkap / error (mis. alamat dipakai banyak akun →
*"Multiple accounts use this EVM address. Allocation requires review."*).

## Format hasil (format baru v1.2.0)

Hasil utama selalu 4 kolom ini, urutan persis ini, tanpa kolom lain
di tabel utama:

```
total allocation | address | base elig/tidak | qyro elig/tidak
```

Definisi per kolom:

- **total allocation** — `(game.allowed ? game.total : 0) + base.tokens`,
  angka $QYRO. Di tabel manusia pakai pemisah ribuan; di CSV mentah tanpa pemisah.
- **address** — alamat EVM lengkap `0x...` (bukan singkatan).
- **base elig/tidak** — `ELIG` bila `base.tokens > 0`; `TIDAK` bila Base
  berhasil dicek dan `tokens == 0`; `?` bila Base error/unavailable.
- **qyro elig/tidak** — `ELIG` bila game ada, `allowed === true`, dan
  `game.total > 0`; `TIDAK` bila game berhasil dicek dan hasilnya 0
  (total 0 / tidak found / `allowed=false`); `?` bila game error —
  termasuk *"Multiple accounts use this EVM address"* — jangan dipaksa
  jadi TIDAK, catatan errornya tampil di bawah tabel / kolom `error` ekspor.

Contoh output single (alamat acak baru, bukan akun siapa-siapa):

```
total allocation | address | base elig/tidak | qyro elig/tidak
0 | 0x06beddc65980f4199848df22d7f08c128116bec4 | TIDAK | TIDAK

═══ QYROLABS · CEK ELIGIBILITY / ALOKASI SEASON 01 ═══
... detail per sumber (XP, rank, tx Base) tetap ada di bawah baris ini ...
```

## Multi wallet dari file

Punya banyak wallet? Nggak usah cek satu-satu. Siapkan file daftar
alamat, lalu cek semuanya sekaligus — tetap read-only ke 2 serverFn
publik yang sama, dengan concurrency terbatas (default 3, bisa diatur
1–10) plus jeda kecil antar cek biar wajar.

Contoh `wallets.txt` (ada juga `wallets.example.txt` di repo ini):

```text
# baris komentar & baris kosong diabaikan
0xAlamatPertamaKamu
utama,0xAlamatKeduaKamu
cadangan 0xAlamatKetigaKamu
0xAlamatKeempatKamu # komentar sesudah alamat juga boleh
```

Format file yang didukung:

- **`.txt`** — satu alamat per baris: `0x...`, `label,0x...`,
  `label 0x...`, atau `0x... # komentar`.
- **`.csv`** — kalau ada header, kolom `address`/`wallet`/`evm` yang
  dipakai (kolom lain pertama jadi label); tanpa header, kolom yang
  mengandung alamat `0x...` yang diambil.
- **`.json`** — array string `["0x...", ...]`, array objek
  `[{"label": "utama", "address": "0x..."}]` / `[{"name": "...", "wallet": "0x..."}]`,
  atau objek `{"utama": "0x...", "cadangan": "0x..."}`.

Aturan mainnya:

- Alamat diambil pakai pola `0x` + 40 karakter hex. Baris/entri tanpa
  alamat valid dicatat sebagai **INVALID** — tidak crash, tidak dibuang
  diam-diam, dan ikut tampil di hasil + ringkasan.
- **Duplikat dicek sekali saja** (case-insensitive — alamat yang sama
  dengan checksum beda huruf besar/kecil tetap satu), label & urutan
  pertama yang dipertahankan.

Perintah batch:

```bash
node eligibility.js --file wallets.txt
node eligibility.js --batch wallets.txt                       # alias --file
node eligibility.js wallets.txt                               # nama file posisional juga bisa
node eligibility.js --file wallets.txt --json                 # output JSON {summary, results} (hasil.txt tetap tersimpan)
node eligibility.js --file wallets.txt --out custom.txt       # simpan ke custom.txt (menggantikan hasil.txt)
node eligibility.js --file wallets.txt --out hasil.json       # simpan hasil lengkap (JSON, menggantikan hasil.txt)
node eligibility.js --file wallets.txt --out hasil.csv        # simpan hasil lengkap (CSV, menggantikan hasil.txt)
node eligibility.js --file wallets.txt --no-out               # TANPA menyimpan file apa pun
node eligibility.js --file wallets.txt --concurrency 5        # paralel 5 (maks 10)
node eligibility.js --file wallets.txt --no-progress          # tanpa baris progress live
node eligibility.js --file wallets.txt --timeout 20           # timeout per percobaan (detik)
node eligibility.js --file wallets.txt --no-sort              # hasil urutan file asli (default: urut alokasi)
```

### Progress live (baru v1.3.0)

Dulu mode batch diam total sampai semua wallet selesai — kelihatan
seperti *stuck*, padahal satu panggilan bisa lama (2 serverFn per
wallet, retry + timeout). Sekarang:

- Begitu file selesai dibaca, langsung keluar `Mengecek N wallet...`
  (N = alamat unik valid yang akan dicek; duplikat/invalid disebut
  juga di baris itu bila ada).
- **Setiap wallet yang selesai langsung mencetak satu baris** yang
  menggulir ke bawah (bukan spinner yang ditimpa):

  ```
  [1/120] 0xAlamat... — TIDAK · 0 $QYRO
  [2/120] 0xAlamat... — ELIG · 1,250 $QYRO
  ```

  Nomor `[selesai/total]` selalu naik 1..N; urutan baris = urutan
  selesai (concurrency tetap jalan). Sesudah semua selesai, tabel
  final 4 kolom dicetak **terurut alokasi terbanyak dulu** (lihat
  bagian Urutan hasil di bawah) + ringkasan.
- **Heartbeat anti-stuck:** bila tidak ada wallet yang selesai selama
  ≥10 detik padahal batch masih jalan, keluar baris
  `... masih jalan: X/N selesai, Y sedang dicek`. Timer dimatikan
  begitu batch selesai, proses keluar normal (tidak menggantung).
- Mode `--json`: semua progress & heartbeat pergi ke **stderr**,
  stdout tetap JSON bersih yang bisa di-parse.
- `--no-progress` mematikan baris progress + heartbeat.

Soal kecepatan: khusus mode batch, timeout per percobaan diturunkan
jadi **15 detik × 2 percobaan** per sumber (mode single tetap
30 detik × 3). Alasannya jujur: serverFn publik ini terbukti menjawab
dalam hitungan detik pada uji-uji sebelumnya, jadi 30 dtk × 3 retry
× 2 sumber hanya bikin satu wallet busuk mendiamkan layar
bermenit-menit. Bisa diatur dengan `--timeout <detik>`. Vonis tidak
berubah gara-gara ini: wallet yang timeout tetap **BELUM TAHU**,
bukan TIDAK.

`--out` CSV kolomnya (format baru v1.2.0, menggantikan format lama):
`total_allocation,address,base_elig,qyro_elig,label,error` —
`base_elig`/`qyro_elig` isinya `ELIG` / `TIDAK` / `?`.
`--out` JSON & `--json` stdout: setiap result sekarang punya field datar
`total_allocation`, `base_elig`, `qyro_elig` (field lama lainnya tetap
dipertahankan).

### Urutan hasil (baru v1.4.0)

**Hasil akhir selalu diurutkan dari total allocation terbanyak ke
paling sedikit** — di tabel final, di `--out` CSV/JSON, dan di
`results[]` pada `--json`. Jadi yang paling besar selalu di atas,
tanpa perlu sortir manual. Bila totalnya sama, urutan file asli yang
dipertahankan (stable — alamatnya tidak diacak).

Yang **tidak** ikut diurutkan: baris progress `[i/N]` — itu urutan
selesai cek (siapa cepat, dia tampil dulu), memang begitu gunanya
sebagai penanda jalan. Yang diurutkan hanya hasil akhirnya.

Mau hasil persis urutan file sumber (misalnya untuk mencocokkan
baris per baris dengan `wallets.txt`)? Pakai `--no-sort`.

Contoh output batch (file sumbernya sengaja tidak urut — alamat nol
yang 74 $QYRO ada di baris ke-2 file, tapi naik ke baris pertama tabel):

```
Mengecek 4 wallet...
[1/4] 0x0000000000000000000000000000000000000000 — ELIG · 74 $QYRO
[2/4] 0x0357ccac4fe4633d95eddf2de1415f5d4f3c20fc — TIDAK · 0 $QYRO
[3/4] 0x000000000000000000000000000000000000dEaD — BELUM TAHU · 0 $QYRO
[4/4] 0xbd94e713cce4ef894dcc436ca996b46438ccecc4 — TIDAK · 0 $QYRO

total allocation | address | base elig/tidak | qyro elig/tidak
74 | 0x0000000000000000000000000000000000000000 | TIDAK | ELIG
0 | 0xbd94e713cce4ef894dcc436ca996b46438ccecc4 | TIDAK | TIDAK
0 | 0x000000000000000000000000000000000000dEaD | TIDAK | ?
0 | 0x0357ccac4fe4633d95eddf2de1415f5d4f3c20fc | TIDAK | TIDAK

Catatan error:
  0x000000000000000000000000000000000000dEaD — Multiple accounts use this EVM address. Allocation requires review.

RINGKASAN: total dicek 4 · ELIGIBLE 1 · TIDAK 2 · BELUM TAHU 1 · INVALID 0 · total alokasi semua wallet 74 $QYRO · total alokasi eligible 74 $QYRO
Hasil tersimpan: /folder/tempat/kamu/jalanin/hasil.txt
```

Output batch = baris-baris progress `[i/N]` dulu (di atas), lalu tabel utama 4 kolom saja (satu baris per wallet,
alamat lengkap, label tidak ditampilkan di tabel utama — label tetap
masuk file ekspor & JSON) + catatan error/INVALID di bawah tabel +
**RINGKASAN** di akhir: total dicek, ELIGIBLE berapa, TIDAK berapa,
BELUM TAHU berapa, INVALID berapa, total alokasi semua wallet, dan
jumlah alokasi dari yang eligible.

Exit code batch (beda dari mode single):

- `2` — ada BELUM TAHU / INVALID / error di batch itu, atau gagal menulis file hasil.
- `0` — bersih dan minimal 1 wallet ELIGIBLE.
- `1` — semua wallet TIDAK ELIGIBLE.

## File hasil otomatis: `hasil.txt` (baru v1.5.0)

Perintah utama sekarang cukup satu ini:

```bash
node eligibility.js --file wallets.txt
```

Layar menampilkan progress + tabel final + ringkasan, **dan** hasilnya
otomatis tersimpan sebagai file bernama persis **`hasil.txt`** di
current working directory (folder tempat kamu menjalankan perintah —
di VPS biasanya folder repo ini). Sesudah ringkasan keluar baris
penutup `Hasil tersimpan: <path absolut>/hasil.txt`.

Isi `hasil.txt` **bersih, hanya tabelnya saja** — tidak ada baris
progress, tidak ada ringkasan, tidak ada catatan error:

```text
total allocation | address | base elig/tidak | qyro elig/tidak
74 | 0x0000000000000000000000000000000000000000 | TIDAK | ELIG
0 | 0xbd94e713cce4ef894dcc436ca996b46438ccecc4 | TIDAK | TIDAK
0 | 0x000000000000000000000000000000000000dEaD | TIDAK | ?
```

- Urutannya sama seperti tabel final layar: total allocation
  terbanyak dulu (descending, stable); `--no-sort` = urutan file.
- Angka total allocation di file pakai **angka polos tanpa pemisah
  ribuan** (`1250`, bukan `1,250`) supaya gampang diparse/dijumlah ulang.
- `base`/`qyro` isinya `ELIG` / `TIDAK` / `?` sama seperti tabel layar.
- Mode **single** (`node eligibility.js 0x...`) ikut aturan sama:
  `hasil.txt` berisi header + 1 baris alamat itu. Mode `--receipt`
  tidak menulis file.

Aturan `--out` & `--no-out`:

- **`--out` menggantikan nama default.** `--out hasil.csv` hanya
  menulis CSV itu (tidak ada `hasil.txt`), `--out custom.txt` hanya
  menulis `custom.txt` itu, `--out hasil.json` hanya JSON itu.
- **`--no-out`** menjalankan batch/single **tanpa menyimpan file
  apa pun** (berguna untuk uji/CI).
- **`--json` tidak mematikan penyimpanan** — batch `--json` tetap
  menyimpan `hasil.txt`, kecuali ditambah `--no-out`.
- Bila penulisan file **gagal** (izin folder dsb), errornya ditampilkan
  apa adanya, tidak ada klaim "tersimpan", dan exit code jadi `2`.

`hasil.txt` (juga `hasil.csv`/`hasil.json`) sudah masuk `.gitignore` —
itu file hasil jalan, bukan sumber repo.

## Filter hasil — hapus yang tidak ada balance (baru v1.6.0)

Hasil 34k address itu sebagian besar baris `0` — susah dibaca manual.
`filter.js` menyaring file hasil yang **sudah ada**, murni **offline**:
tidak memanggil server, tidak cek ulang satu alamat pun.

```bash
node filter.js                                    # hasil.txt -> hasil-filter.txt
node filter.js hasil.txt bersih.txt               # nama file bebas
node filter.js hasil.txt --out bersih.txt         # sama, pakai flag
node filter.js hasil.txt --in-place               # timpa hasil.txt langsung sampai bersih
node filter.js hasil.txt --min 2                  # buang juga dust bernilai 1 (simpan >= 2)
node filter.js --selftest                         # tes offline parser/filter
```

Aturan filternya:

- Yang disimpan hanya baris dengan **total allocation >= ambang**
  (default `--min 1`, artinya yang `0` / tidak ada balance-nya dihapus)
  **dan** alamatnya valid `0x` + 40 hex.
- Baris header selalu dipertahankan sebagai baris pertama output,
  urutan baris tidak diubah (tetap descending dari checker).
- Baris rusak (tidak terparse / alamat rusak) ikut dihapus, tapi
  **dihitung dan dilaporkan** — tidak dibuang diam-diam.
- Layar melaporkan: baris data terbaca, disimpan berapa, dihapus
  berapa (rinci balance kurang vs rusak), dan total allocation dari
  yang disimpan.
- Bila semua baris `0`, file output tetap dibuat berisi header saja
  dan laporannya menyatakan jelas `0` yang disimpan (exit code tetap 0).
- File tidak ditemukan / argumen salah → exit code `2` + pesan jelas.

> **Peringatan:** jalankan filter di folder tempat `hasil.txt` berada
> (di VPS: folder repo ini). File asli **tidak** tertimpa kecuali kamu
> pakai `--in-place` — tanpa flag itu hasilnya masuk ke
> `hasil-filter.txt` (atau nama `--out` kamu), file aslinya utuh.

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

## Registrasi airdrop — `register.js` (v1.7.0; multi-X v1.8.0)

`eligibility.js` itu READ-ONLY. Untuk MENDAFTARKAN alamat yang ELIGIBLE
ada script terpisah: `register.js`. Registrasi di situs ternyata cuma
POST publik `{address, xUsername, receiptId}` (tanpa login, tanpa tanda
tangan, tanpa private key) — script ini memanggil fungsi yang sama,
lalu MEMVERIFIKASI hasilnya lewat fungsi receipt server.

**Deadline registrasi: 7 December 2026** (tertulis di bundle situs).

```bash
node register.js --file hasil.txt --x didinska0610 --limit 5   # run pertama: 5 dulu!
node register.js --file hasil.txt --x didinska0610             # lanjutkan sisanya
node register.js --file hasil.txt --x didinska0610 --dry-run   # lihat saja, tanpa kirim
node register.js --receipt-only <receiptId>                    # cek status 1 receipt
node register.js --selftest                                    # tes offline
```

### Mode multi-X (v1.8.0): `--x-file` + `--tail-x` + `--fallback-random`

Bila kamu punya beberapa akun X dan mau membagi beban registrasi:

```bash
cp x.example.txt x.txt    # isi username ASLI kamu di x.txt (sudah .gitignore!)
node register.js --file hasil.txt --x-file x.txt --tail-x <usernameEkor> --fallback-random --limit 10
node register.js --file hasil.txt --x-file x.txt --tail-x <usernameEkor> --fallback-random
```

Skemanya persis:

- **Head 1:1** — wallet ke-1..N (urutan file, alokasi terbesar dulu)
  memakai username ke-1..N dari `x.txt`, satu akun satu wallet.
- **Ekor** — semua wallet sesudah N memakai username `--tail-x` yang sama.
- **Fallback acak** (`--fallback-random`) — kita tidak tahu apakah
  server mengizinkan 1 username dipakai banyak wallet. Ujian alaminya
  adalah pemakaian ulang pertama username ekor. Bila server MENOLAK
  pemakaian ulang itu (pesan penolakan server apa pun, KECUALI pesan
  eligibility dan kecuali error jaringan/timeout), script mengumumkan
  pemicunya dengan pesan server persis, lalu wallet tersebut dan semua
  wallet berikutnya memakai **username acak yang di-generate per
  wallet**. Status fallback dicatat permanen di `registrasi.json`
  (`meta.fallbackRandom`), jadi rerun tidak mengulang tebakan.
- **Username tidak pernah diganti diam-diam** — username tiap alamat
  disimpan di state SEBELUM submit pertama dan selalu dipakai ulang
  pada rerun. Satu-satunya jalan menggantinya:
  `--force` + `--reassign-x` bersama.
- Ringkasan akhir berisi rincian TERCATAT/dilewati/gagal **per
  username**, dan baris khusus bila fallback aktif.
- `x.txt` berisi daftar akun aslimu: file itu masuk `.gitignore`;
  JANGAN commit, jangan kirim isinya ke mana pun.

### Mode tetesan `--drip` (v1.9.0) — menghadapi rate-limit server

Server membatasi jumlah registrasi ("Too many registrations. Please
try later.") — teramati batas per username ±18 plus batas global yang
jenuh sesudah ledakan percobaan. `--drip` menjalankan seluruh urutan
secara otomatis dengan jeda:

```bash
node register.js --file hasil.txt --x-file x.txt --tail-x <usernameEkor> --gen-prefix <prefix> --drip --drip-until 2026-12-07T23:00:00+07:00
```

- Batch diulang otomatis dengan **jeda adaptif**: sesudah run yang
  kena limit/gagal, jeda mulai **1 menit**; bila masih gagal, jeda
  naik bertingkat ×2 (1, 2, 4, 8, ... maks 30 menit); begitu ada
  kemajuan, jeda **reset ke 1 menit** seperti awal. Run berhenti dini
  sendiri begitu rate-limit muncul — alamat yang belum dicoba tidak
  tersentuh. Selama jeda ada animasi hitung mundur; tampilan berwarna
  (hijau TERCATAT, merah ERROR, kuning rate-limit) + progress bar —
  warna/spinner otomatis mati bila output diarahkan ke file.
- Sesudah username ekor terbukti mencapai limitnya, sisa ERROR
  dialihkan ke username generate pola `<prefix>` + angka / 1 kata
  bebas (maks 15 karakter), `--gen-per-user` alamat per username
  (default 15, di bawah batas per-username yang teramati).
- Ctrl-C aman kapan pun: state tersimpan per alamat, jalankan lagi
  perintah yang sama untuk melanjutkan persis dari titik terakhir.

### Proxy (v1.11.0): `--proxy` / `--proxy-file` / `--proxy-auto`

Bila limit server ternyata berbasis IP, ganti jalur keluar:

```bash
cp proxies.example.txt proxies.txt   # isi proxy aslimu (sudah .gitignore)
node register.js --file hasil.txt --x-file x.txt --tail-x <ekor> --gen-prefix <prefix> --drip --proxy-auto --proxy-file proxies.txt
```

- `--proxy http://user:pass@host:port` — satu proxy / gateway rotating
  (atau env `QYRO_PROXY`). `--proxy-file` — daftar 1/baris,
  **rotasi ke proxy berikutnya tiap run kena rate-limit**.
- `--proxy-auto` — direct dulu; proxy baru aktif sesudah rate-limit
  pertama (hemat kuota proxy berbayar).
- Kredensial proxy tidak pernah dicetak; yang tampil di log hanya
  `host:port`. Terowongan memakai CONNECT + TLS (fetch bawaan Node
  tidak mendukung proxy, jadi jalur proxy memakai https.request).

Cara pakai yang dianjurkan:

1. Jalan pertama pakai `--limit 5`, cek `registrasi.json` — 5 alamat
   itu harus berstatus `TERCATAT`. Baru lanjutkan tanpa `--limit`;
   rerun aman karena yang sudah `TERCATAT` dilewati otomatis
   (`ERROR`/`GAGAL_VERIF` dicoba lagi; `--force` memproses ulang semua).
2. `--file` menerima `hasil.txt` checker persis (urutan alokasi
   terbesar dulu dipertahankan), CSV hasil checker, atau daftar alamat
   polos 1/baris. `--x` boleh `@user`, `user`, atau URL x.com —
   dinormalisasi persis seperti situsnya.
3. Status per alamat jujur apa adanya: `TERCATAT` (submit diterima DAN
   receipt server cocok), `GAGAL_VERIF` (submit jalan tapi receipt
   tidak cocok/kosong), `ERROR` (server menolak — pesannya dicatat,
   mis. alamat tidak eligible memang ditolak server:
   *"This wallet is not eligible for the airdrop."*).
4. **`registrasi.json` = SIMPAN AMAN.** Isinya receiptId per alamat —
   itu bukti/kredensial registrasimu, dipakai saat claim dibuka
   (situs: *"Wallet ownership will be checked when claiming opens"*).
   Jangan dishare, jangan dikirim lewat chat; file ini sudah masuk
   `.gitignore` dan disimpan chmod 600.
5. Join Telegram + follow X tetap langkah manual di situs (di halaman
   situs pun keduanya cuma dilacak lokal oleh browser, bukan yang
   dikirim ke server — yang dikirim cuma alamat + username X).

Exit code: `0` bersih & ≥1 TERCATAT · `1` bersih tapi 0 TERCATAT ·
`2` ada gagal/INVALID/argumen error.

## Yang TIDAK dilakukan script ini

- **Checker (`eligibility.js`) tidak registrasi airdrop.** Registrasi
  adalah penulisan data dan rumahnya di `register.js` (bagian di atas).
- Tidak login, tidak membuat akun, tidak menyentuh wallet, tidak ada
  transaksi on-chain. Checker murni read-only; `register.js` hanya
  menulis registrasi airdrop itu sendiri.
- Tidak mengarang hasil: sumber yang gagal dicek dilaporkan apa adanya
  dan vonisnya jadi BELUM TAHU, bukan ditebak.

## Catatan jujur

Snapshot Season 01 sudah diambil (kata situs: Dec 1), claim token masih
TBA, dan $QYRO belum launch — angka alokasi ini catatan server proyek,
bukan jaminan nilai. Hash serverFn bisa berubah saat situs deploy ulang;
bila checker mulai error, cek `REA-FINDINGS.md` untuk cara REA ulangnya.
