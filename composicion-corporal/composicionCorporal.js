// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: chart-line;

const HEALTH_URL = "https://health.carlos-cb4.workers.dev/measurements";
const CACHE_FILE = "composicion-corporal.json";
const DAYS = 60;
const DAY_MS = 86_400_000;
const TZ = "America/La_Paz";
const METRICS = "lean_body_mass,body_fat_percentage";
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const LIGHT = { frame: "#F5F9F8", title: "#15292E", muted: "#51656A", grid: "#D5E2E2", tick: "#9EAFB1", lean: "#08786F", fat: "#9D4B0D" };
const DARK = { frame: "#111B20", title: "#F4F8F7", muted: "#ACBDC3", grid: "#35484D", tick: "#566A72", lean: "#76DED0", fat: "#FFC080" };

function dayOffset(date, days) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function windowDates(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const last = `${date.year}-${date.month}-${date.day}`;
  return { first: dayOffset(last, 1 - DAYS), last };
}

function inside(date, range) {
  return ISO_DAY.test(date) && date >= range.first && date <= range.last;
}

function measurementsToSeries(rows, range) {
  const byDay = { lean: new Map(), fat: new Map() };
  for (const sample of rows) {
    if (!sample || !inside(sample.date, range) || !Number.isFinite(sample.value)) continue;
    let series;
    if (sample.metric === "lean_body_mass" && sample.unit === "kg" && sample.value > 0) series = byDay.lean;
    if (sample.metric === "body_fat_percentage" && sample.unit === "%" && sample.value >= 0 && sample.value <= 100) series = byDay.fat;
    if (!series || typeof sample.timestamp !== "string") continue;

    // Health Auto Export can use spaces and an offset without a colon.
    const normalized = sample.timestamp.replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T")
      .replace(/\s*([+-]\d\d):?(\d\d)$/, "$1:$2");
    const time = Date.parse(normalized);
    if (!Number.isFinite(time) || time <= (series.get(sample.date)?.time ?? -Infinity)) continue;
    series.set(sample.date, { time, value: sample.value });
  }
  const values = series => [...series.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { value }]) => ({ date, value }));
  return { lean: values(byDay.lean), fat: values(byDay.fat) };
}

async function fetchRows(range) {
  if (!Keychain.contains("HEALTH_API_KEY")) throw new Error("Activa la clave de Health en Scriptable");
  const key = Keychain.get("HEALTH_API_KEY");
  const url = `${HEALTH_URL}?metrics=${encodeURIComponent(METRICS)}&start=${range.first}&end=${range.last}&limit=500`;
  const rows = [];
  let cursor = 0;
  while (true) {
    const req = new Request(cursor ? `${url}&cursor=${cursor}` : url);
    req.headers = { "X-Health-Key": key };
    req.timeoutInterval = 12;
    const body = await req.loadJSON();
    if (req.response?.statusCode !== 200 || !Array.isArray(body?.data) ||
        !body.data.every(row => row && typeof row.date === "string")) {
      throw new Error("No se pudo leer Apple Salud");
    }
    rows.push(...body.data);
    if (body.next_cursor === null) return rows;
    if (!Number.isInteger(body.next_cursor) || body.next_cursor <= cursor) throw new Error("No se pudo leer Apple Salud");
    cursor = body.next_cursor;
  }
}

async function loadData(fm, path, range) {
  let data;
  try {
    data = measurementsToSeries(await fetchRows(range), range);
  } catch (error) {
    if (fm.fileExists(path)) {
      try {
        const saved = JSON.parse(fm.readString(path));
        const prune = points => points.filter(p => p && inside(p.date, range) && Number.isFinite(p.value));
        const fallback = { lean: prune(saved.lean), fat: prune(saved.fat) };
        if (fallback.lean.length || fallback.fat.length) return { data: fallback, isCache: true };
      } catch { /* A damaged cache cannot supply measurements. */ }
    }
    throw error;
  }
  try { fm.writeString(path, JSON.stringify(data)); } catch { /* Fresh measurements are still usable. */ }
  return { data, isCache: false };
}

function plotScale(points) {
  const values = points.map(p => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const target = Math.max(0.5, (max - min) * 0.72);
  const base = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find(n => n * base >= target) * base;
  const center = Math.round((min + max) / step) * step / 2;
  return { low: center - step, high: center + step };
}

function drawChart(palette, data, range, isCache) {
  const width = 338, height = 158, scale = 3;
  const ctx = new DrawContext();
  ctx.size = new Size(width * scale, height * scale);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const point = (x, y) => new Point(x * scale, y * scale);
  const rect = (x, y, w, h) => new Rect(x * scale, y * scale, w * scale, h * scale);

  function label(value, x, y, w, size, tint, align = "left", bold = false) {
    ctx.setTextColor(new Color(tint));
    ctx.setFont(bold ? Font.boldSystemFont(size * scale) : Font.systemFont(size * scale));
    if (align === "right") ctx.setTextAlignedRight();
    else if (align === "center") ctx.setTextAlignedCenter();
    else ctx.setTextAlignedLeft();
    ctx.drawTextInRect(value, rect(x, y, w, size * 1.4));
  }

  function line(x1, y1, x2, y2, tint, thickness) {
    const path = new Path();
    path.move(point(x1, y1));
    path.addLine(point(x2, y2));
    ctx.addPath(path);
    ctx.setStrokeColor(new Color(tint));
    ctx.setLineWidth(thickness * scale);
    ctx.strokePath();
  }

  function dot(x, y, radius, tint, hollow = false) {
    ctx.setFillColor(new Color(tint));
    ctx.fillEllipse(rect(x - radius, y - radius, radius * 2, radius * 2));
    if (hollow) {
      const inner = radius - 0.7;
      ctx.setFillColor(new Color(palette.frame));
      ctx.fillEllipse(rect(x - inner, y - inner, inner * 2, inner * 2));
    }
  }

  function segment(a, b, tint, dashed) {
    if (!dashed) return line(a.x, a.y, b.x, b.y, tint, 1.5);
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    for (let distance = 0; distance < length; distance += 6.6) {
      const from = distance / length, to = Math.min(length, distance + 4) / length;
      line(a.x + dx * from, a.y + dy * from, a.x + dx * to, a.y + dy * to, tint, 1.5);
    }
  }

  const valueLabel = (points, unit) => points.length ? `${points[points.length - 1].value.toFixed(1).replace(".", ",")} ${unit}` : "—";
  label("Composición corporal", 16, 10, 217, 14, palette.title, "left", true);
  label(isCache ? "60 días · Caché" : "60 días", 231, 13, 91, 10, palette.muted, "right");
  dot(18.5, 40, 2.15, palette.lean);
  label("Masa magra", 26, 34, 140, 9, palette.muted);
  label(valueLabel(data.lean, "kg"), 25, 45, 141, 14, palette.lean, "left", true);
  line(218, 40, 221, 40, palette.fat, 1.2);
  line(224, 40, 227, 40, palette.fat, 1.2);
  label("Grasa corporal", 230, 34, 92, 9, palette.muted, "right");
  label(valueLabel(data.fat, "%"), 195, 45, 127, 14, palette.fat, "right", true);

  const left = 42, right = 296, top = 72, bottom = 124;
  const x = date => left + (right - left) * (Date.parse(date) - Date.parse(range.first)) / ((DAYS - 1) * DAY_MS);
  const leanScale = data.lean.length ? plotScale(data.lean) : null;
  const fatScale = data.fat.length ? plotScale(data.fat) : null;
  const tickLabel = (n, unit) => `${n.toFixed(1).replace(/\.0$/, "").replace(".", ",")} ${unit}`;
  for (let i = 0; i <= 2; i++) {
    const fraction = i / 2;
    const y = top + fraction * (bottom - top);
    line(left, y, right, y, palette.grid, 0.6);
    if (leanScale) label(tickLabel(leanScale.high - fraction * (leanScale.high - leanScale.low), "kg"),
      0, y - 5, left - 6, 8.2, palette.lean, "right");
    if (fatScale) label(tickLabel(fatScale.high - fraction * (fatScale.high - fatScale.low), "%"),
      right + 6, y - 5, 36, 8.2, palette.fat);
  }

  for (const date of [range.first, dayOffset(range.first, 30), range.last]) {
    const at = x(date);
    line(at, bottom, at, bottom + 3, palette.tick, 0.65);
    const [, month, day] = date.split("-").map(Number);
    label(`${day} ${MONTHS[month - 1]}`, at - 24, 138, 48, 8.8, palette.muted, "center");
  }

  function series(points, axis, tint, dashed) {
    if (!axis) return;
    const coordinates = points.map(p => ({ x: x(p.date), y: bottom - (p.value - axis.low) * (bottom - top) / (axis.high - axis.low) }));
    coordinates.forEach((p, i) => { if (i) segment(coordinates[i - 1], p, tint, dashed); });
    coordinates.forEach((p, i) => {
      const last = i === coordinates.length - 1;
      dot(p.x, p.y, last ? 2.1 : 1.45, tint, !last);
    });
  }
  series(data.lean, leanScale, palette.lean, false);
  series(data.fat, fatScale, palette.fat, true);
  if (!leanScale && !fatScale) label("Sin mediciones en los últimos 60 días", 49, 96, 240, 9, palette.muted, "center");
  return ctx.getImage();
}

// Ejecución en Scriptable
const widget = new ListWidget();
const palette = Device.isUsingDarkAppearance() ? DARK : LIGHT;
widget.backgroundColor = new Color(palette.frame);
widget.refreshAfterDate = new Date(Date.now() + 60 * 60 * 1000);
try {
  if (config.widgetFamily && config.widgetFamily !== "medium") throw new Error("Usa el tamaño mediano");
  const fm = FileManager.local();
  const range = windowDates(new Date());
  const path = fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
  const { data, isCache } = await loadData(fm, path, range);
  widget.setPadding(0, 0, 0, 0);
  const chart = widget.addImage(drawChart(palette, data, range, isCache));
  chart.imageSize = new Size(338, 158);
  chart.centerAlignImage();
} catch (error) {
  widget.setPadding(16, 16, 16, 16);
  const title = widget.addText("Composición corporal");
  title.font = Font.boldSystemFont(14);
  title.textColor = new Color(palette.title);
  widget.addSpacer(7);
  const message = widget.addText(error.message || "No se pudo leer Apple Salud");
  message.font = Font.systemFont(12);
  message.textColor = new Color(palette.muted);
  message.lineLimit = 2;
  message.minimumScaleFactor = 0.8;
}
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
