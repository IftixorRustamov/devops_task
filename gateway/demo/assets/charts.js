export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export const fmtNum = new Intl.NumberFormat("uz-UZ").format;
const hourFormat = new Intl.DateTimeFormat("uz-UZ", { hour: "2-digit", minute: "2-digit" });

export function duration(seconds) {
  if (seconds == null) return "—";
  const rounded = Math.max(0, Math.round(seconds));
  if (rounded < 60) return `${rounded} s`;
  const minutes = Math.floor(rounded / 60);
  if (minutes < 60) return `${minutes} daq`;
  return `${Math.floor(minutes / 60)} soat ${minutes % 60} daq`;
}

const colors = {
  new: "#7d8eb0", ware: "#c17c26", transit: "#4a71e8", done: "#238a69", bad: "#c55065",
};

function table(headers, rows) {
  if (!rows.length) return "";
  const heading = headers.map((value) => `<th scope="col">${esc(value)}</th>`).join("");
  const contents = rows.map((row) => `<tr>${row.map((value) => `<td>${esc(value)}</td>`).join("")}</tr>`).join("");
  return `<details class="chart-table"><summary>Jadval ko‘rinishi</summary><table><thead><tr>${heading}</tr></thead><tbody>${contents}</tbody></table></details>`;
}

export function hourlyChart(points) {
  const labels = points.map(({ hour }) => hourFormat.format(new Date(hour)));
  const peak = 2 * Math.ceil(Math.max(2, ...points.map(({ count }) => count)) / 2);
  const middle = peak / 2;
  const selectedLabels = labels.filter((_, index) => index % 6 === 0 || index === labels.length - 1);
  const total = points.reduce((sum, point) => sum + point.count, 0);
  const bars = points.map(({ count }, index) => {
    const label = `${labels[index]} · ${fmtNum(count)} ta buyurtma`;
    return `<button class="hour-bar" type="button" data-hour="${esc(label)}" data-zero="${count === 0}"
      aria-label="${esc(label)}" title="${esc(label)}" style="--height:${count / peak * 100}%"><span aria-hidden="true"></span></button>`;
  }).join("");
  return `<p class="meta chart-selection" id="chart-hour-value" aria-live="polite">${fmtNum(total)} ta buyurtma</p>
    <div class="chart-scale">
      <div class="y-axis num" aria-hidden="true"><span>${peak}</span><span>${middle || ""}</span><span>0</span></div>
      <div class="hour-bars" aria-label="Soat bo‘yicha buyurtmalar">${bars}</div>
    </div>
    <div class="x-axis num" aria-hidden="true">${selectedLabels.map((value) => `<span>${esc(value)}</span>`).join("")}</div>
    ${table(["Soat", "Buyurtmalar"], points.map(({ count }, index) => [labels[index], fmtNum(count)]))}`;
}

export function statusChart(statuses, counts, total) {
  const rows = statuses.map(({ status, tone }) => ({
    status, value: counts[status] || 0, color: colors[tone],
  }));
  const segments = rows.filter(({ value }) => value > 0).map(({ color, value }) =>
    `<span style="--segment-color:${color}; width:${total ? value / total * 100 : 0}%"></span>`).join("");
  return `<div class="segmented-bar" aria-hidden="true">${segments}</div>
    <ul class="metric-list">${rows.map(({ status, value, color }) =>
      `<li><button class="metric-row status-row" type="button" data-filter-status="${esc(status)}"
        aria-label="${esc(status)}, ${fmtNum(value)} ta buyurtma">
        <span class="metric-dot" aria-hidden="true" style="--segment-color:${color}"></span>
        <span>${esc(status)}</span><strong class="metric-count num">${fmtNum(value)}</strong>
      </button></li>`).join("")}</ul>`;
}

export function stageChart(seconds) {
  const rows = [
    ["Omborga qabul qilish", seconds.receive, colors.ware],
    ["Yo‘lga chiqarish", seconds.dispatch, colors.transit],
    ["Mijozga topshirish", seconds.deliver, colors.done],
  ];
  const peak = Math.max(1, ...rows.map(([, value]) => value || 0));
  return `<div class="bar-metrics">${rows.map(([label, value, color]) => `<div>
    <div class="bar-label"><span>${esc(label)}</span><strong class="num">${esc(duration(value))}</strong></div>
    <div class="mini-bar" aria-hidden="true"><span style="--width:${(value || 0) / peak * 100}%; --segment-color:${color}"></span></div>
  </div>`).join("")}</div>`;
}

export function courierChart(items) {
  const peak = Math.max(1, ...items.map(({ assigned }) => assigned));
  return `<div class="bar-metrics">${items.slice(0, 6).map((courier) => `<div>
    <div class="bar-label"><span>${esc(courier.courier)}</span><strong class="num">${fmtNum(courier.delivered)} / ${fmtNum(courier.assigned)} topshirildi</strong></div>
    <div class="mini-bar" aria-hidden="true" style="width:${courier.assigned / peak * 100}%">
      <span style="--width:${courier.delivered / courier.assigned * 100}%; --segment-color:${colors.done}"></span>
    </div>
  </div>`).join("")}</div>
  ${table(["Kuryer", "Topshirilgan", "Yakunlanmagan"],
    items.map((courier) => [courier.courier, fmtNum(courier.delivered), fmtNum(courier.active)]))}`;
}
