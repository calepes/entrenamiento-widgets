// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: magic;

/*************************************************
 * AÑO — FUERZA · heatmap semanal del AÑO CALENDARIO en curso
 * (enero → diciembre, grid 8×7). Fondo alternado por mes + inicial en
 * la 1ª semana de cada mes. Las semanas que todavía no ocurrieron se
 * dibujan más tenues.
 * Scriptable · Widget Small · Light/Dark
 *************************************************/

const BASE_URL = "https://health.carlos-cb4.workers.dev";
const CATEGORY = "strength";
const TITLE = "Fuerza";
const CACHE_FILE = "anual-fuerza-cache.json";

const BG_COLOR = Color.dynamic(new Color("#FFFFFF"), new Color("#1C1C1E"));
const TITLE_COLOR = Color.dynamic(new Color("#0F1115"), new Color("#F5F5F7"));
const MONTH_MARK_COLOR = Color.dynamic(new Color("#000000", 0.55), new Color("#FFFFFF", 0.55));
const CACHE_DOT_COLOR = Color.dynamic(new Color("#8E8E93"), new Color("#8E8E93"));
const EMPTY_A = Color.dynamic(new Color("#3C3C43", 0.09), new Color("#FFFFFF", 0.08));
const EMPTY_B = Color.dynamic(new Color("#3C3C43", 0.05), new Color("#FFFFFF", 0.045));
// semanas que todavía no ocurrieron: mucho más tenues, para que se lea
// "esto está por venir" y no "acá no entrenaste"
const FUTURE_A = Color.dynamic(new Color("#3C3C43", 0.03), new Color("#FFFFFF", 0.028));
const FUTURE_B = Color.dynamic(new Color("#3C3C43", 0.018), new Color("#FFFFFF", 0.016));
const LEVEL_1 = Color.dynamic(new Color("#F97316", 0.35), new Color("#FB8A3C", 0.35));
const LEVEL_2 = Color.dynamic(new Color("#F97316", 0.65), new Color("#FB8A3C", 0.65));
const LEVEL_3 = Color.dynamic(new Color("#F97316", 1.0), new Color("#FB8A3C", 1.0));

const MONTH_INITIALS = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

// ================= CALENDARIO DEL AÑO =================
// El widget cubre el AÑO CALENDARIO en curso (1 ene → 31 dic), no una
// ventana móvil de 52 semanas. Antes era móvil pero con las iniciales de
// mes fijas [E,F,M,...], así que las etiquetas no se correspondían con las
// fechas reales: los entrenamientos recientes caían en celdas rotuladas
// "S O N D" y parecía haber actividad hasta fin de año (bug que encontró
// Cal el 2026-07-29).
const DAY_MS = 86400000;
const YEAR = new Date().getFullYear();
const JAN_1 = new Date(YEAR, 0, 1);
// desplazamiento del 1 de enero dentro de su semana (0 = lunes), para que
// cada columna de la grilla sea una semana lunes→domingo real
const START_OFFSET = (JAN_1.getDay() + 6) % 7;
const DAYS_IN_YEAR = Math.round((new Date(YEAR, 11, 31) - JAN_1) / DAY_MS) + 1;
const TOTAL_WEEKS = Math.ceil((DAYS_IN_YEAR + START_OFFSET) / 7); // 52 o 53

// índice de semana (0-based) de un día del año dado por su offset en días
const weekOfDayIndex = (dayIdx) => Math.floor((dayIdx + START_OFFSET) / 7);

// mes (0-11) representativo de una semana: el de su primer día dentro del año
function monthOfWeek(w) {
  const dayIdx = Math.max(0, w * 7 - START_OFFSET);
  return new Date(YEAR, 0, 1 + Math.min(dayIdx, DAYS_IN_YEAR - 1)).getMonth();
}

// última semana con datos posibles: la que contiene hoy (las siguientes
// todavía no ocurrieron)
const TODAY = new Date();
TODAY.setHours(0, 0, 0, 0);
const CURRENT_WEEK = TODAY.getFullYear() === YEAR
  ? weekOfDayIndex(Math.round((TODAY - JAN_1) / DAY_MS))
  : TOTAL_WEEKS - 1;

// ================= AUTH =================
function apiKey() {
  if (!Keychain.contains("HEALTH_API_KEY")) {
    throw new Error("Falta HEALTH_API_KEY en Keychain — correr setup una vez");
  }
  return Keychain.get("HEALTH_API_KEY");
}

// ================= FETCH =================
function isValidHistory(days) {
  return Array.isArray(days) && days.every(day =>
    typeof day?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day.date)
    && Number.isInteger(day.count) && day.count >= 0
  );
}

async function fetchHeatmap() {
  // 400 y no 365: hay que cubrir desde el 1 de enero incluso estando a fin
  // de diciembre de un año bisiesto (366 días atrás), con margen
  const req = new Request(`${BASE_URL}/workouts/heatmap?category=${CATEGORY}&days=400&key=${encodeURIComponent(apiKey())}`);
  req.timeoutInterval = 10;
  const json = await req.loadJSON().catch(() => {
    throw new Error("No se pudo consultar el historial");
  });
  const status = req.response?.statusCode;
  if (!(status >= 200 && status < 300) || !isValidHistory(json?.data)) {
    throw new Error("Respuesta de historial inválida");
  }
  return json.data;
}

// ================= CACHE =================
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_FILE);

function readCache() {
  if (!fm.fileExists(cachePath)) return null;
  try {
    const days = JSON.parse(fm.readString(cachePath));
    return isValidHistory(days) ? days : null;
  } catch {
    return null;
  }
}

function writeCache(days) {
  fm.writeString(cachePath, JSON.stringify(days));
}

async function loadDays() {
  try {
    const days = await fetchHeatmap();
    writeCache(days);
    return { days, isCache: false };
  } catch (e) {
    const cached = readCache();
    if (cached) return { days: cached, isCache: true };
    throw e;
  }
}

// ================= AGGREGATE =================
// agrupa los días sueltos devueltos por el worker en las semanas del año
// calendario en curso; semana 0 = la que contiene el 1 de enero
function aggregateByWeek(days) {
  const weekCounts = new Array(TOTAL_WEEKS).fill(0);

  for (const d of days) {
    const date = new Date(d.date + "T00:00:00");
    if (date.getFullYear() !== YEAR) continue; // datos de otros años: fuera
    const dayIdx = Math.round((date - JAN_1) / DAY_MS);
    const weekIndex = weekOfDayIndex(dayIdx);
    if (weekIndex >= 0 && weekIndex < TOTAL_WEEKS) weekCounts[weekIndex] += d.count;
  }
  return weekCounts;
}

function levelColorFor(count) {
  if (count <= 0) return null; // se resuelve con el tinte de mes
  if (count === 1) return LEVEL_1;
  if (count === 2) return LEVEL_2;
  return LEVEL_3;
}

// ================= GRID (stacks nativos) =================
// Reescrito de DrawContext (imagen única) a ListWidget/WidgetStack nativos
// el 2026-07-30: una imagen de DrawContext queda "horneada" al modo que
// estaba activo cuando Scriptable corrió el script — no se re-adapta sola
// cuando cambia el modo del sistema, solo en el próximo refresh que decide
// iOS. Con elementos nativos (backgroundColor, no backgroundImage) el color
// lo resuelve el propio renderer del widget en cada momento, igual que ya
// pasaba con el texto de Mes Combinado.
const GRID_PAD = 13;
const GRID_COLS = 8;
const GRID_ROWS = 7;
const GRID_GAP = 2;
const GRID_TOP_OFFSET = 20; // espacio reservado arriba para el título
const CANVAS = 155;

const gridWidth = CANVAS - GRID_PAD * 2;
const gridHeight = CANVAS - GRID_PAD - GRID_TOP_OFFSET - GRID_PAD;
const CELL_W = (gridWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
const CELL_H = (gridHeight - GRID_GAP * (GRID_ROWS - 1)) / GRID_ROWS;
const CELL_SIZE = new Size(CELL_W, CELL_H);

// contorno de la semana actual: borde nativo del stack (borderWidth/
// borderColor), no un halo armado a mano con stacks anidados — la primera
// versión (3 capas con padding) dejaba un centro de relleno visible de
// apenas ~9×9pt dentro de una celda de ~14×14pt y se leía como un bloque
// sólido, no como un marco (reportado por Cal en captura real)
const RING_COLOR = Color.dynamic(new Color("#0F1115", 0.9), new Color("#F5F5F7", 0.92));
const RING_WIDTH = 1.6;

function buildCell(rowStack, w, weekCounts) {
  if (w >= TOTAL_WEEKS) {
    // fin de año (52 vs 53 semanas): celda vacía que igual reserva su lugar
    const empty = rowStack.addStack();
    empty.size = CELL_SIZE;
    return;
  }

  const mIdx = monthOfWeek(w);
  const isFirstOfMonth = w === 0 || monthOfWeek(w - 1) !== mIdx;
  const isFuture = w > CURRENT_WEEK;
  const isCurrentWeek = w === CURRENT_WEEK;
  const activityColor = levelColorFor(weekCounts[w]);
  const emptyColor = isFuture
    ? (mIdx % 2 === 0 ? FUTURE_A : FUTURE_B)
    : (mIdx % 2 === 0 ? EMPTY_A : EMPTY_B);
  const fill = activityColor ?? emptyColor;

  const cell = rowStack.addStack();
  cell.size = CELL_SIZE;
  cell.backgroundColor = fill;
  cell.layoutVertically();
  cell.centerAlignContent();
  if (isCurrentWeek) {
    cell.cornerRadius = 3;
    cell.borderWidth = RING_WIDTH;
    cell.borderColor = RING_COLOR;
  }
  const textTarget = cell;
  const textCellHeight = CELL_H;

  if (isFirstOfMonth) {
    // inicial del mes a escala de la celda + centrada con centerAlignText()
    // (funciona porque el stack contenedor es más ancho que la letra — ver
    // skill de Scriptable, sección de alineación de texto)
    const fontSize = textCellHeight * 0.66;
    const t = textTarget.addText(MONTH_INITIALS[mIdx]);
    t.font = Font.boldSystemFont(fontSize);
    t.textColor = MONTH_MARK_COLOR;
    t.centerAlignText();
  }
}

function buildGrid(widget, weekCounts) {
  for (let r = 0; r < GRID_ROWS; r++) {
    const rowStack = widget.addStack();
    rowStack.layoutHorizontally();
    rowStack.spacing = GRID_GAP;
    for (let c = 0; c < GRID_COLS; c++) {
      buildCell(rowStack, r * GRID_COLS + c, weekCounts);
    }
    if (r < GRID_ROWS - 1) widget.addSpacer(GRID_GAP);
  }
}

// ================= MAIN =================
const widget = new ListWidget();
widget.backgroundColor = BG_COLOR;
widget.setPadding(GRID_PAD, GRID_PAD, GRID_PAD, GRID_PAD);

try {
  const { days, isCache } = await loadDays();
  const weekCounts = aggregateByWeek(days);

  const headerRow = widget.addStack();
  headerRow.layoutHorizontally();
  const titleText = headerRow.addText(TITLE);
  titleText.font = Font.boldSystemFont(12);
  titleText.textColor = TITLE_COLOR;
  if (isCache) {
    headerRow.addSpacer();
    const dot = headerRow.addStack();
    dot.size = new Size(5, 5);
    dot.cornerRadius = 2.5;
    dot.backgroundColor = CACHE_DOT_COLOR;
  }

  widget.addSpacer(GRID_TOP_OFFSET - 14); // 14 ≈ alto de línea del título a 12pt
  buildGrid(widget, weekCounts);
} catch (e) {
  const title = widget.addText("⚠️ Error de datos");
  title.font = Font.semiboldSystemFont(13);
  title.textColor = Color.red();
  widget.addSpacer(6);
  const msg = widget.addText(String(e.message || e));
  msg.font = Font.systemFont(11);
  msg.textColor = Color.gray();
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentSmall();
}
Script.complete();
