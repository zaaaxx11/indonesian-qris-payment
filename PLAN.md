# Plan: QRIS Gateway Open Source (ShopeePay + GoPay)

Tanggal: 1 Januari 2027
Status: rencana, menunggu ACC owner sebelum build
Konsumen pertama: Azezmen.id billing (Plus Rp39.000, Pro Rp79.000 per 30 hari)

## 1. Tujuan

Membangun gateway QRIS self-hosted open source yang lebih baik dari referensi yang ada:

- Dua provider saja: **ShopeePay Merchant** dan **GoPay Merchant (GoBiz)**.
- Deteksi pembayaran lewat sesi login merchant milik pengguna sendiri (OTP atau token sesi), read-only.
- QRIS dinamis EMVCo per invoice dengan kode unik.
- **Round robin antar akun/store merchant** milik pengguna untuk membagi beban polling dan transaksi, lengkap dengan health check, cooldown, dan circuit breaker. Tanpa batas harian, akun berjalan sampai provider mendorong balik lalu cooldown.
- Webhook bertanda tangan HMAC ke aplikasi pengguna, API key, dashboard admin, mode simulasi untuk testing.
- Diunggah ke GitHub publik supaya bisa dipakai semua orang, self-hosted di server masing-masing. Tidak ada layanan SaaS terpusat yang memegang token orang lain.

Bukan tujuan:

- Bukan PSP berlisensi dan tidak mengklaim resmi. Disclaimer unofficial wajib tampil di README dan dashboard.
- Tidak ada fungsi withdraw, refund, atau ubah pengaturan akun merchant. Read-only secara kode, bukan sekadar janji.
- Tidak membuat akun merchant palsu dan tidak mengakali batasan provider. Round robin hanya membagi beban antar akun sah milik pengguna dengan batas yang dihormati, bukan menyembunyikan pelanggaran.

## 2. Referensi yang sudah ditemukan

| Referensi | Yang bisa dipelajari | Kelemahan yang kita perbaiki |
| --- | --- | --- |
| AlfinAI/QrisMerchantID (Python) | SDK dua provider: GoPay OTP/email, merchants, transactions, payouts, watcher; ShopeePay OTP/token B:, stores, feed transaksi, watcher. Endpoint ditelusuri dari capture, test offline. | Library saja, bukan gateway. Tidak ada invoice, webhook, dashboard, round robin, multi-akun. |
| rndsa/paygate | Gateway self-hosted ShopeePay + GoPay, QRIS dinamis, SQLite, webhook. | Deteksi Shopee lewat headless browser Playwright, berat dan rapuh terhadap perubahan UI. |
| Xeondra133/shopeepayfix | Gateway Shopee stateless, multi-token routing, cek mutasi dipicu checkout aktif. | Shopee saja, stateless sehingga tidak ada invoice persisten, idempotency, dan rekonsiliasi. Token dikirim per request. |
| ardianryan/qbiz-qrisdinamis | Gateway GoPay self-hosted, webhook HMAC, alert multi-channel. | GoPay saja, sebagian lewat Puppeteer scraping, fokus QRIS Food Merchant. |
| QRIS Gateway laboon.id (docs) | Desain GoBiz Link: OTP sekali, sesi terenkripsi AES-256-GCM, poller hanya saat ada transaksi belum bayar, degradasi anggun saat sesi putus. | Layanan terpusat pihak ketiga, token pengguna disimpan di server mereka. Kita self-hosted. |
| Spesifikasi EMVCo MPM | Format TLV, tag 01 statis 11/dinamis 12, tag 54 nominal, tag 63 CRC16-CCITT. | QRIS adalah profil nasionalnya: mata uang 360, negara ID, identifier ID.CO.QRIS.WWW. |

Pelajaran kunci dari referensi:

- ShopeePay: dua jalur auth, OTP programatik (butuh data telemetri perangkat dari browser sendiri, tanpa itu OTP bisa tidak dikirim diam-diam) atau token sesi manual berawalan B: dari portal partner. Nominal dalam rupiah utuh. Sesi bisa di-refresh, kode error tertentu berarti login ulang.
- GoPay/GoBiz: login OTP atau email+password, sesi access+refresh token, feed transaksi merchant-analytics dengan status SETTLEMENT/CAPTURE/REFUND, nominal dalam sen (minor unit) sehingga konversi uang harus eksplisit per provider.
- Polling yang sopan: hanya saat ada invoice pending, interval sekitar 10 detik, nol request saat sepi.
- Watcher yang benar: seed transaksi lama sebagai sudah terlihat, hanya transaksi baru berstatus selesai yang dicocokkan, ID transaksi disimpan anti-replay.

## 3. Arsitektur

```text
Aplikasi pengguna (mis. Azezmen)
        |  REST API + API key            ^  Webhook HMAC payment.paid
        v                                |
+-------------------------------------------------------------+
| QRIS Gateway (self-hosted, satu binary / Docker)            |
|                                                             |
|  API layer        Invoice service      Webhook dispatcher   |
|  Admin dashboard  Order state machine  Retry + dead letter  |
|                                                             |
|  Account pool (round robin)                                 |
|   - health, cap harian, cooldown, circuit breaker           |
|   - alokasi kode unik per akun                              |
|                                                             |
|  Provider adapter        Provider adapter                   |
|   ShopeePay (read-only)   GoPay/GoBiz (read-only)           |
|                                                             |
|  EMVCo QRIS engine       SQLite (default) / PostgreSQL      |
|  Enkripsi sesi AES-GCM   Audit log                          |
+-------------------------------------------------------------+
        | polling mutasi hanya saat invoice pending
        v
Portal merchant ShopeePay / GoBiz (sesi milik pengguna)
```

Pilihan stack yang diusulkan:

- **Go** untuk gateway: satu binary, ringan di VPS kecil, sejalan dengan zoyagateway yang sudah Go. Alternatif TypeScript/Fastify bila owner lebih suka ekosistem JS.
- SQLite sebagai default supaya instalasi semudah satu perintah, PostgreSQL opsional untuk skala besar.
- Dashboard admin server-rendered ringan, tanpa build frontend berat.
- Docker image resmi + docker-compose contoh.
- SDK menyusul setelah API stabil: TypeScript, PHP (Laravel), Python.

## 4. Round robin antar akun QRIS (fitur opsional)

Round robin hanya fitur, bukan syarat. Pengguna boleh mendaftarkan satu akun saja, satu jenis payment saja (ShopeePay saja atau GoPay saja), dan gateway berjalan penuh: pool berisi satu node selalu memilih node itu. Round robin baru terasa manfaatnya saat pengguna mendaftarkan dua akun atau lebih.

Setiap akun/store merchant yang didaftarkan pengguna menjadi satu node di pool:

- Data per node: provider, nama merchant, NMID, payload QRIS statis, sesi terenkripsi, status health, batas transaksi dan nominal harian yang diatur pengguna, cooldown sampai kapan.
- Pemilihan node per invoice: weighted round robin di antara node sehat yang tidak sedang cooldown. Invoice menempel (sticky) ke node terpilih sampai lunas atau kedaluwarsa, karena QR yang ditampilkan adalah QR node itu.
- Kode unik dialokasikan per node, sehingga dua invoice di node berbeda boleh memakai total yang sama tanpa tabrakan pencocokan. Untuk Azezmen kode unik tetap random +Rp100 sampai +Rp200 sesuai keputusan owner.
- Polling dikelompokkan per node dan hanya untuk node yang punya invoice pending. Interval dasar 10 detik dengan jitter, backoff eksponensial saat error, berhenti total saat tidak ada invoice pending.
- Circuit breaker: respons 401/403 beruntun atau sesi kedaluwarsa menandai node tidak sehat, invoice baru dialihkan ke node lain, owner diberi tahu untuk login ulang. Invoice pending di node sakit tetap bisa di-approve manual.
- Batas harian dan cooldown adalah rem yang disengaja: tujuannya membagi beban secara wajar antar akun sah, bukan menembus batas provider.

## 5. API yang disediakan

Untuk aplikasi pengguna, semua dengan API key dan idempotency key:

- `POST /v1/invoices` buat invoice: nominal, referensi eksternal, masa berlaku, callback URL opsional. Respons: ID invoice, total termasuk kode unik, payload QR dinamis, gambar QR, provider dan merchant yang terpilih, waktu kedaluwarsa.
- `GET /v1/invoices/:id` status invoice: pending, paid, expired, cancelled.
- `POST /v1/invoices/:id/cancel` batalkan invoice pending.
- Webhook `payment.paid`, `invoice.expired`, `invoice.cancelled` dengan tanda tangan HMAC-SHA256, timestamp anti-replay, retry bertahap, dan log pengiriman.
- Mode simulasi: invoice sandbox yang bisa dilunasi lewat endpoint simulasi, untuk testing integrasi tanpa uang asli.

Untuk admin (dashboard dan API admin terpisah):

- Kelola akun merchant: tambah akun, unggah atau tempel QRIS statis, tautkan sesi lewat OTP atau token manual, lihat health, nonaktifkan node.
- Daftar invoice dan transaksi mutasi yang cocok, approve manual dengan alasan tercatat, antrean rekonsiliasi untuk pembayaran tak cocok.
- Kelola API key aplikasi, webhook secret, dan audit log.

## 6. Keamanan

- Token sesi merchant dienkripsi AES-256-GCM dengan kunci dari environment, tidak pernah dikembalikan endpoint mana pun, tidak masuk log, tidak masuk Git.
- Provider adapter read-only dengan allowlist endpoint: hanya daftar store/merchant dan feed transaksi. Tidak ada kode withdraw/refund/settings.
- API key disimpan sebagai hash, webhook ditandatangani HMAC dengan timestamp, verifikasi contoh disediakan di docs.
- Rate limit di API gateway sendiri, OTP request dibatasi ketat karena setiap panggilan mengirim SMS/WhatsApp asli.
- CI: unit test, secret scan, dependency audit, build Docker. Rilis bertanda tangan checksum.
- Dokumen SECURITY.md dan disclaimer unofficial: bukan afiliasi Shopee/Sea Group atau GoTo/GoPay, API tidak resmi bisa berubah dan berisiko terhadap ketentuan layanan provider, pakai akun sendiri, risiko ditanggung pengguna.

## 7. Fase build

Fase 0, audit referensi (sebelum kode):

- Audit QrisMerchantID dan shopeepayfix: ke mana token dikirim, endpoint apa saja yang dipanggil, lisensi masing-masing. Kita menulis kode sendiri dari pemahaman protokol, tidak menyalin kode berlisensi tidak kompatibel.
- Bekukan kontrak API dan skema data, tulis ADR stack dan lisensi.

Fase 1, inti EMVCo + invoice:

- Parser dan generator QRIS dinamis dengan fixture test, termasuk payload Azezmen yang sudah terbukti scan Rp39.158.
- Invoice service, state machine, alokasi kode unik, kedaluwarsa, cancel, mode simulasi.
- API key, webhook HMAC dengan retry.

Fase 2, provider ShopeePay:

- Auth token manual B: dulu (paling stabil), lalu OTP bila telemetri perangkat terbukti jalan di akun owner.
- Daftar store, feed transaksi ternormalisasi, watcher seed/poll/match, refresh sesi, health dan circuit breaker.
- Uji pembayaran asli nominal kecil ujung ke ujung.

Fase 3, provider GoPay/GoBiz:

- Login OTP dan email+password, cache sesi dan refresh, merchant search, feed analytics, konversi sen ke rupiah yang eksplisit.
- Watcher yang sama, uji pembayaran asli nominal kecil.

Fase 4, pool round robin + dashboard:

- Multi-akun dua provider, weighted round robin, cooldown, sticky invoice.
- Dashboard admin: akun, health, invoice, rekonsiliasi, approve manual, audit log.

Fase 5, rilis publik GitHub:

- README bilingual Indonesia/Inggris, docs instalasi Docker dan binary, contoh integrasi, disclaimer, lisensi.
- Repo publik di github.com/zaaaxx11, rilis v0.1.0 dengan image Docker.
- Azezmen billing menjadi konsumen pertama lewat feature flag, checkout publik tetap terkunci sampai tes pembayaran asli lulus.

Fase 6, SDK dan komunitas:

- SDK TypeScript, PHP/Laravel, Python.
- Template issue, panduan kontribusi, changelog, kebijakan versi endpoint provider yang berubah.

## 8. Keputusan yang butuh owner

1. Nama proyek dan repo. Usulan: `qris-gateway` atau nama brand sendiri.
2. Stack: Go (usulan) atau TypeScript.
3. Lisensi: MIT atau Apache-2.0.
4. Auth Shopee pertama: token manual B: dulu, atau langsung kejar OTP.
5. Akun GoPay Merchant untuk pengujian Fase 3 sudah ada atau perlu daftar.

## 9. Referensi tambahan (1 Januari 2027)

- alhifnywahid/merchantid: toolkit TypeScript zero-dependency untuk GoPay dan ShopeePay, registry adapter provider, CLI binding QRIS. Bukti stack TS bisa ramping tanpa dependency runtime.
- kaivyy/kaigobiz: gateway GoBiz TypeScript Node 22, node:sqlite WAL, unique code add/subtract, reconciler dengan jitter dan single-flight, QRIS Studio jsQR plus fallback Python.
- mrtheo-hub/shinzu-payment-gateway: GoPay saja, satu proses Node.js plus satu file SQLite, RAM sekitar 40 sampai 70 MB, unique code Rp1 sampai Rp499, webhook HMAC retry sampai 10 kali, simulator browser.
- dasepmoch/shopee-merchant-api-unofficial: gateway Shopee read-only ditulis ulang dalam Python, struktur qris.py dan shopee.py terpisah.
- Karuhun QRIS (SaaS): multi-tenant ShopeePay dan GoPay, webhook payment.success HMAC dengan delivery ID stabil dan retry, SDK TypeScript dan PHP/Laravel, plugin WooCommerce, MCP server, harga per QR. Referensi desain API dan SDK, bukan model custody: kita self-hosted.
- doit.id API: referensi desain API modern, Idempotency-Key wajib di semua POST, API key berprefix pb_test_/pb_live_ menentukan environment, endpoint methods yang benar-benar aktif, simulasi lunas sandbox.
- Reyhandhani/idnpay-sandbox: simulator pembayaran Indonesia lokal Node.js, webhook HMAC retry exponential backoff. Referensi mode simulasi kita.

## 10. Perbandingan stack

| Aspek | Go | TypeScript Node 22 | Python FastAPI |
| --- | --- | --- | --- |
| Deploy | Satu binary, paling ringan | Satu proses Node plus SQLite, Docker atau npx | venv atau Docker, lebih berat |
| RAM | Paling kecil | 40 sampai 70 MB terbukti di shinzu | Lebih besar |
| Polling banyak akun | Goroutine sangat cocok | Async fetch cocok, single-flight perlu disiplin | Asyncio bisa, lebih rapuh |
| Dashboard admin | Template server, ekosistem UI lemah | React satu bahasa dengan backend | Template atau frontend terpisah |
| Referensi provider | Sedikit, harus port sendiri | Paling banyak: merchantid, kaigobiz, shinzu | QrisMerchantID dan dasepmoch |
| Kontributor Indonesia | Sedang | Paling besar | Besar |
| Kecepatan build awal | Sedang | Cepat, satu bahasa API, dashboard, SDK | Cepat untuk API, dashboard menyusul |
| Pengalaman owner | zoyagateway sudah Go | Azezmen sudah TypeScript/React | Scraping dan otomasi Python |

Rekomendasi revisi: TypeScript Node 22 monorepo (packages core EMVCo, providers, server, dashboard, sdk) karena referensi provider terbanyak, dashboard dan SDK satu bahasa, dan node:sqlite bawaan membuat deploy tetap satu proses plus satu file database. Go tetap pilihan bila prioritas utama binary tunggal dan RAM minimum, dengan biaya porting referensi TS/Python sendiri.
