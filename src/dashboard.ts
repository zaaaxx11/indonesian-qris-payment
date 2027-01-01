// Payment-only admin dashboard, server-rendered by the gateway itself.
// Zero dependencies, no build step, no external assets. Visual design
// mirrors the approved preview: boxed panels, hard shadows on Kaku,
// right-rail connect panel, revenue chart, cooldown rules, log controls.
// All numbers are live gateway data; empty states stay honest.

export type DashboardTheme = "studio" | "kaku" | "ops" | "minimal";

export const DASHBOARD_THEMES: { id: DashboardTheme; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "kaku", label: "Kaku QRIS" },
  { id: "ops", label: "Dark Ops" },
  { id: "minimal", label: "Minimal" },
];

export function isDashboardTheme(value: string | null | undefined): value is DashboardTheme {
  return value === "studio" || value === "kaku" || value === "ops" || value === "minimal";
}

export function renderDashboard(defaultTheme: DashboardTheme): string {
  return `<!doctype html>
<html lang="id" data-theme="${defaultTheme}" data-mode="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QRIS Payment Dashboard</title>
<style>
:root{
--font:Geist,Inter,system-ui,-apple-system,"Segoe UI",sans-serif;
--mono:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
--orange:#ee4d2d;--blue:#00aed6;--green:#00aa5b;--amber:#d97706;--red:#dc2626;
--bg:#ececea;--panel:#fff;--panel2:#f6f6f3;--ink:#111;--muted:#5b5b55;--edge:#111;
--accent:#ee4d2d;--on-accent:#fff;--radius:0px;--bw:2px;--shadow:10px 10px 0 #111;--shadow-sm:4px 4px 0 #111;
}
html[data-theme="kaku"][data-mode="dark"]{--bg:#101014;--panel:#17171e;--panel2:#1e1e27;--ink:#f5f5f0;--muted:#a7a7a0;--edge:#f5f5f0;--shadow:10px 10px 0 #ee4d2d;--shadow-sm:4px 4px 0 #ee4d2d}
html[data-theme="studio"]{--bg:#f6f7f9;--panel:#fff;--panel2:#f0f2f5;--ink:#14161a;--muted:#6b7280;--edge:#e2e5ea;--accent:#111827;--radius:14px;--bw:1px;--shadow:0 8px 24px rgba(16,24,40,.08);--shadow-sm:0 2px 8px rgba(16,24,40,.06)}
html[data-theme="studio"][data-mode="dark"]{--bg:#0c0e13;--panel:#151922;--panel2:#1b202c;--ink:#f3f4f6;--muted:#9aa3b2;--edge:#262b3a;--accent:#f3f4f6;--on-accent:#111827}
html[data-theme="ops"]{--bg:#eef5f0;--panel:#fff;--panel2:#e2efe6;--ink:#10231a;--muted:#4d6b5a;--edge:#9db8a8;--accent:#007a43;--radius:6px;--bw:1px;--shadow:0 6px 18px rgba(0,60,35,.10);--shadow-sm:0 2px 6px rgba(0,60,35,.08);--font:"IBM Plex Mono",ui-monospace,Menlo,monospace}
html[data-theme="ops"][data-mode="dark"]{--bg:#050807;--panel:#0b100e;--panel2:#101713;--ink:#d7ffe9;--muted:#7fae94;--edge:#1f3328;--accent:#00aa5b;--on-accent:#04120a}
html[data-theme="minimal"]{--bg:#fff;--panel:#fff;--panel2:#fafafa;--ink:#111;--muted:#777;--edge:#e6e6e6;--accent:#111;--radius:8px;--bw:1px;--shadow:none;--shadow-sm:none}
html[data-theme="minimal"][data-mode="dark"]{--bg:#0a0a0a;--panel:#111;--panel2:#161616;--ink:#f5f5f5;--muted:#999;--edge:#2a2a2a;--accent:#f5f5f5;--on-accent:#111}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font);font-size:14px;line-height:1.45}
html[data-theme="kaku"] body{background-image:linear-gradient(rgba(17,17,17,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(17,17,17,.05) 1px,transparent 1px);background-size:56px 56px}
html[data-theme="kaku"][data-mode="dark"] body{background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px)}
a{color:inherit}.hidden{display:none!important}.mono{font-family:var(--mono);font-size:12px;word-break:break-all}
.sub{color:var(--muted);margin-top:4px;font-size:13px}
h1{font-size:22px;margin:0;letter-spacing:.02em;text-transform:uppercase}
h2{font-size:14px;margin:0;text-transform:uppercase;letter-spacing:.06em}
.panel{background:var(--panel);border:var(--bw) solid var(--edge);border-radius:var(--radius);box-shadow:var(--shadow-sm);padding:16px}
html[data-theme="kaku"] .panel{border-width:2px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button{padding:9px 14px;border:var(--bw) solid var(--edge);background:var(--accent);color:var(--on-accent);border-radius:var(--radius);font:inherit;font-weight:700;cursor:pointer}
button.ghost{background:var(--panel);color:var(--ink)}
button.on{outline:3px solid var(--orange);outline-offset:1px}
input,select,textarea{width:100%;padding:9px 10px;border:var(--bw) solid var(--edge);border-radius:var(--radius);background:var(--panel2);color:var(--ink);font:inherit;margin:4px 0 10px}
label{font-size:12px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.badge{display:inline-block;padding:2px 8px;border:var(--bw) solid var(--edge);border-radius:calc(var(--radius) + 999px);font-size:11px;font-weight:700;background:var(--panel2)}
html[data-theme="kaku"] .badge{border-radius:0}
.paid,.healthy{color:var(--green);font-weight:800}.pending,.cooldown{color:var(--amber);font-weight:800}
.expired,.cancelled,.unhealthy,.disabled{color:var(--red);font-weight:800}
.msg{margin:0 0 12px;padding:10px 12px;border:var(--bw) solid var(--edge);border-radius:var(--radius);background:var(--panel);box-shadow:var(--shadow-sm);font-weight:600}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99;max-width:min(92vw,560px);padding:12px 16px;border:var(--bw) solid var(--edge);border-radius:var(--radius);background:var(--panel);color:var(--text);box-shadow:var(--shadow);font-weight:700;text-align:center}
button[disabled]{opacity:.55;cursor:wait}
/* Chooser bar */
.chooser{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:12px 18px;border-bottom:3px solid var(--edge);background:var(--panel)}
.chooser .group{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.chooser button{padding:7px 12px;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
.chooser .num{font-family:var(--mono);opacity:.65;margin-right:6px}
.segmented{display:flex;border:var(--bw) solid var(--edge);border-radius:var(--radius);overflow:hidden}
.segmented button{border:0;border-radius:0;background:var(--panel);color:var(--ink)}
.segmented button.on{background:var(--ink);color:var(--panel);outline:0}
/* Layout */
.layout{display:grid;grid-template-columns:232px minmax(0,1fr);min-height:calc(100vh - 57px)}
html[data-theme="minimal"] .layout{grid-template-columns:1fr}
aside{border-right:3px solid var(--edge);padding:18px 14px;background:var(--panel);display:flex;flex-direction:column;gap:18px}
html[data-theme="minimal"] aside{border-right:0;border-bottom:1px solid var(--edge);flex-direction:row;align-items:center;flex-wrap:wrap}
.brandblock{display:flex;gap:10px;align-items:center}
.logoblock{width:46px;height:46px;flex:0 0 46px;background:var(--orange);border:3px solid var(--edge);box-shadow:var(--shadow-sm);display:grid;place-items:center;color:#fff;font-weight:900;font-size:13px;letter-spacing:.04em}
.brand{font-weight:900;font-size:16px;line-height:1.15;text-transform:uppercase}
.brand small{display:block;font-weight:600;color:var(--muted);font-size:11px;text-transform:none;margin-top:2px}
nav{display:grid;gap:8px}
html[data-theme="minimal"] nav{display:flex;flex-wrap:wrap}
nav a{padding:9px 11px;border:var(--bw) solid var(--edge);border-radius:var(--radius);box-shadow:var(--shadow-sm);text-decoration:none;font-weight:800;text-transform:uppercase;font-size:12px;letter-spacing:.05em;display:flex;justify-content:space-between;gap:8px;background:var(--panel)}
nav a.active{background:var(--orange);color:#fff}
nav a .count{font-family:var(--mono);font-weight:700;opacity:.85}
.sidefoot{margin-top:auto;border:var(--bw) dashed var(--edge);padding:10px;font-size:12px;color:var(--muted);border-radius:var(--radius)}
main{padding:20px;max-width:1280px;width:100%;margin:0 auto;display:grid;gap:16px;align-content:start;min-width:0}
main>*{min-width:0}.panel{min-width:0}
.payhead{box-shadow:var(--shadow)}
.pill{display:inline-flex;align-items:center;gap:7px;border:var(--bw) solid var(--edge);padding:5px 10px;font-size:12px;font-weight:800;text-transform:uppercase;border-radius:calc(var(--radius) + 999px);background:var(--panel2)}
html[data-theme="kaku"] .pill{border-radius:0}
.dot{width:9px;height:9px;background:var(--green);border:2px solid var(--edge);display:inline-block}
/* Provider + hubungkan */
.providergrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:12px}
.providerbtn{text-align:left;padding:14px;display:grid;gap:3px;color:var(--ink);background:var(--panel)}
.providerbtn .pname{font-size:16px;font-weight:900;display:flex;align-items:center;gap:9px}
.providerbtn .prev{font-size:12px;color:var(--muted);font-weight:600}
.sq{width:26px;height:26px;flex:0 0 26px;display:grid;place-items:center;color:#fff;font-weight:900;border:2px solid var(--edge)}
.sq.s{background:var(--orange)}.sq.g{background:var(--blue)}.sq.all{background:var(--ink);color:var(--panel)}
.connectgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
.connectblock{text-align:left;padding:16px;color:#fff;display:grid;gap:4px}
.connectblock.shopee{background:var(--orange)}.connectblock.gopay{background:var(--blue)}
.connectblock .ct{font-size:16px;font-weight:900;display:flex;align-items:center;gap:9px}
.connectblock .cd{font-size:12px;font-weight:600;opacity:.92}
.connectblock .arrow{font-size:18px;font-weight:900}
/* Revenue */
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-top:12px}
.card{background:var(--panel2);border:var(--bw) solid var(--edge);border-radius:var(--radius);padding:14px}
html[data-theme="kaku"] .card{border-top:6px solid var(--orange)}
html[data-theme="kaku"] .card:nth-child(even){border-top-color:var(--green)}
.card .label{color:var(--muted);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.card .value{font-size:25px;font-weight:900;margin-top:5px;font-family:var(--mono)}
.chart{display:flex;align-items:flex-end;gap:3px;height:130px;margin-top:16px;border-bottom:3px solid var(--edge);padding:0 2px}
.bar{flex:1;min-width:4px;background:var(--orange);border:2px solid var(--edge);border-bottom:0;position:relative}
.bar.gopay{background:var(--blue)}.bar.zero{background:transparent;border-color:transparent}
.chartlabels{display:flex;gap:3px;margin-top:5px}
.chartlabels span{flex:1;min-width:4px;text-align:center;font-family:var(--mono);font-size:9px;color:var(--muted);overflow:hidden}
.statrow{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
/* Content + right rail */
.content{display:grid;grid-template-columns:minmax(0,1fr) 364px;gap:16px;align-items:start}
.stack{display:grid;gap:16px;align-content:start}
.rail{display:grid;gap:16px;align-content:start}
.accountcard{border:var(--bw) solid var(--edge);border-radius:var(--radius);background:var(--panel2);padding:14px;margin-top:12px;display:grid;gap:8px}
.accountcard .ahead{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.accountcard .aname{font-weight:900;font-size:15px}
.rules{margin-top:14px;border:var(--bw) dashed var(--edge);border-radius:var(--radius);padding:14px;display:grid;gap:10px}
.rules .rgrid{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end}
.rules input{margin-bottom:0}
table{width:100%;border-collapse:collapse;margin-top:10px}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--edge);vertical-align:top}
th{color:var(--muted);font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}
.filters{display:flex;gap:6px;flex-wrap:wrap}
.filters button{padding:6px 11px;font-size:12px}
.logstats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:12px}
.logcontrols{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:end;margin-top:12px}
.logcontrols select{margin-bottom:0}
.strip{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;border-top:var(--bw) solid var(--edge);padding-top:12px;font-size:12px;font-weight:700}
#login{max-width:400px;margin:10vh auto;box-shadow:var(--shadow)}
#login button[type=submit]{width:100%}
@media(max-width:980px){.content{grid-template-columns:1fr}.statrow{grid-template-columns:repeat(2,1fr)}}
@media(max-width:760px){
.chooser{padding:10px}.chooser button{padding:6px 8px;font-size:11px}
.statrow{grid-template-columns:repeat(2,1fr)}
.card .value{font-size:20px}
.payhead .row{width:100%}
.layout{grid-template-columns:1fr}aside{border-right:0;border-bottom:3px solid var(--edge)}
nav{display:flex;flex-wrap:wrap}main{padding:14px}
.providergrid,.connectgrid{grid-template-columns:1fr}
.rules .rgrid,.logcontrols{grid-template-columns:1fr}
table{display:block;overflow-x:auto}
}
</style>
</head>
<body>
<div class="chooser">
  <div class="group" id="themes" aria-label="Pilih theme"></div>
  <div class="segmented" id="modeSeg" aria-label="Day Night">
    <button data-mode="light">Day</button><button data-mode="dark">Night</button>
  </div>
</div>

<section id="login" class="panel hidden">
  <div class="brandblock"><div class="logoblock">QRIS</div>
    <div class="brand">QRIS Payment<small>Payment dashboard</small></div></div>
  <p class="sub">Masuk dengan admin key gateway ini.</p>
  <form id="loginForm"><label>Admin key<input type="password" id="adminKey" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>
  <button type="submit">Masuk</button></form>
  <div id="loginMsg" class="msg hidden" style="margin-top:12px"></div>
</section>

<div id="app" class="layout hidden">
  <aside>
    <div class="brandblock"><div class="logoblock">QRIS</div>
      <div class="brand">QRIS Payment<small>ShopeePay + GoPay gateway</small></div></div>
    <nav>
      <a href="#overview" class="active">Overview</a>
      <a href="#accounts">Akun <span class="count" id="navAccounts">0</span></a>
      <a href="#invoices">Invoice <span class="count" id="navInvoices">0</span></a>
      <a href="#logs">Logs <span class="count" id="navLogs">30 hari</span></a>
      <a href="#connect-panel">Hubungkan</a>
    </nav>
    <div class="sidefoot">Hanya payment. Token merchant tersimpan terenkripsi, tidak pernah ditampilkan lagi. Tanpa batas harian, main cooldown.</div>
  </aside>
  <main>
    <section class="panel payhead" id="overview">
      <div class="top">
        <div><h1>Payment</h1><div class="sub">Akun merchant, invoice QRIS, dan rekonsiliasi. Hanya payment.</div></div>
        <div class="row">
          <span class="pill"><span class="dot"></span>Polling aktif</span>
          <button class="ghost" id="pollNow">Poll sekarang</button>
          <button class="ghost" id="logout">Keluar</button>
        </div>
      </div>
    </section>
    <div id="msg" class="msg hidden"></div>

    <section class="panel">
      <div class="top"><h2>Pilih provider</h2><span class="badge">Tanpa batas harian</span></div>
      <p class="sub">Filter revenue, invoice, dan logs. Akun berjalan sampai provider mendorong balik, lalu cooldown. Tidak ada cap harian.</p>
      <div class="providergrid" id="providerButtons">
        <button class="providerbtn ghost on" data-provider=""><span class="pname"><span class="sq all">Σ</span>Semua</span><span class="prev" id="prevAll">Revenue hari ini Rp0</span></button>
        <button class="providerbtn ghost" data-provider="shopeepay"><span class="pname"><span class="sq s">S</span>ShopeePay</span><span class="prev" id="prevShopee">Revenue hari ini Rp0</span></button>
        <button class="providerbtn ghost" data-provider="gopay"><span class="pname"><span class="sq g">G</span>GoPay</span><span class="prev" id="prevGopay">Revenue hari ini Rp0</span></button>
      </div>
      <div class="connectgrid">
        <button class="connectblock shopee" id="connectShopeeBtn">
          <span class="ct"><span class="sq s">S</span>Hubungkan ShopeePay<span class="arrow">→</span></span>
          <span class="cd">Token merchant B: dari portal partner, terikat satu store.</span>
        </button>
        <button class="connectblock gopay" id="connectGopayBtn">
          <span class="ct"><span class="sq g">G</span>Hubungkan GoPay<span class="arrow">→</span></span>
          <span class="cd">Login OTP GoBiz sekali, sesi refresh otomatis.</span>
        </button>
      </div>
    </section>

    <section class="panel">
      <div class="top"><h2>Ringkasan revenue</h2>
        <div class="filters" id="periodButtons">
          <button class="ghost on" data-period="today">Hari ini</button>
          <button class="ghost" data-period="last7Days">7 hari</button>
          <button class="ghost" data-period="last30Days">30 hari</button>
        </div>
      </div>
      <p class="sub" id="revenueNote">Mengikuti provider terpilih: Semua provider.</p>
      <div id="revenueBox" class="cards"></div>
      <div id="chartBox"></div>
    </section>

    <section class="statrow" id="statRow"></section>

    <div class="content">
      <div class="stack">
        <section id="accounts" class="panel">
          <div class="top"><h2>Akun merchant dan cooldown</h2><button class="ghost" id="pollNow2">Poll sekarang</button></div>
          <div id="accountCards"></div>
          <form class="rules" id="cooldownRules">
            <h2>Aturan cooldown otomatis</h2>
            <p class="sub">Saat provider rate limit, akun cooldown mulai dari nilai awal, berlipat dua tiap rate limit beruntun, berhenti di maksimum. Reset setelah polling sukses.</p>
            <div class="rgrid">
              <label>Awal (menit)<input name="base" type="number" min="1" max="1440" value="5" required></label>
              <label>Maksimum (menit)<input name="max" type="number" min="1" max="1440" value="60" required></label>
              <button type="submit">Simpan</button>
            </div>
          </form>
        </section>

        <section id="invoices" class="panel">
          <div class="top"><h2>Invoice terakhir</h2>
            <div class="filters" id="invoiceFilters">
              <button class="ghost on" data-invfilter="all">Semua</button>
              <button class="ghost" data-invfilter="paid">Lunas</button>
              <button class="ghost" data-invfilter="pending">Pending</button>
              <button class="ghost" data-invfilter="perlucek">Perlu cek</button>
            </div>
          </div>
          <p class="sub">Perlu cek: invoice pending yang sudah melewati separuh masa berlaku.</p>
          <div id="invoiceTable"></div>
        </section>
      </div>

      <div class="rail">
        <section class="panel" id="connect-panel">
          <div class="top"><h2 id="connectTitle">Hubungkan ShopeePay</h2>
            <div class="filters" id="connectTabs">
              <button class="ghost on" data-connect-tab="shopee" style="border-color:var(--orange);color:var(--orange)">ShopeePay</button>
              <button class="ghost" data-connect-tab="gopay" style="border-color:var(--blue);color:var(--blue)">GoPay</button>
            </div>
          </div>
          <div id="connect-shopee">
            <form id="shopeeForm" style="margin-top:12px">
              <label>Token merchant B:<textarea name="session" rows="2" required autocomplete="off" placeholder="B:..."></textarea></label>
              <p class="sub">Dari portal partner.shopee.co.id: login, buka DevTools (F12), tab Network, klik request get-store-list atau get-transaction-list, salin nilai token berawalan B: dari body request. Token hanya untuk membaca transaksi, tersimpan terenkripsi, tidak pernah ditampilkan lagi.</p>
              <label>Payload QRIS statis<textarea name="static_qris" id="staticQris" rows="3" required placeholder="0002010102112661...6304XXXX"></textarea></label>
              <label>Atau unggah gambar QRIS, payload di-decode otomatis di browser<input type="file" id="qrisImage" accept="image/*"></label>
              <div id="qrisDecode" class="sub"></div>
              <p class="sub">Isi teks di dalam gambar QRIS merchant ShopeePay kamu, bukan gambarnya. Cara dapat: unduh QRIS dari aplikasi ShopeePay Merchant atau portal partner, lalu decode gambarnya dengan aplikasi pemindai QR yang menampilkan isi teks, salin teks panjang berawalan 000201 dan berakhiran 6304 plus 4 karakter CRC. Payload ini publik, sama seperti yang dipindai pembeli, bukan rahasia. Gateway mengubahnya jadi QR dinamis per invoice.</p>
              <label>Label (opsional)<input name="label" placeholder="ShopeePay utama"></label>
              <button type="submit" style="background:var(--orange);border-color:var(--edge);width:100%">Simpan akun ShopeePay</button>
            </form>
          </div>
          <div id="connect-gopay" class="hidden">
            <form id="gopayOtpForm" style="margin-top:12px">
              <label>Nomor HP merchant<input name="phone" inputmode="tel" placeholder="08xxxxxxxxxx" required></label>
              <button type="submit" class="ghost" style="width:100%">Kirim OTP</button>
            </form>
            <form id="gopayVerifyForm" style="margin-top:14px">
              <label>Input OTP<input name="otp" inputmode="numeric" autocomplete="one-time-code" required></label>
              <button type="submit" style="background:var(--blue);border-color:var(--edge);width:100%">Verifikasi dan simpan akun GoPay</button>
            </form>
            <p class="sub">GoPay tidak perlu payload manual: QRIS statis diambil otomatis dari merchant GoBiz setelah OTP benar, jadi kolom payload hanya ada di tab ShopeePay. Sesi tersimpan terenkripsi dan tidak pernah ditampilkan lagi.</p>
          </div>
        </section>

        <section class="panel">
          <h2>Invoice tes</h2>
          <form id="invoiceForm" style="margin-top:12px">
            <label>Nominal dasar (Rp)<input name="amount" type="number" min="1" value="39000" required></label>
            <label>Timeout bayar (menit)<input name="expiry_minutes" type="number" min="1" max="1440" value="15"></label>
            <label>Provider<select name="provider"><option value="">Round robin</option><option value="shopeepay">ShopeePay</option><option value="gopay">GoPay</option></select></label>
            <button type="submit" style="width:100%">Buat QR</button>
          </form>
          <div id="invoiceResult" style="margin-top:10px"></div>
        </section>
      </div>
    </div>

    <section class="panel" id="logs">
      <div class="top"><h2>Logs</h2>
        <div class="filters" id="logFilters">
          <button class="ghost on" data-logfilter="all">Semua</button>
          <button class="ghost" data-logfilter="info">Info</button>
          <button class="ghost" data-logfilter="peringatan">Peringatan</button>
          <button class="ghost" data-logfilter="error">Error</button>
        </div>
      </div>
      <div class="logstats" id="logStats"></div>
      <form class="logcontrols" id="pruneForm">
        <label>Retensi log
          <select name="retention">
            <option value="7">7 hari</option>
            <option value="14">14 hari</option>
            <option value="30">30 hari</option>
            <option value="60">60 hari</option>
            <option value="90">90 hari</option>
          </select>
        </label>
        <span class="badge">Autoprune aktif</span>
        <button type="submit" class="ghost">Prune sekarang</button>
      </form>
      <div id="eventTable"></div>
      <div class="strip" id="logStrip"></div>
    </section>
  </main>
</div>

<script src="/admin/vendor/jsqr.js"></script>
<script>
const themes = ${JSON.stringify(DASHBOARD_THEMES)};
const savedTheme = localStorage.getItem("qris-dashboard-theme");
if (savedTheme && themes.some(t => t.id === savedTheme)) document.documentElement.dataset.theme = savedTheme;
// First load defaults to Day (preview Kaku Day); stored choice wins after.
const savedMode = localStorage.getItem("qris-dashboard-mode");
document.documentElement.dataset.mode = savedMode === "dark" ? "dark" : "light";
const themeBox = document.getElementById("themes");
themes.forEach((t, i) => {
  const b = document.createElement("button");
  b.innerHTML = '<span class="num">0' + (i + 1) + "</span>" + t.label;
  b.className = "ghost" + (document.documentElement.dataset.theme === t.id ? " on" : "");
  b.onclick = () => { document.documentElement.dataset.theme = t.id;
    localStorage.setItem("qris-dashboard-theme", t.id);
    themeBox.querySelectorAll("button").forEach(x => x.classList.remove("on")); b.classList.add("on"); };
  themeBox.appendChild(b);
});
function syncModeSeg() {
  document.querySelectorAll("#modeSeg button").forEach(b =>
    b.classList.toggle("on", b.dataset.mode === document.documentElement.dataset.mode));
}
document.querySelectorAll("#modeSeg button").forEach(b => b.onclick = () => {
  document.documentElement.dataset.mode = b.dataset.mode;
  localStorage.setItem("qris-dashboard-mode", b.dataset.mode);
  syncModeSeg();
});
syncModeSeg();

let selectedPeriod = "today";
let selectedProvider = "";
let invoiceFilter = "all";
let logFilter = "all";
let lastData = null;
const rupiah = n => "Rp" + Number(n).toLocaleString("id-ID");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const providerLabel = p => p === "shopeepay" ? "ShopeePay" : p === "gopay" ? "GoPay" : "Semua provider";
const perluCek = i => i.status === "pending" && Date.now() > i.createdAt + (i.expiresAt - i.createdAt) / 2;
let toastTimer = null;
function showMsg(text, id) {
  const el = document.getElementById(id || "msg");
  el.textContent = text; el.classList.remove("hidden");
  // Toast fixed at the bottom so feedback is visible wherever the button was.
  let toast = document.getElementById("toast");
  if (!toast) { toast = document.createElement("div"); toast.id = "toast"; toast.className = "toast"; document.body.appendChild(toast); }
  toast.textContent = text; toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 6000);
}
function busy(form, label) {
  const btn = form.querySelector("button[type=submit]") || form.querySelector("button");
  if (!btn) return () => {};
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  return () => { btn.disabled = false; btn.textContent = original; };
}
async function api(path, options) {
  const res = await fetch(path, Object.assign({ headers: { "content-type": "application/json" } }, options || {}));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
  return body;
}
function card(label, value) {
  return '<div class="card"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + "</div></div>";
}
function renderRevenue() {
  if (!lastData) return;
  const r = lastData.stats.revenue[selectedPeriod];
  const pick = selectedProvider ? r.byProvider[selectedProvider] : { txCount: r.txCount, amount: r.total };
  const rata = pick.txCount ? Math.round(pick.amount / pick.txCount) : 0;
  document.getElementById("revenueNote").textContent =
    "Mengikuti provider terpilih: " + providerLabel(selectedProvider) + ".";
  document.getElementById("revenueBox").innerHTML =
    card("Revenue", rupiah(pick.amount)) +
    card("Transaksi lunas", pick.txCount) +
    card("Rata-rata", rupiah(rata)) +
    card("ShopeePay", rupiah(r.byProvider.shopeepay.amount)) +
    card("GoPay", rupiah(r.byProvider.gopay.amount));
  const today = lastData.stats.revenue.today;
  document.getElementById("prevAll").textContent = "Revenue hari ini " + rupiah(today.total);
  document.getElementById("prevShopee").textContent = "Revenue hari ini " + rupiah(today.byProvider.shopeepay.amount);
  document.getElementById("prevGopay").textContent = "Revenue hari ini " + rupiah(today.byProvider.gopay.amount);
  const buckets = (lastData.chart && lastData.chart[selectedPeriod] &&
    lastData.chart[selectedPeriod][selectedProvider || "all"]) || [];
  const max = Math.max(1, ...buckets.map(b => b.amount));
  const anyPaid = buckets.some(b => b.amount > 0);
  document.getElementById("chartBox").innerHTML =
    '<div class="chart" role="img" aria-label="Grafik revenue">' +
    buckets.map(b => '<div class="bar' + (selectedProvider === "gopay" ? " gopay" : "") +
      (b.amount ? "" : " zero") + '" style="height:' + Math.max(2, Math.round(b.amount / max * 100)) +
      '%" title="' + esc(b.label) + " " + rupiah(b.amount) + " (" + b.txCount + ' lunas)"></div>').join("") +
    '</div><div class="chartlabels">' +
    buckets.map(b => "<span>" + esc(b.label) + "</span>").join("") + "</div>" +
    (anyPaid ? "" : '<p class="sub">Belum ada pembayaran lunas pada periode ini, grafik masih kosong.</p>');
}
function logLevel(kind) {
  if (/login_failed|session_expired|error|dead|failed/.test(kind)) return "error";
  if (/rate_limited|cooldown|expired|cancelled/.test(kind)) return "peringatan";
  return "info";
}
function logStatus(kind) {
  const map = {
    "payment.waiting": "Waiting", "invoice.created": "Waiting",
    "payment.success": "Success", "payment.matched": "Success", "payment.manual": "Success",
    "payment.failed": "Failed", "payment.cancelled": "Cancelled",
    "payment.poll_error": "Poll error", "payment.create_failed": "Create failed",
    "webhook.delivered": "Webhook OK", "webhook.failed": "Webhook retry", "webhook.dead": "Webhook failed",
    "account.connected": "Connected",
    "limit.rate_limited": "Cooldown", "limit.session_expired": "Session expired",
    "cooldown.manual": "Cooldown", "cooldown.cleared": "Cooldown cleared",
    "auth.login_failed": "Login failed",
  };
  return map[kind] || "Info";
}
function renderAll() {
  if (!lastData) return;
  const data = lastData, s = data.stats;
  renderRevenue();
  document.getElementById("navAccounts").textContent = data.accounts.length;
  document.getElementById("navInvoices").textContent = data.invoices.length;
  document.getElementById("navLogs").textContent = data.settings.logRetentionDays + " hari";
  document.getElementById("statRow").innerHTML =
    card("Pending", s.pending) +
    card("Perlu cek", s.perluCek) +
    card("Akun siap", s.healthyAccounts + " / " + s.accounts) +
    card("Logs tersimpan", s.events);
  const rules = document.getElementById("cooldownRules");
  rules.base.value = data.settings.cooldownBaseMinutes;
  rules.max.value = data.settings.cooldownMaxMinutes;
  document.getElementById("accountCards").innerHTML = data.accounts.length
    ? data.accounts.map(a =>
      '<div class="accountcard"><div class="ahead">' +
      '<span class="sq ' + (a.provider === "shopeepay" ? "s" : "g") + '">' + (a.provider === "shopeepay" ? "S" : "G") + "</span>" +
      '<span class="aname">' + esc(a.merchantName) + "</span>" +
      '<span class="badge ' + esc(a.health) + '">' + esc(a.health) + "</span>" +
      '<span class="badge">' + (a.hasSession ? "sesi terhubung" : "sesi belum") + "</span></div>" +
      '<div class="sub">' + esc(providerLabel(a.provider)) + " · " + esc(a.label) +
      " · NMID " + esc(a.nmid || "-") + "</div>" +
      (a.health === "cooldown" && a.cooldownUntil
        ? '<div class="sub">Cooldown sampai ' + new Date(a.cooldownUntil).toLocaleString("id-ID") + "</div>" : "") +
      '<div class="row">' +
      '<button class="ghost" data-cooldown-start="' + esc(a.id) + '">Cooldown sekarang</button>' +
      '<button class="ghost" data-cooldown-end="' + esc(a.id) + '">Akhiri cooldown</button>' +
      '<button class="ghost" data-toggle="' + esc(a.id) + '" data-health="' + esc(a.health) + '">' +
      (a.health === "disabled" ? "Aktifkan" : "Nonaktifkan") + "</button></div></div>").join("")
    : "<p class='sub'>Belum ada akun merchant. Hubungkan ShopeePay atau GoPay di panel kanan.</p>";
  let visible = data.invoices.filter(i => !selectedProvider || i.provider === selectedProvider);
  if (invoiceFilter === "paid") visible = visible.filter(i => i.status === "paid");
  if (invoiceFilter === "pending") visible = visible.filter(i => i.status === "pending");
  if (invoiceFilter === "perlucek") visible = visible.filter(perluCek);
  document.getElementById("invoiceTable").innerHTML = visible.length
    ? "<table><tr><th>Invoice</th><th>Provider</th><th>Total bayar</th><th>Status</th><th>Dibuat</th><th></th></tr>" +
      visible.map(i => "<tr><td class='mono'>" + esc(i.id) + "<div class='sub'>" + esc(i.reference) + "</div></td><td>" +
        esc(providerLabel(i.provider)) + "</td><td>" + rupiah(i.totalAmount) + "<div class='sub'>" + rupiah(i.baseAmount) + " + kode " + i.uniqueCode +
        "</div></td><td class='" + esc(i.status) + "'>" + esc(i.status) + (perluCek(i) ? " · perlu cek" : "") +
        "</td><td>" + new Date(i.createdAt).toLocaleString("id-ID") +
        "</td><td>" + (i.status === "pending" ? "<button class='ghost' data-approve='" + esc(i.id) + "'>Approve manual</button>" : "") +
        "</td></tr>").join("") + "</table>"
    : "<p class='sub'>Belum ada invoice pada filter ini.</p>";
  document.getElementById("logStats").innerHTML =
    card("Logs tersimpan", s.events) +
    card("Retensi", data.settings.logRetentionDays + " hari") +
    card("Autoprune", "aktif") +
    card("Invoice tidak diprune", data.invoices.length);
  const pruneSel = document.querySelector("#pruneForm select");
  if ([...pruneSel.options].some(o => Number(o.value) === data.settings.logRetentionDays)) {
    pruneSel.value = String(data.settings.logRetentionDays);
  }
  const events = data.events.filter(e =>
    (!selectedProvider || !e.provider || e.provider === selectedProvider) &&
    (logFilter === "all" || logLevel(e.kind) === logFilter));
  document.getElementById("eventTable").innerHTML = events.length
    ? "<table><tr><th>Waktu</th><th>Level</th><th>Jenis</th><th>Provider</th><th>Pesan</th></tr>" +
      events.map(e => "<tr><td>" + new Date(e.created_at).toLocaleString("id-ID") + "</td><td>" +
        logLevel(e.kind) + "</td><td class='mono'>" + esc(e.kind) + "</td><td>" +
        esc(e.provider ? providerLabel(e.provider) : "-") + "</td><td>" + esc(e.message) + "</td></tr>").join("") + "</table>"
    : "<p class='sub'>Belum ada log pada filter ini.</p>";
  const w = s.webhook || { pending: 0, delivered: 0, dead: 0 };
  document.getElementById("logStrip").innerHTML =
    "<span>Webhook antrean: " + w.pending + "</span>" +
    "<span>Terkirim: " + w.delivered + "</span>" +
    "<span>Gagal permanen: " + w.dead + "</span>" +
    "<span>Theme: " + esc(document.documentElement.dataset.theme) + " " + esc(document.documentElement.dataset.mode) + "</span>";
  document.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
    if (!confirm("Approve manual invoice ini? Pastikan mutasi sudah kamu cek sendiri.")) return;
    try { await api("/admin/api/invoices/" + b.dataset.approve + "/approve", { method: "POST", body: "{}" });
      showMsg("Invoice di-approve manual."); load();
    } catch (err) { showMsg(err.message); }
  });
  document.querySelectorAll("[data-cooldown-start]").forEach(b => b.onclick = async () => {
    try { await api("/admin/api/accounts/" + b.dataset.cooldownStart + "/cooldown", { method: "POST",
      body: JSON.stringify({ minutes: lastData.settings.cooldownBaseMinutes }) });
      showMsg("Cooldown dimulai."); load();
    } catch (err) { showMsg(err.message); }
  });
  document.querySelectorAll("[data-cooldown-end]").forEach(b => b.onclick = async () => {
    try { await api("/admin/api/accounts/" + b.dataset.cooldownEnd + "/cooldown", { method: "POST",
      body: JSON.stringify({ minutes: 0 }) });
      showMsg("Cooldown diakhiri."); load();
    } catch (err) { showMsg(err.message); }
  });
  document.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
    try { await api("/admin/api/accounts/" + b.dataset.toggle + "/health", { method: "POST",
      body: JSON.stringify({ health: b.dataset.health === "disabled" ? "healthy" : "disabled" }) });
      showMsg("Status akun diubah."); load();
    } catch (err) { showMsg(err.message); }
  });
}
async function load() {
  try {
    lastData = await api("/admin/api/overview");
    document.getElementById("login").classList.add("hidden");
    document.getElementById("app").classList.remove("hidden");
    renderAll();
  } catch (err) {
    document.getElementById("app").classList.add("hidden");
    document.getElementById("login").classList.remove("hidden");
  }
}
document.querySelectorAll("#periodButtons button").forEach(b => b.onclick = () => {
  selectedPeriod = b.dataset.period;
  document.querySelectorAll("#periodButtons button").forEach(x => x.classList.toggle("on", x === b));
  renderRevenue();
});
document.querySelectorAll("#providerButtons button").forEach(b => b.onclick = () => {
  selectedProvider = b.dataset.provider;
  document.querySelectorAll("#providerButtons button").forEach(x => x.classList.toggle("on", x === b));
  renderAll();
});
document.querySelectorAll("#invoiceFilters button").forEach(b => b.onclick = () => {
  invoiceFilter = b.dataset.invfilter;
  document.querySelectorAll("#invoiceFilters button").forEach(x => x.classList.toggle("on", x === b));
  renderAll();
});
document.querySelectorAll("#logFilters button").forEach(b => b.onclick = () => {
  logFilter = b.dataset.logfilter;
  document.querySelectorAll("#logFilters button").forEach(x => x.classList.toggle("on", x === b));
  renderAll();
});
function showConnectTab(which) {
  document.getElementById("connect-shopee").classList.toggle("hidden", which !== "shopee");
  document.getElementById("connect-gopay").classList.toggle("hidden", which !== "gopay");
  document.getElementById("connectTitle").textContent =
    which === "shopee" ? "Hubungkan ShopeePay" : "Hubungkan GoPay";
  document.querySelectorAll("#connectTabs button").forEach(b =>
    b.classList.toggle("on", b.dataset.connectTab === which));
}
document.querySelectorAll("#connectTabs button").forEach(b =>
  b.onclick = () => showConnectTab(b.dataset.connectTab));
document.getElementById("connectShopeeBtn").onclick = () => {
  showConnectTab("shopee");
  document.getElementById("connect-panel").scrollIntoView({ behavior: "smooth" });
};
document.getElementById("connectGopayBtn").onclick = () => {
  showConnectTab("gopay");
  document.getElementById("connect-panel").scrollIntoView({ behavior: "smooth" });
};
document.getElementById("loginForm").onsubmit = async e => {
  e.preventDefault(); const done = busy(e.target, "Memeriksa...");
  try {
    await api("/admin/api/login", { method: "POST", body: JSON.stringify({ admin_key: document.getElementById("adminKey").value }) });
    document.getElementById("adminKey").value = ""; load();
  } catch (err) { showMsg(err.message, "loginMsg"); } finally { done(); }
};
document.getElementById("logout").onclick = async () => { await api("/admin/api/logout", { method: "POST", body: "{}" }); load(); };
async function pollNow() {
  try { const r = await api("/admin/api/poll", { method: "POST", body: "{}" });
    showMsg("Poll selesai. Cocok: " + r.matched + (r.errors.length ? ". Error: " + r.errors.join("; ") : "")); load();
  } catch (err) { showMsg(err.message); }
}
document.getElementById("pollNow").onclick = pollNow;
document.getElementById("pollNow2").onclick = pollNow;
document.getElementById("cooldownRules").onsubmit = async e => {
  const done = busy(e.target, "Menyimpan...");
  e.preventDefault(); const f = new FormData(e.target);
  try { await api("/admin/api/settings", { method: "POST", body: JSON.stringify({
      cooldown_base_minutes: Number(f.get("base")), cooldown_max_minutes: Number(f.get("max")) }) });
    showMsg("Aturan cooldown tersimpan."); load();
  } catch (err) { showMsg(err.message); } finally { done(); }
};
document.getElementById("pruneForm").onsubmit = async e => {
  const done = busy(e.target, "Memprune...");
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/logs/prune", { method: "POST",
      body: JSON.stringify({ log_retention_days: Number(f.get("retention")) }) });
    showMsg("Prune selesai: " + r.pruned.events + " log dan " + r.pruned.deliveries + " webhook selesai dihapus."); load();
  } catch (err) { showMsg(err.message); } finally { done(); }
};
// QRIS payload decoder: EMVCo TLV parse + CRC16-CCITT check, fully local.
function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function parseTlv(s) {
  const out = {}; let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4));
    if (!/^\\d\\d$/.test(tag) || Number.isNaN(len) || i + 4 + len > s.length) return null;
    out[tag] = s.slice(i + 4, i + 4 + len); i += 4 + len;
  }
  return i === s.length ? out : null;
}
function decodeQris(payload) {
  const box = document.getElementById("qrisDecode");
  const p = payload.trim();
  if (!p) { box.textContent = ""; return; }
  const t = parseTlv(p);
  if (!t || t["00"] !== "01") { box.textContent = "Payload tidak terbaca sebagai QRIS (format EMVCo tidak valid)."; return; }
  const crcOk = p.slice(-4).toUpperCase() === crc16(p.slice(0, -4));
  const acquirer = parseTlv(t["26"] || "") || {};
  const qris = parseTlv(t["51"] || "") || {};
  const rows = [
    ["Jenis", t["01"] === "11" ? "Statis" : t["01"] === "12" ? "Dinamis" : t["01"]],
    ["Merchant", t["59"]], ["Kota", t["60"]], ["MCC", t["52"]],
    ["Acquirer", acquirer["00"]], ["NMID", qris["02"]],
    ["Nominal", t["54"] ? "Rp" + Number(t["54"]).toLocaleString("id-ID") : "tidak ada (statis)"],
    ["CRC", crcOk ? "valid" : "TIDAK VALID"],
  ].filter(r => r[1]);
  box.innerHTML = rows.map(r => "<strong>" + esc(r[0]) + ":</strong> " + esc(String(r[1]))).join("<br>") +
    (t["01"] === "12" ? "<br>Ini QR dinamis, pakai QRIS statis merchant untuk akun." : "");
}
document.getElementById("staticQris").addEventListener("input", e => decodeQris(e.target.value));
document.getElementById("qrisImage").addEventListener("change", async e => {
  const file = e.target.files[0]; if (!file) return;
  const box = document.getElementById("qrisDecode");
  try {
    let raw = "";
    if ("BarcodeDetector" in window) {
      const bitmap = await createImageBitmap(file);
      const codes = await new BarcodeDetector({ formats: ["qr_code"] }).detect(bitmap);
      if (codes.length) raw = codes[0].rawValue;
    }
    if (!raw && typeof jsQR === "function") {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(img.data, img.width, img.height);
      if (found) raw = found.data;
    }
    if (!raw) { box.textContent = "QR tidak ditemukan di gambar itu. Coba gambar QRIS yang lebih jelas."; return; }
    document.getElementById("staticQris").value = raw;
    decodeQris(raw);
  } catch (err) { box.textContent = "Decode gagal: " + err.message; }
});
document.getElementById("shopeeForm").onsubmit = async e => {
  const done = busy(e.target, "Menyimpan akun...");
  e.preventDefault(); const f = new FormData(e.target);
  try { await api("/admin/api/accounts", { method: "POST", body: JSON.stringify({
    provider: "shopeepay", label: f.get("label") || "ShopeePay utama",
    static_qris: f.get("static_qris"), session: f.get("session") }) });
    e.target.reset(); showMsg("Akun ShopeePay tersimpan."); load();
  } catch (err) { showMsg(err.message); } finally { done(); }
};
let otpToken = "";
document.getElementById("gopayOtpForm").onsubmit = async e => {
  const done = busy(e.target, "Mengirim OTP...");
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/gopay/otp", { method: "POST", body: JSON.stringify({ phone: f.get("phone") }) });
    otpToken = r.otp_token || ""; showMsg("OTP terkirim. Masukkan kodenya di bawah.");
  } catch (err) { showMsg(err.message); } finally { done(); }
};
document.getElementById("gopayVerifyForm").onsubmit = async e => {
  const done = busy(e.target, "Memverifikasi...");
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/gopay/verify", { method: "POST",
      body: JSON.stringify({ otp: f.get("otp"), otp_token: otpToken }) });
    e.target.reset(); otpToken = ""; showMsg("Akun GoPay tersimpan: " + r.account.merchantName); load();
  } catch (err) { showMsg(err.message); } finally { done(); }
};
document.getElementById("invoiceForm").onsubmit = async e => {
  const done = busy(e.target, "Membuat QR...");
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/invoices", { method: "POST", body: JSON.stringify({
      amount: Number(f.get("amount")), provider: f.get("provider") || undefined,
      expiry_minutes: Number(f.get("expiry_minutes")) || undefined }) });
    document.getElementById("invoiceResult").innerHTML =
      "<strong>" + esc(r.invoice.id) + "</strong><br>Total " + rupiah(r.invoice.totalAmount) +
      " = " + rupiah(r.invoice.baseAmount) + " + kode unik " + r.invoice.uniqueCode +
      '<br><span class="mono">' + esc(r.invoice.qrPayload) + "</span>";
    load();
  } catch (err) { showMsg(err.message); } finally { done(); }
};
load();
setInterval(() => { if (!document.getElementById("app").classList.contains("hidden")) load(); }, 15000);
</script>
</body>
</html>`;
}
