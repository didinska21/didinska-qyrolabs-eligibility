# QyroLabs /eligibility — REA Findings

Tanggal: **2 Des 2026 ±18:11–18:16 WIB** · Target LIVE: `https://qyrolabs.space/eligibility`
Metode: skill **reverse-engineer-anything (REA)** — unduh bundle statis + REA CLI
`analyze-javascript-application` (summary) + grep manual + probe live read-only tanpa auth.
Status: **protokol eligibility TERBUKTI live** dengan alamat uji publik.

## Evidence REA

- REA CLI: `npx -y rea-agents@latest analyze-javascript-application <abs path rea-live/assets> --json`, exit 0.
- **Evidence ID (summary): `ev_1828ad9733ef1f170b67e0f9e3bfe593a010b45d67a0be9183c32af9992a1741`**
- Parent Evidence ID: `ev_10f1bee52185a3f4ab0a2029ea8a2fc47a0044b9fc19cd8f0d2c653bba65cdd3`
- Coverage REA: examined 337/337, `complete-within-view`.
- Batasan REA (dari outputnya sendiri, diringkas): analisis statis inert — bundle tidak dieksekusi REA; graph coverage tidak lengkap; alias selection dibatasi 512 state; fakta yang tidak tersedia tetap `unknown`, bukan bukti ketiadaan. Vonis perilaku di dokumen ini dikuatkan probe live terpisah (di bawah), bukan oleh REA saja.
- HTML live: HTTP 200, 36.535 byte, deployment `psr2.46489523-…`. Judul: `$QYRO Allocation Checker — QyroLabs`.

## Bundle live (16 file JS dari HTML /eligibility)

Bundle **berubah total** dari analisis 14 Nov 2026 — semua hash file baru, dan muncul file khusus `eligibility-CRv7APmc.js` (28.848 byte) yang dulu tidak ada. Folder mentah `rea-live/` sengaja tidak ikut repo (`.gitignore`); SHA-256 tiap file:

| File | SHA-256 |
|---|---|
| `_esm-E_xCDeU0.js` | `94409dfbedc0f186140bc65fc87eff957fffa9a733320d75e23cf72f387d8b93` |
| `arrow-right-Dlocd_6z.js` | `377ccd1e8fab132549247de798d0686cc8c708472883832863302a601bfb510e` |
| `auth-middleware-BJhk1KZq.js` | `b97657884ef68194cab21a51f575938f319e071c7723ca0cb06781158eb8aa77` |
| `check-DI4C1BaQ.js` | `5a3f42ec963b2645dec04d672db34a63188f3bb650a2400160fbbea454922789` |
| `createMiddleware-D-G3dL3Z.js` | `b3c6dcdc3ea2fc50404f81786f07b05a9e90c85e9033e042495c1cda3809286f` |
| **`eligibility-CRv7APmc.js`** | **`42927ab9330ccb7c06166c9b5bb5ab0f210cdf9bed2ab5decfa7eb50ccb30a54`** |
| `external-link-A_UtNASy.js` | `19601e685a8808f364e48dd7f0f864deb00b04be77d8d08d30ddc18f9090455a` |
| `index-DsfJdqfi.js` | `17092f8710690406c4099b4f7f9de6d2b05152a2987c16f57bc92f89d91c9e20` |
| `link-BiwbqNPX.js` | `816ba47a68b05d83834060caa87e060ea2d6ef43099631ddffaf1bdd73dc29cd` |
| `loader-circle-D-q-UjLe.js` | `3f04127facf1393fdb4c3a367bca886b3e4e05fee7d612ebe8e31f12044cdac9` |
| `qyro-logo-BCDB9WDq.js` | `97dc2aabd38299b4df1abec652b518511ec5ddb82c691cb3ad2dbfd85509a266` |
| `redirect-D2YulXhr.js` | `c1df900190b2877d555716eafa1f4261799ef8b2bd6fb064b420fcfc5c97d1b6` |
| `use-visited-link-CA4EGKc1.js` | `10085dacfae4259854e8abe2654d2e9c3ce4713097276420ad066482ca5f71e4` |
| `useRouterState-DxVJv3xP.js` | `a57fe6048b36eda96d85f3621d826ebdf3a2297c56db49b5bcf086cc29e01b9e` |
| `wallet-B5jM0Kmx.js` | `e3a81857272076cd8f5fa55072c9a3a50f0270c4b7ba09d816a62b3fb08e0c54` |
| `with-selector-DN3lmfWr.js` | `9d29281b51d389adff091c245fea50b6359abe66d98c7b89c5b44f5081dc54c7` |

Di seluruh 16 file hanya ada **7 hash serverFn 64-hex** — semuanya di `eligibility-CRv7APmc.js`. Hash dashboard lama `7268bb4e…` **tidak ada** di bundle halaman ini.

## Jawaban inti: eligibility itu apa?

**Kategori (d) + (a): cek by EVM/wallet address lewat serverFn BARU — publik, tanpa login.**
Bukan hitungan murni klien dari sesi login, dan bukan fungsi dashboard lama yang dipakai ulang untuk vonisnya.

Bukti dari HTML live (teks SSR):

> `$QYRO Allocation Checker` · meta description: *"Check your Season 01 $QYRO and Base active-user allocation. Register for the QyroLabs airdrop without signing in."* · *"EVM address lookup — Ethereum · EVM — Check EVM — Season 01 snapshot taken — No login required"* · Fase: `01 Snapshot Taken · Dec 1` → `02 Registration Open now` → `03 Token claim TBA · December` · Supply tetap 50.000.000 $QYRO · Claim TBA.

Bukti dari `eligibility-CRv7APmc.js` — definisi fungsi (cuplikan persis, dipadatkan):

```js
re = createServerFn({method:"POST"}).handler("2fd4b5113341bf76703358e42ee0fcb3d2881c877acc78b1ce119925434501e9")
ie = createServerFn({method:"POST"}).handler("017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2")
E  = createServerFn({method:"POST"}).handler("47ce1ab0de6bb548a0389b52ddf4f8f1745f0c9aa1d2861218248eb44ba77321")
ue = createServerFn({method:"POST"}).handler("6241b492ccb92b52c48bba45948928d5e69bacbd7b2201f3d1555e2145d2294c")
// 3 fungsi lain DIBUAT tapi TIDAK dipakai komponen eligibility:
//   createServerFn({method:"POST"}).middleware([authMiddleware])
//     .handler("9fd49d79603399a15fc858e9b9071e3d75bb3733692102cd363d2e1f0f09175e")
//     .handler("3cce7cedff5ab017c46286b8f5c7af99049ef5e0302eb9ed47970b9116e8a9b3")
//     .handler("8dcbc926cf38a4ee5def9a84bfc559fb2b2632e2341c032eac9206021d27ca91")
```

Empat fungsi yang dipakai **tanpa** `.middleware([auth])` → publik. Itu cocok dengan klaim "without signing in" dan terbukti di probe live (200 tanpa header Authorization).

Alur cek di komponen halaman (fungsi `J(address)`):

```js
let [n, a] = await Promise.allSettled([
  gameFn({data:{address:r}}),   // re / 2fd4…
  baseFn({data:{address:r}}),   // ue / 6241…
]);
```

Validasi alamat di klien: viem `isAddress(r, {strict:false})`, pesan error persis
`"Enter a valid 42-character EVM address starting with 0x."`
Tombol "Connect EVM" hanya mengambil alamat dari `window.ethereum`
(`eth_requestAccounts`) lalu menjalankan lookup yang sama — tidak ada tanda tangan, tidak ada login Supabase di alur cek.

## Peta endpoint eligibility

| Fungsi | Method | Hash penuh | Input | Output (terbukti) |
|---|---|---|---|---|
| **Season 01 / game allocation** | POST | `2fd4b5113341bf76703358e42ee0fcb3d2881c877acc78b1ce119925434501e9` | `{address}` | `{allowed, found, address, xp, total}` |
| **Base active-user allocation** | POST | `6241b492ccb92b52c48bba45948928d5e69bacbd7b2201f3d1555e2145d2294c` | `{address}` | `{address, transactions, tokens, blockNumber(string), checkedAt(ISO)}` |
| Receipt / status registrasi | POST | `017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2` | `{receiptId}` | objek registrasi dgn `wallet_address`, `x_username` (klien membandingkan `wallet_address` dgn alamat aktif) |
| **Registrasi airdrop (WRITE — tidak dipakai checker ini)** | POST | `47ce1ab0de6bb548a0389b52ddf4f8f1745f0c9aa1d2861218248eb44ba77321` | `{address, xUsername, receiptId}` | objek registrasi yang sama |

Protokol transport **sama persis** dengan protokol lama (ANALYSIS.md 14 Nov):
`POST https://qyrolabs.space/_serverFn/<hash>`, header `x-tsr-serverFn: true`,
`Origin: https://qyrolabs.space`, `Referer: https://qyrolabs.space/`,
body amplop seroval `{"t":<node>,"f":0,"m":[]}` dengan payload `{data: …}`.
Probe live: tanpa Origin → **403** (`error code: 1010`); dengan Origin + tanpa auth → **200**.

## Rumus vonis (persis kode klien)

```js
// eligibility-CRv7APmc.js
ae = 5e3;
function oe(e, t) {
  let n = (e?.total ?? 0) + (t?.tokens ?? 0);
  return { total: n, eligible: n > 0, checked: e !== null || t !== null, complete: e !== null && t !== null };
}
// di komponen:
Y = V?.allowed ? V : null;          // V = hasil game; allowed=false -> dianggap unavailable
Q = oe(Y, c);                        // c = hasil Base
xe = checking ? "Checking" : Q.checked ? (Q.eligible ? "Eligible" : Q.complete ? "Not eligible" : "Incomplete") : "Not checked";
be = Y?.found ? Math.min(100, Y.xp / ae * 100) : undefined;  // progress vault seal saja
```

Jadi syarat ELIGIBLE yang **benar-benar tertulis di bundle** cuma satu:
**`total = game.total + base.tokens > 0`, dengan kedua sumber berhasil terbaca (`complete`).**
Tidak ada ambang XP minimum untuk eligibility di kode klien. Bagaimana server menghitung
`game.total` dari XP dan `base.tokens` dari transaksi Base **tidak ada di bundle (unknown — logika server)**.

Kasus khusus yang tertulis di klien & terbukti live: bila hasil game error
`"Multiple accounts use this EVM address. Allocation requires review."`,
klien menampilkan pesan itu dan sumber game dianggap gagal → vonis tidak lengkap.

## Angka & tier yang tertulis di bundle

- **Rank XP halaman eligibility** (array `H`, beda dari badge lama):
  `Initiate 0 · Operator 10.000 · Vanguard 25.000 · Architect 50.000 · Genesis 100.000`.
  (Badge lama di ANALYSIS.md: Rookie 1k · Neon Striker 10k · Vanguard 30k · Elite Ace 50k · Qyro Legend 100k — jangan dicampur.)
- `ae = 5000`: penyebut progress bar vault seal (`xp/5000*100`, cap 100%) — **bukan** syarat eligibility.
- Langkah progres animasi cek: `Reading XP ledger · Verifying game record · Counting referrals · Computing allocation` (teks UI saja).
- Supply 50.000.000 $QYRO, snapshot Season 01 diambil (situs: Dec 1), claim TBA Desember.

## Registrasi airdrop (konteks, bukan cek)

Muncul hanya bila `eligible && complete && address ada && belum ada receipt`
(`ye = !r && !checking && Q.eligible && Q.complete && !!X`):

- Deadline tertulis: **7 December 2026** (`<time dateTime="2026-12-07">`).
- Step 1: join Telegram `https://t.me/QyroLabs` · Step 2: follow X `https://x.com/QyroLabsofc` (keduanya dilacak lokal via visited-link, bukan verifikasi server di klien) · Step 3: username X, dinormalisasi fungsi `D()`: buang `https://(www.)(x|twitter).com/` dan `@`, lalu wajib regex `^[A-Za-z0-9_]{1,15}$` (lowercase).
- `receiptId`: UUID yang disimpan persisten di `localStorage` key `qyro-airdrop-receipt:<address-lowercase>`; saat alamat aktif berubah, klien memanggil fungsi receipt untuk memeriksa registrasi lama.
- Teks sesudah daftar: *"Registration noted. Claim: TBA. Wallet ownership will be checked when claiming opens."*

## Probe live read-only (2 Des 2026, tanpa auth, tanpa login)

| Alamat uji | Game `2fd4…` | Base `6241…` | Vonis oe() |
|---|---|---|---|
| `0x0000…0000` | `allowed:true, found:true, xp:7338, total:74` | `transactions:8, tokens:0` | ELIGIBLE (74) — alamat nol ternyata terdaftar sebagai `ethereum_address` 1 akun; ini data server, bukan karangan |
| `0x0000…dEaD` | **error** Multiple accounts | `transactions:0, tokens:0` | BELUM TAHU / review |
| `0x1111…1111` | **error** Multiple accounts | `transactions:0, tokens:0` | BELUM TAHU / review |
| Alamat acak baru (dibuat lokal saat uji checker) | `allowed:true, found:false, xp:0, total:0` | `transactions:0, tokens:0` | TIDAK ELIGIBLE (0), complete |

Artinya: `found` menandai alamat itu tersimpan sebagai `ethereum_address` di profil QyroLabs;
`xp`/`total` adalah snapshot Season 01 untuk profil itu. Alamat generik yang dipakai banyak
akun (dead/111…) ditolak server dengan jalur review.

## Yang TIDAK ditemukan / unknown (jujur)

- Rumus server `XP -> total $QYRO` dan `transaksi Base -> tokens`: tidak ada di bundle klien.
- Makna persis `allowed:false` (belum ada respons live yang menunjukkannya): klien memperlakukannya sebagai sumber unavailable; penyebab servernya unknown.
- Tiga hash ber-auth-middleware (`9fd49d…`, `3cce7c…`, `8dcbc9…`) dibuat di file ini tapi tidak dipanggil komponen eligibility — identitasnya tidak ditentukan dari bundle halaman ini.
- Apakah registrasi (`47ce1a…`) memverifikasi follow/join beneran di server: tidak bisa dibuktikan dari bundle klien; checker ini sengaja tidak memanggilnya.

## Addendum REA ulang — 6 Des 2026 (untuk register.js)

REA ulang bundle live `https://qyrolabs.space/eligibility` pada
6 Des 2026 ±21:14 WIB (HTML 37.944 byte, HTTP 200):

- File eligibility berubah nama: `eligibility-C471ul5v.js`
  (33.675 byte, SHA-256 `46992a445949a557659e7c67380d1474d23744019e673a4faa9d83f2ea353b08`),
  menggantikan `eligibility-CRv7APmc.js` 2 Des. `index-*.js` juga baru.
- **Hash serverFn registrasi TIDAK berubah:** `47ce1ab0de6bb548a0389b52ddf4f8f1745f0c9aa1d2861218248eb44ba77321`.
  **Hash receipt TIDAK berubah:** `017a8c071de4a0d86c526575b62c36117ab84d1f7f16df0b280aee4a97bbc3b2`.
  Hash game `2fd4b511…` & base `6241b492…` juga sama.
- Input registrasi terkonfirmasi persis di bundle baru:
  `n({data:{address:e, xUsername:s, receiptId:i}})`, receiptId dari
  localStorage `qyro-airdrop-receipt:<address-lowercase>` atau
  `crypto.randomUUID()`. Receipt dicek klien dengan
  `n?.wallet_address === e`.
- Fungsi normalisasi username di bundle baru bernama `O()`:
  `trim -> replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i,"") ->
  replace(/^@/,"") -> replace(/[/?].*$/,"")` lalu
  `/^[A-Za-z0-9_]{1,15}$/` ? lowercase : null. register.js menyalinnya persis.
- Muncul 2 serverFn BARU (bukan jalur registrasi): `94fbffd5792aeddf6e3ada127545d244bf433bf4d70fa6788b9a99edbf760842`
  dan `cdb0ba642eb4a1a3e8df131fb64d3f1b8400d762ea219248b9e6f831e90cd91a`
  — dipakai komponen penghubung wallet klaim sekunder
  (`function le({address, claimWallet, onLinked})`). Tidak dipakai register.js.

### Probe live register.js (6 Des 2026, SATU panggilan, sesuai izin)

- Alamat acak baru dibuat lokal: `0x3bd0ce3437bbad85194220e0ffa2cef0c0615669`
  (pasti tidak eligible), username probe `potato_probe_1`,
  receiptId `f220095d-82ca-4efb-aa61-cb3c70e1470c`.
- Submit registrasi → server MENOLAK dengan error persis:
  **`This wallet is not eligible for the airdrop.`**
  Artinya server MENEGAKKAN eligibility saat registrasi — alamat tidak
  eligible tidak bisa didaftarkan, dan respons errornya berupa
  `__error__` seroval seperti jalur cek.
- Receipt untuk receiptId probe itu sesudahnya → **`null`**
  (tidak ada registrasi tersimpan di server; konsisten dengan
  penolakan submit).
- Registrasi alamat ELIGIBLE beneran belum teruji live — terjadi
  pertama kali saat pemakai menjalankan register.js dengan --limit kecil.

## Batasan

- Analisis statis + probe publik saja: tidak login, tidak memakai token/cookie siapa pun, tidak submit registrasi, tidak ada transaksi on-chain.
- Hash serverFn bisa berubah lagi pada deploy berikutnya (bundle 2 Des ini sudah beda total dari 14 Nov). Bila checker mulai error, ulangi REA dan perbarui hash di `eligibility.js`.
- $QYRO belum launch/claimable menurut situs sendiri; angka alokasi adalah catatan server proyek, bukan aset yang sudah dimiliki.
