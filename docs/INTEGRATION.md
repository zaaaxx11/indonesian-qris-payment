# Menyambungkan Website ke Indonesian QRIS Payment

Panduan lengkap menghubungkan website atau aplikasi kamu ke gateway ini:
membuat invoice, menampilkan QRIS dinamis ke pembeli, dan menerima
**webhook** saat pembayaran lunas.

## Gambaran alur

```
Pembeli klik "Bayar" di website kamu
        │
        ▼
Website kamu ──POST /v1/invoices──▶ Gateway
        │                              │
        │◀── invoice + qrPayload ──────┘
        ▼
Tampilkan QR + total (harga + kode unik) ke pembeli
        │
        ▼
Pembeli membayar dari aplikasi apa pun (ShopeePay, GoPay, DANA, bank, dll)
        │
        ▼
Gateway mendeteksi pembayaran di feed merchant, mencocokkan nominal persis
        │
        ▼
Gateway ──POST webhook (HMAC)──▶ Website kamu ──▶ aktifkan pesanan
```

Gateway tidak pernah memegang uang. Uang masuk langsung ke akun merchant
ShopeePay atau GoPay kamu, dan withdraw tetap kamu lakukan manual.

## Prasyarat

1. Gateway berjalan dan bisa dijangkau website kamu. Contoh alamat di
   panduan ini: `https://qris.contoh.id`. Di laptop, `http://localhost:8787`.
2. Akun merchant sudah terhubung lewat dashboard `/admin` (ShopeePay
   memakai token merchant, GoPay memakai login OTP sekali).
3. Kamu punya dua kunci dari environment gateway:
   - `API_KEY` untuk membuat dan membaca invoice dari website.
   - `WEBHOOK_SECRET` untuk memverifikasi webhook yang masuk.
   Keduanya rahasia. Simpan di server website kamu, jangan pernah di
   kode frontend atau browser pembeli.

## Langkah 1: buat invoice saat pembeli checkout

Saat pembeli memilih paket atau menekan tombol bayar, server website
kamu membuat invoice. `reference` adalah ID pesanan di sistem kamu.
`Idempotency-Key` membuat request aman diulang: kunci yang sama dengan
isi yang sama mengembalikan invoice yang sama, bukan invoice dobel.

```bash
curl -X POST https://qris.contoh.id/v1/invoices \
  -H "authorization: Bearer $API_KEY" \
  -H "idempotency-key: order-123" \
  -H "content-type: application/json" \
  -d '{
    "amount": 39000,
    "reference": "order-123",
    "callback_url": "https://website-kamu.id/webhook/qris",
    "expires_in": 900
  }'
```

Field:

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `amount` | ya | Harga dasar dalam rupiah utuh, contoh `39000` |
| `reference` | ya | ID pesanan kamu, maksimal 128 karakter |
| `callback_url` | tidak | URL webhook kamu, wajib HTTPS publik |
| `expires_in` | tidak | Timeout bayar dalam detik. Kosong berarti default gateway, 15 menit |
| `provider` | tidak | `shopeepay` atau `gopay`. Kosong berarti round robin memilih akun sehat |

Respons:

```json
{
  "invoice": {
    "id": "inv_9f2k...",
    "reference": "order-123",
    "provider": "shopeepay",
    "baseAmount": 39000,
    "uniqueCode": 158,
    "totalAmount": 39158,
    "status": "pending",
    "qrPayload": "00020101021226...540539158...6304....",
    "expiresAt": 1798780000000
  }
}
```

Simpan `invoice.id` dan `reference` di database pesanan kamu dengan
status menunggu pembayaran.

## Langkah 2: tampilkan QR dan rincian ke pembeli

Render `qrPayload` menjadi gambar QR di sisi server atau frontend
memakai library QR apa pun (misalnya `qrcode` di npm). Payload adalah
teks EMVCo standar, jadi QR bisa dipindai semua aplikasi pembayaran.

Tampilkan rinciannya secara transparan:

```
Harga paket          Rp39.000
Kode unik verifikasi    Rp158
Total bayar          Rp39.158
Berlaku sampai 14:30 WIB (15 menit)
```

Kode unik adalah sidik jari pembayaran. Pembeli wajib membayar total
persis sampai rupiah terakhir. Nominal yang meleset tidak akan cocok
otomatis dan masuk antrean approve manual di dashboard.

Di halaman pembayaran, polling status invoice dari server kamu sendiri
tiap beberapa detik supaya tampilan berubah menjadi "Lunas" tanpa
refresh, atau pakai WebSocket/SSE bila sudah ada.

## Langkah 3: terima webhook saat lunas

Saat pembayaran cocok, gateway mengirim POST ke `callback_url` kamu:

```http
POST /webhook/qris HTTP/1.1
content-type: application/json
x-qris-signature: sha256=9f2c...
x-qris-event: payment.paid
x-qris-delivery: dlv_9f2k...
x-qris-timestamp: 1798780123

{
  "id": "evt_9f2k...",
  "event": "payment.paid",
  "created_at": "2027-01-01T07:15:23.000Z",
  "data": {
    "invoice_id": "inv_9f2k...",
    "reference": "order-123",
    "provider": "shopeepay",
    "base_amount": 39000,
    "unique_code": 158,
    "total_amount": 39158,
    "status": "paid",
    "matched_tx_id": "152766818919617895",
    "paid_at": "2027-01-01T07:15:23.000Z"
  }
}
```

Event yang dikirim:

| Event | Arti |
| --- | --- |
| `payment.paid` | Pembayaran cocok otomatis, atau di-approve manual admin |
| `invoice.expired` | Timeout lewat tanpa pembayaran cocok |
| `invoice.cancelled` | Invoice dibatalkan lewat API atau dashboard |

Aturan penerima webhook:

1. **Verifikasi signature dulu, baru percaya isinya.** Signature adalah
   HMAC-SHA256 memakai `WEBHOOK_SECRET` atas string
   `<timestamp>.<body mentah>`, dengan timestamp dari header
   `x-qris-timestamp`. Hasilnya dikirim di header `x-qris-signature`
   dengan awalan `sha256=`. Bandingkan dengan perbandingan waktu-tetap
   (`timingSafeEqual`, `hash_equals`, `hmac.compare_digest`). Tolak juga
   timestamp yang terlalu tua, misalnya lebih dari 5 menit, supaya
   webhook lama tidak bisa diputar ulang.
2. **Balas 200 cepat**, lalu proses aktivasi. Gateway mengulang
   pengiriman sampai 10 kali dengan jeda bertahap bila kamu tidak
   membalas 2xx.
3. **Idempotent.** Webhook yang sama bisa datang lebih dari sekali.
   Aktifkan pesanan hanya bila statusnya masih menunggu; bila sudah
   lunas, balas 200 dan abaikan.
4. **Cocokkan `data.reference` dan `data.total_amount`** dengan pesanan di database
   kamu sebelum mengaktifkan apa pun.

### Contoh penerima: Node.js / TypeScript

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
import express from "express";

const app = express();

// Body harus mentah untuk verifikasi signature.
app.post("/webhook/qris", express.raw({ type: "application/json" }), async (req, res) => {
  const timestamp = String(req.headers["x-qris-timestamp"] ?? "");
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return res.status(401).json({ error: "stale timestamp" });
  }
  const signature = String(req.headers["x-qris-signature"] ?? "").replace(/^sha256=/, "");
  const expected = createHmac("sha256", process.env.WEBHOOK_SECRET!)
    .update(`${timestamp}.`)
    .update(req.body)
    .digest("hex");
  const ok =
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!ok) return res.status(401).json({ error: "bad signature" });

  const { event, data } = JSON.parse(req.body.toString("utf8"));
  if (event === "payment.paid") {
    // Idempotent: hanya aktifkan bila pesanan masih menunggu.
    await activateOrderOnce(data.reference, data.total_amount, data.matched_tx_id);
  }
  res.json({ received: true });
});
```

### Contoh penerima: PHP

```php
<?php
$body = file_get_contents('php://input');
$timestamp = $_SERVER['HTTP_X_QRIS_TIMESTAMP'] ?? '';
if (abs(time() - (int) $timestamp) > 300) {
    http_response_code(401);
    exit(json_encode(['error' => 'stale timestamp']));
}
$signature = str_replace('sha256=', '', $_SERVER['HTTP_X_QRIS_SIGNATURE'] ?? '');
$expected = hash_hmac('sha256', $timestamp . '.' . $body, getenv('WEBHOOK_SECRET'));

if (!hash_equals($expected, $signature)) {
    http_response_code(401);
    exit(json_encode(['error' => 'bad signature']));
}

$data = json_decode($body, true);
if (($data['event'] ?? '') === 'payment.paid') {
    // Idempotent: hanya aktifkan bila pesanan masih menunggu.
    activateOrderOnce($data['data']['reference'], $data['data']['total_amount']);
}
echo json_encode(['received' => true]);
```

### Contoh penerima: Python (Flask)

```python
import hashlib, hmac, os, time
from flask import Flask, request, abort

app = Flask(__name__)

@app.post("/webhook/qris")
def qris_webhook():
    body = request.get_data()
    timestamp = request.headers.get("x-qris-timestamp", "")
    if abs(time.time() - int(timestamp or 0)) > 300:
        abort(401)
    signature = request.headers.get("x-qris-signature", "").removeprefix("sha256=")
    signed = timestamp.encode() + b"." + body
    expected = hmac.new(os.environ["WEBHOOK_SECRET"].encode(), signed, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        abort(401)

    data = request.get_json()
    if data["event"] == "payment.paid":
        # Idempotent: hanya aktifkan bila pesanan masih menunggu.
        activate_order_once(data["data"]["reference"], data["data"]["total_amount"])
    return {"received": True}
```

## Langkah 4: cadangan bila webhook tidak sampai

Webhook bisa gagal bila website kamu sedang down. Dua lapis cadangan:

1. Gateway mengulang sampai 10 kali dengan jeda bertahap: 5 detik,
   30 detik, 2 menit, 10 menit, 30 menit, 1 jam, 3 jam, 6 jam,
   sampai 12 jam.
2. Website kamu bisa menanyakan status langsung kapan pun:

```bash
curl https://qris.contoh.id/v1/invoices/inv_9f2k... \
  -H "authorization: Bearer $API_KEY"
```

Pola yang disarankan: halaman pembayaran polling status lewat server
kamu, dan job berkala memeriksa pesanan menunggu yang sudah lewat
timeout lalu menyinkronkan statusnya dari gateway.

## Membatalkan invoice

Bila pembeli mengganti paket atau menutup checkout, batalkan invoice
supaya kode uniknya bebas dipakai lagi:

```bash
curl -X POST https://qris.contoh.id/v1/invoices/inv_9f2k.../cancel \
  -H "authorization: Bearer $API_KEY"
```

Invoice yang sudah lunas tidak bisa dibatalkan.

## Mode simulasi untuk pengembangan

Di lingkungan pengembangan, nyalakan `ENABLE_SIMULATE_PAID=true` di
gateway, lalu tandai invoice lunas tanpa uang asli untuk menguji
webhook dan aktivasi:

```bash
curl -X POST https://qris.contoh.id/v1/invoices/inv_9f2k.../simulate-paid \
  -H "authorization: Bearer $API_KEY"
```

Matikan lagi di produksi. Endpoint ini menolak bekerja bila flag mati.

## Checklist keamanan integrasi

- [ ] `API_KEY` dan `WEBHOOK_SECRET` hanya di server, tidak di frontend.
- [ ] `callback_url` HTTPS publik. Gateway menolak localhost dan alamat
      privat untuk mencegah SSRF.
- [ ] Signature webhook diverifikasi dari body mentah sebelum parsing
      dipercaya.
- [ ] Aktivasi pesanan idempotent dan mencocokkan `reference` +
      `data.total_amount`.
- [ ] Harga ditentukan server kamu, bukan dikirim dari browser pembeli.
- [ ] Satu pesanan menunggu per pembeli untuk paket yang sama, supaya
      tidak ada dua QR aktif membingungkan.
- [ ] Approve manual di dashboard hanya untuk pembayaran yang terbukti
      masuk di aplikasi merchant.
- [ ] Refund atau chargeback sesudah lunas tidak terdeteksi otomatis.
      Periksa mutasi merchant berkala untuk pesanan bernilai besar.

## Pertanyaan umum

**Pembeli membayar nominal yang salah, bagaimana?**
Tidak cocok otomatis. Uangnya tetap masuk ke merchant. Periksa di
aplikasi merchant, lalu approve manual invoice yang benar di dashboard,
atau refund manual ke pembeli.

**Pembeli membayar setelah timeout?**
Pembayaran sampai 5 menit sesudah kedaluwarsa masih dicocokkan. Lebih
dari itu invoice sudah expired; approve manual bila uang terbukti masuk.

**Dua pembeli, harga sama, bersamaan?**
Kode unik membedakan mereka. Ada 101 kode per harga per akun merchant,
dan gateway tidak pernah memberi total yang sama ke dua invoice pending
di akun yang sama.

**Satu akun merchant saja cukup?**
Cukup. Round robin hanya fitur opsional bila kamu punya beberapa akun
atau store sah dan ingin membagi beban polling.
