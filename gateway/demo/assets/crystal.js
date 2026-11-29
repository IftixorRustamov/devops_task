import { courierChart, duration, esc, fmtNum, hourlyChart, stageChart, statusChart } from "./charts.js";

const $ = (id) => document.getElementById(id);
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const months = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
const weekdays = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function fmtDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${date.getDate()} ${months[date.getMonth()]} · ${time.format(date)}`;
}
const roles = { admin: "Administrator", operator: "Operator", courier: "Kuryer" };
const demoPassword = "demo-parol-1";
const demoUsers = [{ username: "op1", role: "operator" }, { username: "ali", role: "courier" }, { username: "vali", role: "courier" }];
const steps = [
  { status: "Yangi", tone: "new", icon: "box", action: "receive", label: "Omborga qabul qilish" },
  { status: "Omborda", tone: "ware", icon: "warehouse", action: "dispatch", label: "Yo‘lga chiqarish" },
  { status: "Yo‘lda", tone: "transit", icon: "truck", action: "deliver", label: "Topshirildi" },
  { status: "Yetkazildi", tone: "done", icon: "check" },
];
const cancelled = "Bekor qilindi";
const statuses = [...steps, { status: cancelled, tone: "bad", icon: "x" }];
const pageInfo = {
  login: { label: "Kirish", icon: "login" },
  dashboard: { label: "Umumiy ko‘rinish", icon: "grid", description: "Buyurtmalar va kuryerlar bo‘yicha ko‘rsatkichlar." },
  orders: { label: "Buyurtmalar", icon: "box", description: "Jo‘natmalarni toping va keyingi bosqichga o‘tkazing." },
  courier: { label: "Yetkazmalarim", icon: "truck", description: "Sizga biriktirilgan buyurtmalar." },
  users: { label: "Foydalanuvchilar", icon: "users", description: "Xodimlar hisoblari va rollari." },
  track: { label: "Kuzatish", icon: "pin" },
  log: { label: "So‘rovlar jurnali", nav: "Jurnal", icon: "list", description: "Ushbu seansdagi API so‘rovlari va javoblari." },
};
const rolePages = {
  public: ["login", "track", "log"],
  admin: ["dashboard", "orders", "users", "track", "log"],
  operator: ["dashboard", "orders", "track", "log"],
  courier: ["courier", "track", "log"],
};
const state = { session: null, page: "login", logs: [], order: null };
const list = { filter: "", items: [], counts: {}, total: 0, request: 0 };
let dashboardTimer, dashboardRequest = 0, searchTimer, orderRequest = 0;

function chip(status) {
  const tone = statuses.find((step) => step.status === status)?.tone || "new";
  return `<span class="chip" data-tone="${tone}">${esc(status || "Holat noma’lum")}</span>`;
}

function empty(symbol, title, detail = "") {
  return `<div class="empty"><span class="empty-icon">${icon(symbol)}</span>
    <strong class="empty-title">${esc(title)}</strong>${detail ? `<p>${esc(detail)}</p>` : ""}</div>`;
}

function errorState(text, retry = "") {
  return `<div class="error-state" role="status">${icon("alert")}<p>${esc(text)}</p>${retry}</div>`;
}

function setError(id, text = "") {
  const element = $(id);
  element.hidden = !text;
  element.textContent = text;
}

function actionButton(attribute, label, symbol = "refresh") {
  return `<button class="btn btn-secondary" type="button" ${attribute}>${icon(symbol)}${esc(label)}</button>`;
}

function toast(text, kind = "ok") {
  const el = document.createElement("div");
  el.className = "toast";
  el.dataset.kind = kind;
  el.innerHTML = `${icon(kind === "error" ? "alert" : "check")}<span>${esc(text)}</span>`;
  const toasts = $("toasts");
  toasts.append(el);
  if (toasts.childElementCount > 2) toasts.firstElementChild.remove();
  setTimeout(() => el.remove(), kind === "error" ? 5500 : 3200);
}

async function busy(button, task) {
  if (!button || button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    await task();
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function writeLog(what, method, path, payload) {
  const { access_token, refresh_token, ...body } = payload.data;
  state.logs.unshift({ what, method, path, status: payload.status, body, at: new Date(), id: payload.id });
  state.logs.splice(200);
  if (state.page === "log") renderLog();
}

async function fetchJson(method, path, body, token) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const response = await fetch(path, {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout?.(12000),
    });
    const payload = await response.json().catch(() => null);
    const data = payload && typeof payload === "object" ? payload : {};
    return { status: response.status, data, id: response.headers.get("X-Request-ID") };
  } catch (error) {
    const message = error.name === "TimeoutError" ? "Server javobi kutilgan vaqtdan oshdi." : "Server bilan aloqa uzildi.";
    return { status: 0, data: { error: message } };
  }
}

function renewSession(session) {
  if (session.renewal) return session.renewal;
  const path = "/api/v1/auth/refresh";
  session.renewal = fetchJson("POST", path, { refresh_token: session.refresh }).then((result) => {
    if (state.session === session) writeLog("Token yangilanishi", "POST", path, result);
    if (result.status === 200) {
      session.token = result.data.access_token;
      session.refresh = result.data.refresh_token;
    }
    return result;
  }).finally(() => { session.renewal = null; });
  return session.renewal;
}

async function api(what, method, path, body, { auth = true, quiet = false } = {}) {
  const owner = state.session;
  const session = auth ? owner : null;
  const token = session?.token;
  let result = await fetchJson(method, path, body, token);
  if (session && state.session === session && result.status === 401) {
    if (session.token === token) result = await renewSession(session);
    if (state.session === session && (result.status === 200 || session.token !== token)) {
      result = await fetchJson(method, path, body, session.token);
    }
  }
  if (state.session !== owner) return { stale: true, status: 0, data: {} };
  if (!quiet || result.status >= 400 || result.status === 0) writeLog(what, method, path, result);
  if (session && result.status === 401) {
    signOut("Sessiya tugadi. Qayta kiring.");
    return { ...result, stale: true };
  }
  return result;
}

function renderNav(id, pages) {
  $(id).innerHTML = pages.map((key) => {
    const info = pageInfo[key];
    return `<button type="button" class="nav-item" data-page="${key}" ${key === state.page ? 'aria-current="page"' : ""}>
      ${icon(info.icon)}<span>${info.nav || info.label}</span></button>`;
  }).join("");
}

function renderPage() {
  const user = state.session?.user;
  const pages = rolePages[user?.role || "public"];
  if (!pages.includes(state.page)) state.page = pages[0];
  const page = state.page;
  const info = pageInfo[page];

  document.body.dataset.mode = user ? "workspace" : "public";
  document.body.dataset.page = page;
  document.title = page === "login" ? "Crystal Logistics" : `${info.label} · Crystal Logistics`;
  $("public-header").hidden = Boolean(user);
  $("sidebar").hidden = !user;
  if (user) {
    renderNav("nav", pages);
    $("me-name").textContent = user.username;
    $("me-role").textContent = roles[user.role];
    $("me-avatar").textContent = user.username.slice(0, 1);
  } else {
    renderNav("public-nav", page === "login" ? ["track", "log"] : ["track", "log", "login"]);
  }

  for (const key of Object.keys(pageInfo)) $(`view-${key}`).hidden = key !== page;
  $("page-head").hidden = page === "login" || page === "track";
  $("page-title").textContent = info.label;
  $("page-description").textContent = info.description || "";
  const canCreate = page === "orders" || page === "dashboard";
  $("page-actions").innerHTML = canCreate ? `<button class="btn btn-primary" type="button" data-create>
    ${icon("plus")}Yangi buyurtma</button>` : page === "courier" ?
    actionButton('data-retry="courier"', "Yangilash") : "";

  clearInterval(dashboardTimer);
  if (page === "orders") {
    renderFilters();
    loadOrders();
  }
  if (page === "dashboard") {
    const today = new Date();
    $("today").textContent = `${weekdays[today.getDay()]}, ${today.getDate()} ${months[today.getMonth()]}`;
    loadDashboard();
    dashboardTimer = setInterval(() => {
      if (!document.hidden && !$("order-dialog").open && !$("create-dialog").open &&
          !$("dashboard-charts").contains(document.activeElement)) loadDashboard(true);
    }, 10000);
  }
  if (page === "courier") loadCourier();
  if (page === "users") loadUsers();
  if (page === "log") renderLog();
}

function go(page) {
  if (!rolePages[state.session?.user.role || "public"].includes(page)) return;
  if (page !== "track" && new URLSearchParams(location.search).has("track")) history.replaceState(null, "", "/");
  state.page = page;
  renderPage();
  window.scrollTo(0, 0);
  $(page === "login" ? "login-title" : page === "track" ? "track-title" : "page-title").focus({ preventScroll: true });
  $("nav").querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function signOut(message = "") {
  state.session = null;
  state.order = null;
  state.logs = [];
  clearTimeout(searchTimer);
  Object.assign(list, { filter: "", items: [], counts: {}, total: 0, request: list.request + 1 });
  for (const id of ["orders-list", "users", "courier-list", "courier-done-list", "log", "order-card", "kpis",
    "chart-hourly", "chart-status", "chart-stages", "chart-couriers"]) $(id).replaceChildren();
  for (const id of ["order-dialog", "create-dialog"]) $(id).close();
  for (const id of ["order-form", "user-form", "login-form"]) $(id).reset();
  for (const id of ["order-error", "user-error", "login-error"]) setError(id);
  for (const id of ["orders-footer", "courier-done", "dashboard-charts"]) $(id).hidden = true;
  $("order-search").value = "";
  $("login-pass").type = "password";
  renderPasswordButton();
  for (const button of document.querySelectorAll("[data-demo]")) button.removeAttribute("aria-pressed");
  go("login");
  setError("login-error", message);
}

function renderPasswordButton() {
  const visible = $("login-pass").type === "text";
  const button = $("toggle-password");
  button.innerHTML = icon(visible ? "eye-off" : "eye");
  button.setAttribute("aria-label", visible ? "Parolni yashirish" : "Parolni ko‘rsatish");
}

$("toggle-password").addEventListener("click", () => {
  $("login-pass").type = $("login-pass").type === "password" ? "text" : "password";
  renderPasswordButton();
});

$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const username = $("login-user").value.trim();
  const password = $("login-pass").value;
  if (!username) {
    $("login-user").focus();
    return setError("login-error", "Loginni kiriting.");
  }
  setError("login-error");
  busy(event.submitter || $("login-submit"), async () => {
    const result = await api("Tizimga kirish", "POST", "/api/v1/auth/login", { username, password }, { auth: false });
    if (result.stale) return;
    if (result.status !== 200) {
      return setError("login-error", result.data.error || "Hisobga kirib bo‘lmadi. Qayta urinib ko‘ring.");
    }
    const { access_token: token, refresh_token: refresh, user } = result.data;
    state.session = { token, refresh, user };
    $("login-pass").value = "";
    go(rolePages[user.role][0]);
  });
});

$("login-form").addEventListener("input", () => {
  setError("login-error");
  for (const button of document.querySelectorAll("[data-demo]")) button.removeAttribute("aria-pressed");
});
document.querySelectorAll("[data-demo]").forEach((button) => button.addEventListener("click", () => {
  const username = button.dataset.demo;
  $("login-user").value = username;
  $("login-pass").value = username === "admin" ? "" : demoPassword;
  $("login-pass").type = "password";
  renderPasswordButton();
  setError("login-error");
  for (const choice of document.querySelectorAll("[data-demo]")) choice.setAttribute("aria-pressed", String(choice === button));
  $(username === "admin" ? "login-pass" : "login-submit").focus();
}));

$("logout").addEventListener("click", () => {
  busy($("logout"), async () => {
    const session = state.session;
    signOut();
    if (session.renewal) await session.renewal;
    await fetchJson("POST", "/api/v1/auth/logout", { refresh_token: session.refresh });
  });
});

function renderFilters() {
  const filterElement = $("filters");
  const preserveFocus = filterElement.contains(document.activeElement);
  const active = document.activeElement?.dataset.filterStatus;
  const total = Object.values(list.counts).reduce((sum, value) => sum + value, 0);
  const filters = [["", "Barchasi", total], ...statuses.map(({ status }) => [status, status, list.counts[status] || 0])];

  filterElement.innerHTML = filters.map(([value, label, count]) =>
    `<button class="filter" type="button" data-filter-status="${esc(value)}" aria-pressed="${list.filter === value}">
      ${esc(label)}<span class="num">${fmtNum(count)}</span>
    </button>`).join("");
  if (preserveFocus) Array.from(filterElement.children).find((button) => button.dataset.filterStatus === active)?.focus();
}

function ordersTable(items) {
  return `<table class="orders-table">
    <caption class="sr">Buyurtmalar ro‘yxati</caption>
    <thead><tr><th scope="col">Buyurtma kodi</th><th scope="col">Qabul qiluvchi</th>
      <th scope="col">Holat</th><th scope="col">Yaratilgan</th></tr></thead>
    <tbody>${items.map((order) => `<tr>
      <td><button type="button" class="order-open" data-order="${esc(order.code)}">
        <span class="shipment-icon">${icon("box")}</span><span class="mono">${esc(order.code)}</span>
      </button></td>
      <td><div class="cell-primary">${esc(order.recipient_name || "—")}</div><div class="cell-secondary">${esc(order.address)}</div></td>
      <td>${chip(order.status)}</td><td class="cell-secondary num">${esc(fmtDate(order.created_at))}</td>
    </tr>`).join("")}</tbody>
  </table>`;
}

async function loadOrders(more = false) {
  const request = ++list.request;
  const q = $("order-search").value.trim();
  const params = new URLSearchParams({ limit: 20, offset: more ? list.items.length : 0 });
  if (list.filter) params.set("status", list.filter);
  if (q) params.set("q", q);

  const box = $("orders-list");
  box.setAttribute("aria-busy", "true");
  if (!more) $("orders-footer").hidden = true;
  if (!list.items.length) box.innerHTML = '<p class="loading">Buyurtmalar yuklanmoqda…</p>';
  const result = await api("Buyurtmalar ro‘yxati", "GET", `/api/v1/orders?${params}`, undefined, { quiet: true });
  if (result.stale || request !== list.request) return;
  box.setAttribute("aria-busy", "false");
  if (result.status !== 200) {
    box.innerHTML = errorState(result.data.error || "Buyurtmalar yuklanmadi.", actionButton('data-retry="orders"', "Qayta urinish"));
    $("orders-footer").hidden = true;
    return;
  }

  const focusedCode = box.contains(document.activeElement) ? document.activeElement.dataset.order : null;
  list.items = more ? [...list.items, ...result.data.items] : result.data.items;
  list.counts = result.data.counts;
  list.total = result.data.total;
  renderFilters();
  box.innerHTML = list.items.length ? ordersTable(list.items) : q || list.filter ?
    empty("search", "Mos buyurtma topilmadi", "Qidiruv so‘zi yoki holat filtrini o‘zgartiring.") :
    empty("box", "Hozircha buyurtma yo‘q", "Boshlash uchun «Yangi buyurtma» tugmasini bosing.");
  $("orders-footer").hidden = !list.items.length;
  $("orders-count").textContent = `${fmtNum(list.total)} tadan ${fmtNum(list.items.length)} tasi ko‘rsatildi`;
  $("orders-more").hidden = list.items.length >= list.total;
  if (focusedCode) Array.from(box.querySelectorAll("[data-order]")).find((button) => button.dataset.order === focusedCode)?.focus();
}

$("order-search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  list.request += 1;
  $("orders-footer").hidden = true;
  searchTimer = setTimeout(loadOrders, 240);
});
$("orders-refresh").addEventListener("click", (event) => busy(event.currentTarget, () => loadOrders()));
$("orders-more").addEventListener("click", (event) => busy(event.currentTarget, () => loadOrders(true)));

function showCreate() {
  setError("order-error");
  $("create-dialog").showModal();
}

$("order-form").addEventListener("input", () => setError("order-error"));
$("order-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = Object.fromEntries([...new FormData(form)].map(([field, value]) => [field, value.trim()]));
  if (!body.recipient_name || !body.address) {
    $(body.recipient_name ? "order-address" : "order-name").focus();
    return setError("order-error", "Qabul qiluvchi va yetkazish manzilini kiriting.");
  }
  setError("order-error");
  busy(event.submitter || form.querySelector('[type="submit"]'), async () => {
    const result = await api("Buyurtma yaratish", "POST", "/api/v1/orders", body);
    if (result.stale) return;
    if (result.status !== 201) return setError("order-error", result.data.error || "Buyurtma yaratilmadi.");
    const dialog = $("create-dialog");
    const showDetails = dialog.open;
    dialog.close();
    form.reset();
    toast("Buyurtma yaratildi");
    refreshCurrentPage();
    if (showDetails) openOrder(result.data.code);
  });
});

function refreshCurrentPage() {
  if (state.page === "orders") loadOrders();
  if (state.page === "dashboard") loadDashboard();
}

async function openOrder(code, focusPrimary = false, feedback = "") {
  const dialog = $("order-dialog");
  const card = $("order-card");
  const request = ++orderRequest;
  state.order = null;
  card.innerHTML = '<p class="loading" role="status">Buyurtma yuklanmoqda…</p>';
  if (!dialog.open) dialog.showModal();
  const result = await api("Buyurtma tafsilotlari", "GET", `/api/v1/orders/${encodeURIComponent(code)}`);
  if (result.stale || request !== orderRequest || !dialog.open) return;
  if (result.status !== 200) {
    card.innerHTML = errorState(result.data.error || "Buyurtma tafsilotlari yuklanmadi.",
      actionButton(`data-order="${esc(code)}"`, "Qayta urinish"));
    return;
  }
  state.order = result.data;
  renderOrder();
  if (feedback) $("order-feedback").textContent = feedback;
  if (focusPrimary) (card.querySelector("[data-primary-action]") || dialog.querySelector("[data-close-dialog]")).focus();
}

$("order-dialog").addEventListener("close", () => {
  if ($("order-dialog").open) return;
  orderRequest += 1;
  state.order = null;
  $("order-card").replaceChildren();
});

const trackUrl = (code) => `${location.origin}/?track=${encodeURIComponent(code)}`;

function phoneLink(phone, label, classes = "") {
  if (!phone) return "";
  const digits = String(phone).replace(/[^\d+]/g, "");
  const digitsOnly = digits.replace(/\D/g, "");
  const formatted = digitsOnly.length === 12 ? `+${digitsOnly.slice(0, 3)} ${digitsOnly.slice(3, 5)} ${digitsOnly.slice(5, 8)} ${digitsOnly.slice(8, 10)} ${digitsOnly.slice(10)}` : phone;
  return `<a class="${classes}" href="tel:${esc(digits)}">${label || esc(formatted)}</a>`;
}

function progress(order) {
  const current = steps.findIndex((step) => step.status === order.status);
  const dates = Object.fromEntries((order.history || []).map(({ status, created_at }) => [status, created_at]));
  return `<h3>Yetkazish bosqichlari</h3><ol class="steps">${steps.map(({ status, icon: symbol }, index) => {
    const condition = index === current ? "current" : index < current ? "done" : "upcoming";
    return `<li class="step" data-state="${condition}" ${index === current ? 'aria-current="step"' : ""}>
      <span class="step-dot">${icon(index < current ? "check" : symbol)}</span><span class="step-name">${esc(status)}</span>
      <span class="step-time">${dates[status] ? esc(fmtDate(dates[status])) : ""}</span></li>`;
  }).join("")}</ol>`;
}

function orderActions(order, confirmCancel) {
  if (order.status === cancelled) {
    return `<div class="error-state">${icon("x")}<p>${esc(order.cancel_reason || "Buyurtma bekor qilingan.")}</p></div>`;
  }
  if (order.status === "Yetkazildi") return `<p class="done-note">${icon("check")} Mijozga topshirildi</p>`;
  if (confirmCancel) {
    return `<form class="action-box" id="cancel-form" data-tone="bad">
      <div class="field"><label for="cancel-reason">Bekor qilish sababi (ixtiyoriy)</label>
        <input class="input" id="cancel-reason" maxlength="200" placeholder="Masalan, mijoz qabul qilmadi"></div>
      <div class="drawer-actions"><button class="btn btn-secondary" id="cancel-back" type="button">Orqaga</button>
        <button class="btn btn-danger" type="submit">Bekor qilishni tasdiqlash</button></div></form>`;
  }
  if (order.status === "Omborda" && !order.courier) {
    return `<form class="action-box" id="assign-form">
      <div class="action-row"><div class="field"><label for="assign-courier">Faol kuryer logini</label>
        <input class="input" id="assign-courier" maxlength="32" placeholder="Masalan, ali" autocomplete="off" autocapitalize="none" required data-primary-action></div>
        <button class="btn btn-primary" type="submit">${icon("users")}Biriktirish</button></div>
      <p class="meta">Kuryer biriktirilgach, buyurtmani yo‘lga chiqarish mumkin.</p></form>`;
  }
  const step = steps.find(({ status }) => status === order.status);
  return step?.action ? `<div class="action-box"><button class="btn btn-primary" type="button" data-primary-action
    data-advance="${step.action}">${icon(step.icon)}${esc(step.label)}</button></div>` : "";
}

function renderOrder(confirmCancel = false) {
  const order = state.order;
  const card = $("order-card");
  const canCancel = ["Yangi", "Omborda"].includes(order.status);
  card.innerHTML = `<div class="order-head"><strong class="order-code mono">${esc(order.code)}</strong>${chip(order.status)}</div>
    <dl class="facts">
      <div><dt>Qabul qiluvchi</dt><dd>${esc(order.recipient_name || "—")}</dd></div>
      <div><dt>Telefon</dt><dd>${phoneLink(order.recipient_phone) || "—"}</dd></div>
      <div class="full-width"><dt>Manzil</dt><dd>${esc(order.address)}</dd></div>
      <div><dt>Kuryer</dt><dd>${esc(order.courier || "Biriktirilmagan")}</dd></div>
      <div><dt>Yaratilgan</dt><dd class="num">${esc(fmtDate(order.created_at))}</dd></div>
    </dl>
    <div class="details-share"><button class="btn btn-secondary" type="button" id="copy-link">${icon("link")}Kuzatuv havolasini nusxalash</button>
      <div class="field" id="share-fallback" hidden><label for="share-url">Kuzatuv havolasi</label>
        <input class="input" id="share-url" readonly value="${esc(trackUrl(order.code))}"></div></div>
    ${progress(order)}${orderActions(order, confirmCancel)}
    <p class="meta order-feedback" id="order-feedback" role="status"></p>
    <p class="form-error order-feedback" id="order-action-error" role="alert" hidden></p>
    ${canCancel && !confirmCancel ? '<button class="link-danger" type="button" id="cancel-open">Buyurtmani bekor qilish</button>' : ""}`;
  $("copy-link").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(trackUrl(order.code));
      if (state.order === order) $("order-feedback").textContent = "Havola nusxalandi.";
    } catch {
      if (state.order !== order) return;
      $("share-fallback").hidden = false;
      $("share-url").select();
    }
  });
  $("cancel-open")?.addEventListener("click", () => {
    renderOrder(true);
    $("cancel-reason").focus();
  });
  $("cancel-back")?.addEventListener("click", () => {
    renderOrder();
    $("cancel-open").focus();
  });
  $("assign-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const courier = $("assign-courier").value.trim().toLowerCase();
    if (!courier) {
      $("assign-courier").focus();
      return setError("order-action-error", "Kuryer loginini kiriting.");
    }
    busy(event.submitter || event.currentTarget.querySelector('[type="submit"]'),
      () => changeOrder(order, "assign", { courier }, "Kuryer biriktirildi."));
  });
  $("cancel-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(event.submitter || event.currentTarget.querySelector('[type="submit"]'),
      () => changeOrder(order, "cancel", { reason: $("cancel-reason").value.trim() }, "Buyurtma bekor qilindi."));
  });
  const advance = card.querySelector("[data-advance]");
  advance?.addEventListener("click", () => busy(advance, () => changeOrder(order, advance.dataset.advance)));
}

async function changeOrder(order, action, body, message) {
  setError("order-action-error");
  const path = `/api/v1/orders/${encodeURIComponent(order.code)}/${action}`;
  const result = await api("Buyurtma holatini yangilash", "POST", path, body);
  if (result.stale) return;
  const showingOrder = $("order-dialog").open && state.order === order;
  if (result.status !== 200) {
    const error = result.data.error || "Amal bajarilmadi.";
    return showingOrder ? setError("order-action-error", error) : toast(error, "error");
  }
  const feedback = message || `Yangi holat: ${result.data.status}`;
  if (showingOrder) openOrder(order.code, true, feedback);
  else toast(feedback);
  refreshCurrentPage();
}

let courierRequest = 0;

async function loadCourier() {
  const request = ++courierRequest;
  const session = state.session;
  const notice = $("courier-notice");
  const container = $("courier-list");
  if (!container.childElementCount) notice.innerHTML = '<p class="loading">Yetkazmalar yuklanmoqda…</p>';
  const result = await api("Yetkazmalarim", "GET", "/api/v1/couriers/me/assignments");
  if (result.stale || request !== courierRequest) return;
  const retry = actionButton('data-retry="courier"', "Qayta urinish");
  if (result.status !== 200) {
    notice.innerHTML = errorState(result.data.error || "Yetkazmalar yuklanmadi.", retry);
    return;
  }

  const details = await Promise.all(result.data.items.map(({ code }) =>
    api("Kuryer buyurtmasi", "GET", `/api/v1/orders/${encodeURIComponent(code)}`, undefined, { quiet: true })));
  if (state.session !== session || request !== courierRequest) return;
  const orders = details.filter(({ status }) => status === 200).map(({ data }) => data);
  const active = orders.filter(({ status }) => status === "Omborda" || status === "Yo‘lda");
  const complete = orders.filter(({ status }) => status === "Yetkazildi" || status === cancelled);
  const incomplete = orders.length !== details.length;
  notice.innerHTML = incomplete ? errorState("Ayrim buyurtma tafsilotlari yuklanmadi.", retry) : "";
  container.innerHTML = active.length ? active.map(courierCard).join("") : incomplete ? "" :
    `<div class="card courier-empty">${empty("truck", "Faol yetkazma yo‘q", "Yangi biriktirishlar shu yerda ko‘rinadi.")}</div>`;
  $("courier-done").hidden = !complete.length;
  $("courier-done-title").textContent = `Yakunlangan yetkazmalar · ${fmtNum(complete.length)}`;
  $("courier-done-list").innerHTML = complete.map((order) => `<div class="person-row">
    <span class="shipment-icon">${icon("box")}</span>
    <div><div class="cell-primary">${esc(order.recipient_name || "—")}</div><div class="cell-secondary mono">${esc(order.code)}</div></div>
    ${chip(order.status)}
  </div>`).join("");
}

function courierCard(order) {
  const canDeliver = order.status === "Yo‘lda";
  return `<article class="card delivery-card">
    <div class="order-head"><h3>${esc(order.recipient_name || "Qabul qiluvchi")}</h3>${chip(order.status)}</div>
    <p class="delivery-address">${icon("pin")}${esc(order.address)}</p>
    <div><p class="meta mono">${esc(order.code)}</p>${order.recipient_phone ? phoneLink(order.recipient_phone) : ""}</div>
    <div class="delivery-actions">
      ${phoneLink(order.recipient_phone, icon("phone") + "Qo‘ng‘iroq", "btn btn-secondary")}
      ${canDeliver ? `<button type="button" class="btn btn-primary" data-deliver="${esc(order.code)}">${icon("check")}Topshirildi</button>` : ""}
    </div>${canDeliver ? "" : '<p class="meta">Buyurtma yo‘lga chiqishini kuting.</p>'}
  </article>`;
}

async function completeDelivery(code) {
  const result = await api("Buyurtmani topshirish", "POST", `/api/v1/orders/${encodeURIComponent(code)}/deliver`);
  if (result.stale) return;
  if (result.status !== 200) return toast(result.data.error || "Buyurtma topshirilmadi.", "error");
  toast("Buyurtma topshirildi.");
  await loadCourier();
}

let usersRequest = 0;

async function loadUsers() {
  const request = ++usersRequest;
  const box = $("users");
  if (!box.childElementCount) box.innerHTML = '<p class="loading">Foydalanuvchilar yuklanmoqda…</p>';
  const result = await api("Foydalanuvchilar ro‘yxati", "GET", "/api/v1/auth/users", undefined, { quiet: true });
  if (result.stale || request !== usersRequest) return;
  if (result.status !== 200) {
    box.innerHTML = errorState(result.data.error || "Foydalanuvchilar yuklanmadi.", actionButton('data-retry="users"', "Qayta urinish"));
    return;
  }

  box.innerHTML = result.data.items.map(({ username, role, active }) => `<div class="person-row">
    <span class="avatar" aria-hidden="true">${esc(username.slice(0, 1))}</span>
    <div><div class="cell-primary">${esc(username)}</div><div class="cell-secondary">${esc(roles[role] || role)}</div></div>
    <span class="chip" data-tone="${active ? "done" : "bad"}">${active ? "Faol" : "Bloklangan"}</span>
  </div>`).join("");
}

$("user-form").addEventListener("input", () => setError("user-error"));
$("user-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const username = $("user-name").value.trim();
  const password = $("user-pass").value;
  const role = $("user-role").value;
  setError("user-error");
  busy(event.submitter || form.querySelector('[type="submit"]'), async () => {
    const result = await api("Foydalanuvchi yaratish", "POST", "/api/v1/auth/users", { username, password, role });
    if (result.stale) return;
    if (result.status !== 201) return setError("user-error", result.data.error || "Foydalanuvchi yaratilmadi.");
    form.reset();
    toast(`${result.data.username} yaratildi.`);
    loadUsers();
  });
});

$("seed-demo").addEventListener("click", (event) => {
  busy(event.currentTarget, async () => {
    setError("user-error");
    let created = 0;
    for (const user of demoUsers) {
      const result = await api("Namoyish hisobi yaratish", "POST", "/api/v1/auth/users", { ...user, password: demoPassword });
      if (result.stale) return;
      if (result.status === 201) created += 1;
      else if (result.status !== 409) {
        setError("user-error", result.data.error || "Namoyish hisobini yaratib bo‘lmadi.");
        return loadUsers();
      }
    }
    toast(created ? `${created} ta namoyish hisobi qo‘shildi.` : "Namoyish hisoblari allaqachon mavjud.");
    loadUsers();
  });
});

function trackTimeline(events) {
  const labels = { "order.created": "Buyurtma yaratildi", "courier.assigned": "Kuryer biriktirildi" };
  return `<ol class="timeline">${events.map((event) => `<li>
    <span class="tl-dot">${icon(event.event === "courier.assigned" ? "truck" : "check")}</span>
    <span class="tl-name">${esc(labels[event.event] || event.status || "Holat yangilandi")}</span>
    <time class="tl-time num" datetime="${esc(event.at)}">${esc(fmtDate(event.at))}</time>
  </li>`).join("")}</ol>`;
}

$("track-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("track-code");
  const code = input.value.trim().toUpperCase();
  const box = $("track-result");
  box.hidden = false;
  if (!/^[A-Z0-9-]{1,64}$/.test(code)) {
    box.innerHTML = errorState("Kuzatuv kodini tekshiring. Masalan, CRY-…");
    input.focus();
    return;
  }
  input.value = code;
  busy(event.submitter || $("track-submit"), async () => {
    box.innerHTML = '<p class="loading">Kuzatuv ma’lumoti yuklanmoqda…</p>';
    const result = await api("Ommaviy kuzatuv", "GET", `/api/v1/tracking/${encodeURIComponent(code)}`, undefined, { auth: false });
    if (result.stale) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    if (result.status === 404) {
      box.innerHTML = empty("search", "Buyurtma topilmadi", "Kodni tekshiring. Yangi buyurtma bo‘lsa, biroz kutib yana urinib ko‘ring.");
      return;
    }
    if (result.status !== 200) {
      box.innerHTML = errorState(result.data.error || "Kuzatuv ma’lumotini yuklab bo‘lmadi.");
      return;
    }

    const track = result.data;
    if (state.page === "track" && !state.session) history.replaceState(null, "", trackUrl(track.code));
    box.innerHTML = `<div class="order-head">
      <div><p class="meta">Kuzatuv kodi</p><strong class="order-code mono">${esc(track.code)}</strong></div>
      ${chip(track.status)}
    </div>
    <h2>Yetkazma tarixi</h2>${trackTimeline(track.timeline)}`;
  });
});

function renderLog() {
  $("log").innerHTML = state.logs.length ? state.logs.map((entry) => `<div class="log-row">
    <span class="code-badge num" data-ok="${entry.status > 0 && entry.status < 400}">${entry.status || "—"}</span>
    <details><summary><strong>${esc(entry.what)}</strong><br>
      <span class="meta mono">${esc(entry.method)} ${esc(entry.path)}</span></summary>
      ${entry.id ? `<p class="meta">So‘rov ID <span class="mono">${esc(entry.id)}</span></p>` : ""}
      <pre>${esc(JSON.stringify(entry.body, null, 2))}</pre></details>
    <time class="tl-time num" datetime="${entry.at.toISOString()}">${esc(clock.format(entry.at))}</time>
  </div>`).join("") : empty("list", "So‘rovlar hali yo‘q", "Kiring yoki buyurtmani kuzating, javob shu yerda chiqadi.");
}

function kpi(symbol, tone, value, label) {
  return `<article class="card kpi"><span class="kpi-icon" data-tone="${tone}">${icon(symbol)}</span>
    <div><span class="kpi-label">${esc(label)}</span><strong class="kpi-value num">${esc(value)}</strong></div>
  </article>`;
}

function updatePanel(id, content, data = content) {
  const panel = $(id);
  const key = JSON.stringify(data);
  if (panel.dataset.key === key && panel.childElementCount) return;
  panel.dataset.key = key;
  panel.innerHTML = content;
}

async function loadDashboard(quiet = false) {
  const request = ++dashboardRequest;
  if (!$("kpis").childElementCount) $("dashboard-status").innerHTML = '<p class="loading">Ko‘rsatkichlar yuklanmoqda…</p>';
  const [orders, couriers] = await Promise.all([
    api("Buyurtma ko‘rsatkichlari", "GET", "/api/v1/stats", undefined, { quiet }),
    api("Kuryer ko‘rsatkichlari", "GET", "/api/v1/couriers/stats", undefined, { quiet }),
  ]);
  if (orders.stale || request !== dashboardRequest || state.page !== "dashboard") return;
  const retry = actionButton('data-retry="dashboard"', "Qayta urinish");
  if (orders.status !== 200) {
    $("dashboard-status").innerHTML = errorState(orders.data.error || "Ko‘rsatkichlar yuklanmadi.", retry);
    return;
  }

  $("dashboard-status").replaceChildren();
  const data = orders.data;
  const counts = data.by_status;
  const delivered = data.total ? `${fmtNum(Math.round((counts["Yetkazildi"] || 0) / data.total * 100))}%` : "—";
  updatePanel("kpis", [
    kpi("box", "brand", fmtNum(data.total), "Jami buyurtmalar"),
    kpi("truck", "transit", fmtNum(counts["Yo‘lda"] || 0), "Yo‘lda"),
    kpi("check", "done", delivered, "Yetkazilgan ulushi"),
    kpi("clock", "ware", duration(data.delivery_avg_seconds), "O‘rtacha yetkazish"),
  ].join(""));
  $("dashboard-charts").hidden = false;
  updatePanel("chart-hourly", hourlyChart(data.created_per_hour), data.created_per_hour);
  updatePanel("chart-status", statusChart(statuses, counts, data.total), counts);
  updatePanel("chart-stages", stageChart(data.stage_avg_seconds), data.stage_avg_seconds);
  if (couriers.status === 200) {
    const items = couriers.data.items;
    updatePanel("chart-couriers", items.length ? courierChart(items) : empty("truck", "Kuryerlar hali biriktirilmagan"), items);
  } else {
    updatePanel("chart-couriers", errorState(couriers.data.error || "Kuryer ko‘rsatkichlari yuklanmadi.", retry));
  }
}

const reload = { orders: loadOrders, dashboard: loadDashboard, courier: loadCourier, users: loadUsers };

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { page, order, filterStatus, deliver, retry, hour } = button.dataset;
  if (button.hasAttribute("data-home")) return go(rolePages[state.session?.user.role || "public"][0]);
  if (page) return go(page);
  if (button.hasAttribute("data-close-dialog")) return button.closest("dialog").close();
  if (button.hasAttribute("data-create")) return showCreate();
  if (order) return openOrder(order);
  if (deliver) return busy(button, () => completeDelivery(deliver));
  if (retry) return busy(button, () => reload[retry]());
  if (hour) $("chart-hour-value").textContent = hour;
  if (filterStatus !== undefined) {
    list.filter = filterStatus;
    clearTimeout(searchTimer);
    if (state.page === "orders") {
      renderFilters();
      loadOrders();
    } else {
      $("order-search").value = "";
      go("orders");
    }
  }
});

const deepLink = new URLSearchParams(location.search).get("track");
if (deepLink) state.page = "track";
renderPage();
if (deepLink) {
  $("track-code").value = deepLink;
  $("track-form").requestSubmit();
}
