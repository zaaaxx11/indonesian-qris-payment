// Simple payment-only admin dashboard, server-rendered by the gateway
// itself. Zero dependencies, no build step, no external assets.
// Four themes ship for open-source users; the default is "kaku".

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
<html lang="id" data-theme="${defaultTheme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QRIS Payment Dashboard</title>
<style>
:root{--bg:#f6f7f9;--panel:#fff;--text:#14161a;--muted:#6b7280;--border:#e5e7eb;--accent:#111827;--on-accent:#fff;--radius:14px;--orange:#ee4d2d;--green:#00aa5b;--font:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
html[data-theme="kaku"]{--bg:#0a0c12;--panel:#12151f;--text:#f3f4f6;--muted:#9aa3b2;--border:#262b3a;--accent:#ee4d2d;--radius:0px}
html[data-theme="ops"]{--bg:#050807;--panel:#0b100e;--text:#d7ffe9;--muted:#7fae94;--border:#1c2b23;--accent:#00aa5b;--radius:6px;--font:ui-monospace,SFMono-Regular,Menlo,monospace}
html[data-theme="minimal"]{--bg:#fff;--panel:#fff;--text:#111;--muted:#777;--border:#e8e8e8;--accent:#111;--radius:8px}
html[data-mode="light"][data-theme="kaku"]{--bg:#f4f4f6;--panel:#fff;--text:#14161a;--muted:#626a78;--border:#d9dce3;--accent:#ee4d2d}
html[data-mode="light"][data-theme="ops"]{--bg:#eef5f0;--panel:#fff;--text:#10231a;--muted:#4d6b5a;--border:#cfded4;--accent:#007a43}
html[data-mode="dark"][data-theme="studio"]{--bg:#0c0e13;--panel:#151922;--text:#f3f4f6;--muted:#9aa3b2;--border:#262b3a;--accent:#f3f4f6;--on-accent:#111827}
html[data-mode="dark"][data-theme="minimal"]{--bg:#0a0a0a;--panel:#111;--text:#f5f5f5;--muted:#999;--border:#2a2a2a;--accent:#f5f5f5;--on-accent:#111}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font);font-size:14px}
html[data-theme="kaku"] body{background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:56px 56px}
a{color:inherit}.layout{display:grid;grid-template-columns:220px 1fr;min-height:100vh}
html[data-theme="minimal"] .layout{grid-template-columns:1fr}
aside{border-right:1px solid var(--border);padding:20px 14px;background:var(--panel)}
html[data-theme="minimal"] aside{border-right:0;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:18px;flex-wrap:wrap}
.brand{font-weight:800;font-size:17px;letter-spacing:-.02em}.brand small{display:block;font-weight:500;color:var(--muted);font-size:11px;margin-top:2px}
nav{display:grid;gap:4px;margin-top:22px}html[data-theme="minimal"] nav{display:flex;margin:0}
nav a{padding:8px 10px;border-radius:calc(var(--radius) - 4px);text-decoration:none;color:var(--muted)}
nav a.active{background:var(--accent);color:var(--on-accent)}
main{padding:24px;max-width:1180px;width:100%;margin:0 auto}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
h1{font-size:22px;margin:0;letter-spacing:-.02em}h2{font-size:15px;margin:0 0 12px}
.sub{color:var(--muted);margin-top:4px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:18px 0}
.card,.panel{background:var(--panel);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
html[data-theme="kaku"] .card{border-top:4px solid var(--orange)}
html[data-theme="kaku"] .card:nth-child(even){border-top-color:var(--green)}
.card .label{color:var(--muted);font-size:12px}.card .value{font-size:24px;font-weight:800;margin-top:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;margin-bottom:12px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--border);vertical-align:top}
th{color:var(--muted);font-size:12px;font-weight:600}.mono{font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all}
.badge{display:inline-block;padding:2px 8px;border:1px solid var(--border);border-radius:999px;font-size:11px}
html[data-theme="kaku"] .badge{border-radius:0}
.paid{color:var(--green);font-weight:700}.pending{color:#d97706;font-weight:700}.expired,.cancelled,.unhealthy{color:#dc2626;font-weight:700}.healthy{color:var(--green);font-weight:700}.cooldown{color:#d97706;font-weight:700}
input,select,textarea{width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:calc(var(--radius) - 4px);background:var(--bg);color:var(--text);font:inherit;margin:4px 0 10px}
label{font-size:12px;color:var(--muted);font-weight:600}
button{padding:9px 14px;border:1px solid var(--accent);background:var(--accent);color:var(--on-accent);border-radius:calc(var(--radius) - 4px);font:inherit;font-weight:700;cursor:pointer}
button.ghost{background:transparent;color:var(--text);border-color:var(--border)}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.themes{display:flex;gap:6px;flex-wrap:wrap}
.themes button{padding:6px 10px;font-size:12px}.themes button.on{outline:2px solid var(--orange);outline-offset:1px}
#login{max-width:380px;margin:12vh auto}.hidden{display:none}.msg{margin:12px 0;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius);background:var(--panel)}
@media(max-width:760px){.layout{grid-template-columns:1fr}aside{border-right:0;border-bottom:1px solid var(--border)}nav{display:flex;flex-wrap:wrap}main{padding:14px}table{display:block;overflow-x:auto}}
</style>
</head>
<body>
<section id="login" class="panel hidden">
  <div class="brand">QRIS Payment<small>Payment dashboard</small></div>
  <p class="sub">Masuk dengan admin key gateway ini.</p>
  <form id="loginForm"><label>Admin key<input type="password" id="adminKey" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>
  <button type="submit" style="width:100%">Masuk</button></form>
  <div id="loginMsg" class="msg hidden"></div>
</section>

<div id="app" class="layout hidden">
  <aside>
    <div class="brand">QRIS Payment<small>ShopeePay + GoPay gateway</small></div>
    <nav>
      <a href="#overview" class="active">Overview</a>
      <a href="#accounts">Akun merchant</a>
      <a href="#invoices">Invoice</a>
      <a href="#connect-shopee">Hubungkan ShopeePay</a>
      <a href="#connect-gopay">Hubungkan GoPay</a>
    </nav>
  </aside>
  <main>
    <div class="top">
      <div><h1>Payment dashboard</h1><div class="sub">Akun merchant, invoice QRIS, dan rekonsiliasi. Hanya payment.</div></div>
      <div class="row"><div class="themes" id="themes"></div><button class="ghost" id="modeToggle">Day / Night</button><button class="ghost" id="logout">Keluar</button></div>
    </div>
    <div id="msg" class="msg hidden"></div>

    <section class="panel" style="margin-bottom:12px">
      <h2>Pilih provider</h2>
      <div class="row" id="providerButtons">
        <button class="ghost on" data-provider="" style="flex:1;padding:14px;font-size:15px">Semua</button>
        <button data-provider="shopeepay" style="flex:1;padding:14px;font-size:15px;background:var(--orange);border-color:var(--orange);color:#fff">ShopeePay</button>
        <button data-provider="gopay" style="flex:1;padding:14px;font-size:15px;background:#00aed6;border-color:#00aed6;color:#fff">GoPay</button>
      </div>
      <div class="row" style="margin-top:10px">
        <button id="connectShopeeBtn" style="flex:1;padding:14px;font-size:15px;background:transparent;border:2px solid var(--orange);color:var(--orange)">+ Hubungkan ShopeePay</button>
        <button id="connectGopayBtn" style="flex:1;padding:14px;font-size:15px;background:transparent;border:2px solid #00aed6;color:#00aed6">+ Hubungkan GoPay</button>
      </div>
    </section>
    <section class="panel" style="margin-bottom:12px">
      <div class="top"><h2>Summary revenue</h2>
        <div class="row">
          <div class="themes" id="periodButtons">
            <button class="ghost on" data-period="today">Hari ini</button>
            <button class="ghost" data-period="last7Days">7 hari</button>
            <button class="ghost" data-period="last30Days">30 hari</button>
          </div>

        </div>
      </div>
      <div id="revenueBox" class="cards" style="margin:12px 0 0"></div>
    </section>
    <section id="overview" class="cards"></section>

    <section id="accounts" class="panel" style="margin-bottom:12px">
      <div class="top"><h2>Akun merchant</h2><button class="ghost" id="pollNow">Poll sekarang</button></div>
      <div id="accountTable"></div>
    </section>

    <section id="invoices" class="panel" style="margin-bottom:12px">
      <h2>Invoice terakhir</h2>
      <div id="invoiceTable"></div>
    </section>

    <section class="panel" style="margin-bottom:12px">
      <h2>Logs</h2>
      <p class="sub">Tersimpan di database gateway, autoprune setelah masa retensi (default 30 hari).</p>
      <div id="eventTable"></div>
    </section>

    <div class="grid" id="connect" style="grid-template-columns:1fr 1fr">
      <section class="panel" id="connect-panel">
        <div class="top"><h2>Hubungkan akun</h2>
          <div class="themes" id="connectTabs">
            <button class="ghost on" data-connect-tab="shopee" style="border-color:var(--orange);color:var(--orange)">ShopeePay</button>
            <button class="ghost" data-connect-tab="gopay" style="border-color:#00aed6;color:#00aed6">GoPay</button>
          </div>
        </div>
        <div id="connect-shopee">
        <form id="shopeeForm">
          <label>Label<input name="label" placeholder="ShopeePay utama" required></label>
          <label>Payload QRIS statis<textarea name="static_qris" rows="3" required></textarea></label>
          <label>Token merchant B:<textarea name="session" rows="2" required autocomplete="off"></textarea></label>
          <button type="submit">Simpan akun ShopeePay</button>
        </form>
        </div>
        <div id="connect-gopay" class="hidden">
        <form id="gopayOtpForm">
          <label>Nomor HP merchant<input name="phone" inputmode="tel" placeholder="08xxxxxxxxxx" required></label>
          <button type="submit" class="ghost">Kirim OTP</button>
        </form>
        <form id="gopayVerifyForm" style="margin-top:14px">
          <label>Kode OTP<input name="otp" inputmode="numeric" autocomplete="one-time-code" required></label>
          <button type="submit">Verifikasi dan simpan akun GoPay</button>
        </form>
        <p class="sub">QRIS statis diambil otomatis dari merchant GoBiz setelah OTP benar. Sesi tersimpan terenkripsi dan tidak pernah ditampilkan lagi.</p>
        </div>
      </section>
      <section class="panel">
        <h2>Buat invoice tes</h2>
        <form id="invoiceForm">
          <label>Nominal dasar (Rp)<input name="amount" type="number" min="1" value="1000" required></label>
          <label>Timeout bayar (menit)<input name="expiry_minutes" type="number" min="1" max="1440" value="15"></label>
          <label>Provider<select name="provider"><option value="">Round robin</option><option value="shopeepay">ShopeePay</option><option value="gopay">GoPay</option></select></label>
          <button type="submit">Buat invoice</button>
        </form>
        <div id="invoiceResult" class="mono" style="margin-top:10px"></div>
      </section>
    </div>
  </main>
</div>

<script>
const themes = ${JSON.stringify(DASHBOARD_THEMES)};
const saved = localStorage.getItem("qris-dashboard-theme");
if (saved && themes.some(t => t.id === saved)) document.documentElement.dataset.theme = saved;
const themeBox = document.getElementById("themes");
for (const t of themes) {
  const b = document.createElement("button");
  b.textContent = t.label; b.className = "ghost" + (document.documentElement.dataset.theme === t.id ? " on" : "");
  b.onclick = () => { document.documentElement.dataset.theme = t.id; localStorage.setItem("qris-dashboard-theme", t.id);
    themeBox.querySelectorAll("button").forEach(x => x.classList.remove("on")); b.classList.add("on"); };
  themeBox.appendChild(b);
}
const savedMode = localStorage.getItem("qris-dashboard-mode");
document.documentElement.dataset.mode = savedMode || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
document.getElementById("modeToggle").onclick = () => {
  const next = document.documentElement.dataset.mode === "dark" ? "light" : "dark";
  document.documentElement.dataset.mode = next;
  localStorage.setItem("qris-dashboard-mode", next);
};
let selectedPeriod = "today";
let selectedProvider = "";
let lastData = null;
function renderRevenue() {
  if (!lastData) return;
  const r = lastData.stats.revenue[selectedPeriod];
  const pick = selectedProvider ? r.byProvider[selectedProvider] : { txCount: r.txCount, amount: r.total };
  const label = selectedProvider === "shopeepay" ? "ShopeePay" : selectedProvider === "gopay" ? "GoPay" : "Semua provider";
  document.getElementById("revenueBox").innerHTML = [
    ["Revenue " + label, rupiah(pick.amount)],
    ["Transaksi lunas", pick.txCount],
    ["ShopeePay", rupiah(r.byProvider.shopeepay.amount)],
    ["GoPay", rupiah(r.byProvider.gopay.amount)],
  ].map(([l, v]) => '<div class="card"><div class="label">' + l + '</div><div class="value">' + v + "</div></div>").join("");
  const rows = lastData.invoices.filter(i => !selectedProvider || i.provider === selectedProvider);
  document.getElementById("invoiceTable").dataset.filtered = rows.length;
}
document.querySelectorAll("#periodButtons button").forEach(b => b.onclick = () => {
  selectedPeriod = b.dataset.period;
  document.querySelectorAll("#periodButtons button").forEach(x => x.classList.toggle("on", x === b));
  renderRevenue();
});
document.querySelectorAll("#providerButtons button").forEach(b => b.onclick = () => {
  selectedProvider = b.dataset.provider;
  document.querySelectorAll("#providerButtons button").forEach(x => x.classList.toggle("on", x === b));
  renderRevenue(); load();
});
const rupiah = n => "Rp" + Number(n).toLocaleString("id-ID");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function showMsg(text, id = "msg") { const el = document.getElementById(id); el.textContent = text; el.classList.remove("hidden"); }
async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "content-type": "application/json" }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
  return body;
}
async function load() {
  try {
    const data = await api("/admin/api/overview");
    lastData = data; renderRevenue();
    document.getElementById("login").classList.add("hidden");
    document.getElementById("app").classList.remove("hidden");
    const s = data.stats;
    document.getElementById("overview").innerHTML = [
      ["Invoice pending", s.pending], ["Lunas hari ini", s.paidToday],
      ["Nominal lunas hari ini", rupiah(s.paidAmountToday)], ["Akun sehat", s.healthyAccounts + " / " + s.accounts],
    ].map(([label, value]) => '<div class="card"><div class="label">' + label + '</div><div class="value">' + value + "</div></div>").join("");
    document.getElementById("accountTable").innerHTML = data.accounts.length
      ? "<table><tr><th>Provider</th><th>Merchant</th><th>NMID</th><th>Status</th><th>Sesi</th><th></th></tr>" +
        data.accounts.map(a => "<tr><td><span class='badge'>" + esc(a.provider) + "</span></td><td>" + esc(a.merchantName) +
          "<div class='sub'>" + esc(a.label) + "</div></td><td class='mono'>" + esc(a.nmid || "-") +
          "</td><td class='" + esc(a.health) + "'>" + esc(a.health) + "</td><td>" + (a.hasSession ? "terhubung" : "belum") +
          "</td><td><div class='row'><button class='ghost' data-cooldown='" + esc(a.id) + "' data-health='" + esc(a.health) + "'>" +
          (a.health === "cooldown" ? "Akhiri cooldown" : "Cooldown 5 menit") + "</button>" +
          "<button class='ghost' data-toggle='" + esc(a.id) + "' data-health='" + esc(a.health) + "'>" +
          (a.health === "disabled" ? "Aktifkan" : "Nonaktifkan") + "</button></div></td></tr>").join("") + "</table>"
      : "<p class='sub'>Belum ada akun merchant. Hubungkan ShopeePay atau GoPay di bawah.</p>";
    const visibleInvoices = data.invoices.filter(i => !selectedProvider || i.provider === selectedProvider);
    document.getElementById("invoiceTable").innerHTML = visibleInvoices.length
      ? "<table><tr><th>Invoice</th><th>Provider</th><th>Total bayar</th><th>Status</th><th>Dibuat</th><th></th></tr>" +
        visibleInvoices.map(i => "<tr><td class='mono'>" + esc(i.id) + "<div class='sub'>" + esc(i.reference) + "</div></td><td>" +
          esc(i.provider) + "</td><td>" + rupiah(i.totalAmount) + "<div class='sub'>" + rupiah(i.baseAmount) + " + kode " + i.uniqueCode +
          "</div></td><td class='" + esc(i.status) + "'>" + esc(i.status) + "</td><td>" + new Date(i.createdAt).toLocaleString("id-ID") +
          "</td><td>" + (i.status === "pending" ? "<button class='ghost' data-approve='" + esc(i.id) + "'>Approve manual</button>" : "") +
          "</td></tr>").join("") + "</table>"
      : "<p class='sub'>Belum ada invoice.</p>";
    document.getElementById("eventTable").innerHTML = data.events.length
      ? "<table><tr><th>Waktu</th><th>Jenis</th><th>Provider</th><th>Pesan</th></tr>" +
        data.events.map(e => "<tr><td>" + new Date(e.created_at).toLocaleString("id-ID") + "</td><td class='mono'>" +
          esc(e.kind) + "</td><td>" + esc(e.provider || "-") + "</td><td>" + esc(e.message) + "</td></tr>").join("") + "</table>"
      : "<p class='sub'>Belum ada log.</p>";
    document.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
      if (!confirm("Approve manual invoice ini? Pastikan mutasi sudah kamu cek sendiri.")) return;
      await api("/admin/api/invoices/" + b.dataset.approve + "/approve", { method: "POST", body: "{}" }); load();
    });
    document.querySelectorAll("[data-cooldown]").forEach(b => b.onclick = async () => {
      await api("/admin/api/accounts/" + b.dataset.cooldown + "/cooldown", { method: "POST",
        body: JSON.stringify({ minutes: b.dataset.health === "cooldown" ? 0 : 5 }) }); load();
    });
    document.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
      await api("/admin/api/accounts/" + b.dataset.toggle + "/health", { method: "POST",
        body: JSON.stringify({ health: b.dataset.health === "disabled" ? "healthy" : "disabled" }) }); load();
    });
  } catch (err) {
    document.getElementById("app").classList.add("hidden");
    document.getElementById("login").classList.remove("hidden");
  }
}
function showConnectTab(which) {
  document.getElementById("connect-shopee").classList.toggle("hidden", which !== "shopee");
  document.getElementById("connect-gopay").classList.toggle("hidden", which !== "gopay");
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
  e.preventDefault();
  try {
    await api("/admin/api/login", { method: "POST", body: JSON.stringify({ admin_key: document.getElementById("adminKey").value }) });
    document.getElementById("adminKey").value = ""; load();
  } catch (err) { showMsg(err.message, "loginMsg"); }
};
document.getElementById("logout").onclick = async () => { await api("/admin/api/logout", { method: "POST", body: "{}" }); load(); };
document.getElementById("pollNow").onclick = async () => {
  try { const r = await api("/admin/api/poll", { method: "POST", body: "{}" });
    showMsg("Poll selesai. Cocok: " + r.matched + (r.errors.length ? ". Error: " + r.errors.join("; ") : "")); load();
  } catch (err) { showMsg(err.message); }
};
document.getElementById("shopeeForm").onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { await api("/admin/api/accounts", { method: "POST", body: JSON.stringify({
    provider: "shopeepay", label: f.get("label"), static_qris: f.get("static_qris"), session: f.get("session") }) });
    e.target.reset(); showMsg("Akun ShopeePay tersimpan."); load();
  } catch (err) { showMsg(err.message); }
};
let otpToken = "";
document.getElementById("gopayOtpForm").onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/gopay/otp", { method: "POST", body: JSON.stringify({ phone: f.get("phone") }) });
    otpToken = r.otp_token || ""; showMsg("OTP terkirim. Masukkan kodenya di bawah.");
  } catch (err) { showMsg(err.message); }
};
document.getElementById("gopayVerifyForm").onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/gopay/verify", { method: "POST",
      body: JSON.stringify({ otp: f.get("otp"), otp_token: otpToken }) });
    e.target.reset(); otpToken = ""; showMsg("Akun GoPay tersimpan: " + r.account.merchantName); load();
  } catch (err) { showMsg(err.message); }
};
document.getElementById("invoiceForm").onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api("/admin/api/invoices", { method: "POST", body: JSON.stringify({
      amount: Number(f.get("amount")), provider: f.get("provider") || undefined,
      expiry_minutes: Number(f.get("expiry_minutes")) || undefined }) });
    document.getElementById("invoiceResult").textContent =
      r.invoice.id + " total " + rupiah(r.invoice.totalAmount) + " payload: " + r.invoice.qrPayload;
    load();
  } catch (err) { showMsg(err.message); }
};
load();
setInterval(() => { if (!document.getElementById("app").classList.contains("hidden")) load(); }, 15000);
</script>
</body>
</html>`;
}
