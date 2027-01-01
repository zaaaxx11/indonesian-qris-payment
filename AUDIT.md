# Audit Referensi (Fase 0)

Tanggal: 1 Januari 2027. Metode: clone shallow empat repo, baca lisensi,
endpoint, tujuan token, dan bentuk payload. Kode kita ditulis sendiri dari
pemahaman protokol; fakta endpoint dan format bukan ekspresi berhak cipta,
tetapi kode referensi tidak disalin.

| Repo | Lisensi | Token dikirim ke | Catatan |
| --- | --- | --- | --- |
| AlfinAI/QrisMerchantID | MIT | Domain resmi Shopee/GoBiz saja | SDK Python dua provider, endpoint ditelusuri dari capture, disclaimer unofficial jelas. |
| alhifnywahid/merchantid | MIT | Domain resmi Shopee/GoBiz saja | Toolkit TypeScript zero-dependency, adapter registry, feed transaksi ternormalisasi, redaksi log. |
| Xeondra133/shopeepayfix | Tidak ada file lisensi | Server ShopeePay Partner | Gateway stateless multi-token. Tanpa lisensi berarti all rights reserved: pelajari fakta protokol saja, jangan salin kode. |
| dasepmoch/shopee-merchant-api-unofficial | Tidak ada file lisensi | Portal mitra ShopeePay | Gateway Python read-only. Sama: fakta saja, jangan salin kode. |

## Fakta protokol ShopeePay yang dipakai

- Base pembayaran: `https://shopeepay.shopee.co.id`
- Daftar store: `POST /merchant/v1/partner-web/get-store-list`
- Feed transaksi: `POST /merchant/v1/partner-web/get-transaction-list`
- Token sesi merchant (berawalan `B:`) dikirim di body
  `data.metadata.token` bersama language `id` dan timezone `Asia/Jakarta`,
  bukan di header. Header meniru web client: Origin dan Referer
  partner.shopee.co.id, `X-Timestamp-Ms`, `X-Token` kosong.
- Envelope respons: `{ code, msg, data }`, sukses bila `code === 0`.
- Kode token tidak valid: `200020` dan `2010000`, berarti login ulang.
- Feed transaksi: pageSize maksimum terverifikasi 10, cursor
  `next_position`, filter `startTime`/`endTime` detik epoch dan
  `serviceList [1, 3]`, sorter createTime descend.
- Baris transaksi: `transactionId`, `createTime` detik epoch, `storeId`,
  `merchantId`, `amount` string rupiah berkelompok titik, `status`.
  Status selesai yang teramati hanya `3`.
- Login OTP programatik butuh data telemetri perangkat dari browser
  pemilik akun; tanpa itu OTP bisa tidak dikirim diam-diam. Karena itu
  urutan auth kita: token manual dulu, OTP belakangan.

## Keputusan

- Lisensi proyek kita dipilih owner (usulan MIT, sejalan referensi utama).
- Adapter read-only dengan allowlist endpoint di atas.
- Sesi disimpan sebagai JSON terenkripsi `{ token, merchantId, storeId }`
  atau token mentah; scope merchant/store diverifikasi pada setiap baris
  feed bila ID diketahui, baris di luar scope dibuang.

## Fakta protokol GoPay/GoBiz yang dipakai

- Base dashboard: `https://api.gobiz.co.id`, base analytics:
  `https://api.gojekapi.com`.
- Login OTP GoID: `POST /goid/login/request` dengan client_id
  `go-biz-web-new`, nomor subscriber tanpa 62/0, country_code 62;
  balasan berisi `otp_token`.
- Tukar OTP dan refresh: `POST /goid/token`, field sensitif bersarang di
  bawah `data`, grant_type `otp` atau `refresh_token`. Bentuk datar
  ditolak 401 dan terlihat seperti token kedaluwarsa.
- Identitas merchant: `GET /v1/users/me` memberi `merchant_id`;
  `POST /v1/merchants/search` memberi daftar merchant dan QRIS statis
  outlet di `pops[].gopay.aspi_qr_string`.
- Feed transaksi: `GET /merchant-analytics/v2/merchants/transactions`
  dengan merchant_ids, statuses settlement,capture, payment_types
  qris,gopay, start/end ISO, size maksimum 100, offset `from`.
- Nominal feed dalam sen: Rp39.158 tiba sebagai 3915800. Pembagian
  eksak, nilai pecahan tidak akan cocok invoice rupiah utuh.
- Header meniru dashboard web: Authentication-Type go-id, x-appId
  go-biz-web-dashboard, X-AppVersion, x-uniqueid per perangkat stabil.
