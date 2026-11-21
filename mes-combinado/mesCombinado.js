// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: purple; icon-glyph: magic;

/*************************************************
 * MES — COMBINADO · calendario del mes, número coloreado por tipo
 * naranja = fuerza · verde = pádel/tenis (ambos = número + puntito extra)
 * Scriptable · Widget Small · Light/Dark
 *************************************************/

const BASE_URL = "https://health.carlos-cb4.workers.dev";
const CACHE_FILE = "mes-combinado-cache.json";

// 2026-08-06: Cal pidió subir un poco lo oscuro del naranja y de los grises
// (números sin marcar + encabezado de días de la semana)
const ACCENT_STRENGTH = Color.dynamic(new Color("#EA580C"), new Color("#F9791F"));
const ACCENT_RACQUET  = Color.dynamic(new Color("#22C55E"), new Color("#34D399"));
const DOT_COLOR = Color.dynamic(new Color("#15803D"), new Color("#22C55E")); // puntito "ambos" — más oscuro que ACCENT_RACQUET para que no se pierda de chico
const NUM_COLOR = Color.dynamic(new Color("#3C3C43", 0.58), new Color("#EBEBF5", 0.58));
const WEEKDAY_COLOR = Color.dynamic(new Color("#3C3C43", 0.72), new Color("#EBEBF5", 0.72));
const NOTE_HEIGHT = 11;
// círculo del día de hoy: Color.dynamic queda "horneado" dentro de un
// DrawContext (no se adapta solo como el resto de los colores del widget),
// así que se resuelve una sola vez acá con el modo real del sistema —
// rojo en claro, blanco en oscuro (pedido de Cal: que se distinga)
const RING_COLOR = Device.isUsingDarkAppearance()
  ? new Color("#FFFFFF", 0.92)
  : new Color("#E6392B", 0.92);

const WEEKDAY_LABELS = ["L", "M", "X", "J", "V", "S", "D"];
// ancho de columna: con dígitos monoespaciados (ver NUM_SIZE), un número
// de dos dígitos quedaba casi tocando el borde de su celda con COL_WIDTH
// 20, mientras que uno de un dígito quedaba holgado — así la separación
// ENTRE dígitos vecinos se veía distinta según el caso aunque los centros
// de columna sí fueran equidistantes. Con 21pt @ NUM_SIZE 13 había margen
// parejo a los dos lados en ambos casos.
// 2026-08-06: Cal pidió más marco alrededor de la grilla (se veía pegada
// al borde del widget, a diferencia de Padel que tiene 13pt de padding).
// La grilla ya usaba casi todo el ancho/alto del canvas, así que para
// ganar espacio de padding sin romper el ajuste de arriba, se achicó
// PROPORCIONALMENTE fuente + columna (13→12 / 21→19, misma razón
// ancho/tamaño ≈1.6 que ya se había validado como "sin dígitos pegados")
// en vez de solo apretar el padding contra el mismo ancho de grilla.
const COL_WIDTH = 19;

// tamaño real confirmado del widget Small en el iPhone de Cal (15/16 no-Pro,
// pantalla de 390pt de ancho) — 158×158pt, tabla oficial de Apple. No hay
// forma de leer esto desde Scriptable en runtime, por eso queda hardcodeado
// (proyecto de un solo dispositivo, no una app distribuida)
const CANVAS = 158;

// grilla real (v3, 2026-07-29): TODAS las celdas (encabezado y números)
// usan el mismo tamaño explícito CELL_SIZE — antes la altura de cada celda
// de número era "0" (auto), así que variaba según si esa celda tenía
// puntito o no, y la separación entre filas no quedaba pareja. Con tamaño
// fijo, el cálculo de altura total deja de ser una estimación de fuente
// (que dependía de metrics que Scriptable no expone) y pasa a ser exacto.
const CELL_HEIGHT = 17;
const ROW_GAP = 3;
// piso del padding vertical Y padding horizontal fijo (ver setPadding más
// abajo) — subido de 4 a 9 el 2026-08-06 para dar marco visible; en el
// peor caso (mes de 6 filas, ej. agosto 2026) el vertical queda en ~10.5pt
// calculado por fórmula, y el horizontal en 9pt fijo + el resto de holgura
// de la grilla (135pt de 158) lo reparte el spacer flexible de cada fila
const MIN_PAD = 9;
const CELL_SIZE = new Size(COL_WIDTH, CELL_HEIGHT);
// un solo tamaño para TODOS los números (marcados y no marcados) — ver el
// comentario largo donde se usa: en monoespaciada el ancho de avance
// depende del tamaño y no del peso, así que un único tamaño es lo que
// garantiza que todas las columnas midan exactamente lo mismo
const NUM_SIZE = 12;
// empujoncito a la derecha: espacio fijo al inicio de CADA fila (antes de la
// columna del lunes), para compensar a ojo si la grilla se ve corrida hacia
// la izquierda. Subir/bajar este número es la perilla para ajustar el
// centrado fino; 0 lo desactiva.
const LEFT_NUDGE = 2;

// TODAS las celdas renderizan un texto de exactamente 2 caracteres de ancho:
// los días 1-9 y las letras del encabezado se rellenan con FIGURE SPACE
// (U+2007), un espacio que en fuente monoespaciada mide exactamente lo mismo
// que un dígito (y que, a diferencia del espacio normal, no corre riesgo de
// ser colapsado o recortado). Con esto la grilla queda pareja SIN depender de
// centerAlignContent(): Cal reportó que los números de un dígito y el
// encabezado se veían corridos a la izquierda pese a tener esa llamada, o sea
// que en un stack vertical centerAlignContent() no centra el eje horizontal
// como se había asumido. Si todos los textos miden lo mismo, da igual cómo
// los alinee Scriptable — las columnas coinciden igual.
const FIGURE_SPACE = " ";
const pad2 = (s) => (String(s).length >= 2 ? String(s) : FIGURE_SPACE + s);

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

async function fetchHeatmap(category) {
  const req = new Request(`${BASE_URL}/workouts/heatmap?category=${category}&days=32&key=${encodeURIComponent(apiKey())}`);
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
    return JSON.parse(fm.readString(cachePath));
  } catch {
    return null;
  }
}

function writeCache(strengthDays, racquetDays) {
  fm.writeString(cachePath, JSON.stringify({ strengthDays, racquetDays }));
}

async function loadMonthData() {
  const [strength, racquet] = await Promise.allSettled([
    fetchHeatmap("strength"),
    fetchHeatmap("racquet"),
  ]);
  const cached = readCache();
  const strengthDays = strength.status === "fulfilled" ? strength.value
    : isValidHistory(cached?.strengthDays) ? cached.strengthDays : undefined;
  const racquetDays = racquet.status === "fulfilled" ? racquet.value
    : isValidHistory(cached?.racquetDays) ? cached.racquetDays : undefined;
  if (!strengthDays && !racquetDays) throw new Error("Sin historial disponible");

  if (strength.status === "fulfilled" || racquet.status === "fulfilled") {
    try {
      writeCache(strengthDays, racquetDays);
    } catch {
      // Una falla de almacenamiento no descarta datos válidos recién leídos.
    }
  }
  const notes = [];
  if (strength.status === "rejected") notes.push(strengthDays ? "Fuerza: caché" : "Fuerza: sin datos");
  if (racquet.status === "rejected") notes.push(racquetDays ? "Pádel: caché" : "Pádel: sin datos");
  return { strengthDays: strengthDays ?? [], racquetDays: racquetDays ?? [], notes };
}

// ================= DATE HELPERS =================
const now = new Date();
const year = now.getFullYear();
const month = now.getMonth(); // 0-indexed
const daysInMonth = new Date(year, month + 1, 0).getDate();
const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // 0 = lunes
const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

function isCurrentMonth(dateStr) {
  return dateStr.slice(0, 7) === monthPrefix;
}

function dateStrFor(day) {
  return `${monthPrefix}-${String(day).padStart(2, "0")}`;
}

// filas de la grilla del mes actual — no depende de los datos de Health,
// así que se calcula acá arriba y sirve para el padding de abajo
const totalCells = firstWeekday + daysInMonth;
const rows = Math.ceil(totalCells / 7);

// padding vertical calculado: matemática exacta, no estimación de fuente
// (ver comentario de CELL_HEIGHT arriba). El ancho NO se calcula acá — el
// centrado horizontal lo resuelve cada fila por su cuenta (ver más abajo).
// filas totales de la grilla = encabezado + una por semana; gaps = una
// menos que filas totales (entre cada par de filas consecutivas)
const totalCellRows = rows + 1;
const gridHeight = totalCellRows * CELL_HEIGHT + (totalCellRows - 1) * ROW_GAP;
const vPad = Math.max(MIN_PAD, (CANVAS - gridHeight) / 2);

// ================= TODAY RING (trazo a mano) =================
// círculo de un solo trazo alrededor del día de hoy: el ancho sube al
// arrancar, se sostiene mientras "viaja" y se afina hacia el final, donde la
// punta cruza por encima del inicio en vez de cerrar prolijo — como al
// marcar algo rápido a mano. Se pinta como imagen y se apoya de
// backgroundImage sobre el cellStack de hoy.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function buildTodayRingImage() {
  const ctx = new DrawContext();
  ctx.size = CELL_SIZE;
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  // centro corrido hacia arriba: el número no ocupa el alto completo de la
  // celda (abajo queda reservado el puntito de "hiciste los dos"), así que
  // el centro geométrico de la celda queda más bajo que el centro visual
  // del dígito
  const cx = CELL_SIZE.width / 2;
  const cy = CELL_SIZE.height / 2 - 2;
  // rx/ry como fracción de CELL_SIZE (39.5% / 30%) — misma proporción que
  // tenía a 21×18pt, reescalada a la celda achicada de 2026-08-06 (19×17pt)
  const rx = CELL_SIZE.width * 0.395;
  const ry = CELL_SIZE.height * 0.3;
  const wobble = 0.55;
  const n = 40;
  const rand = mulberry32(42);
  const start = -Math.PI * 0.62 + (rand() - 0.5) * 0.25; // arranca ~10-11h
  const sweep = Math.PI * 2 * 1.14; // overshoot: la punta cruza el inicio
  const freq = 2 + Math.floor(rand() * 2);
  const phase = rand() * Math.PI * 2;
  const rot = (rand() - 0.5) * 0.2;
  const ox = (rand() - 0.5) * 0.4;
  const oy = (rand() - 0.5) * 0.4;

  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ang = start + sweep * t;
    // más ruido cerca de los extremos (acelera/frena de golpe), más limpio
    // en el tramo medio (velocidad constante)
    const endsFactor = Math.max(smoothstep(0.85, 1, t), 1 - smoothstep(0, 0.15, t));
    const noise = Math.sin(ang * freq + phase) * wobble * (0.5 + endsFactor * 0.9);
    const px = Math.cos(ang) * (rx + noise);
    const py = Math.sin(ang) * (ry + noise * 0.7);
    pts.push([
      cx + ox + px * Math.cos(rot) - py * Math.sin(rot),
      cy + oy + px * Math.sin(rot) + py * Math.cos(rot),
      t,
    ]);
  }

  ctx.setStrokeColor(RING_COLOR);
  for (let i = 0; i < pts.length - 1; i++) {
    const t = (pts[i][2] + pts[i + 1][2]) / 2;
    // presión: rampa de entrada rápida, sostenida, afinado hacia la cola final
    const rampIn = smoothstep(0, 0.08, t);
    const rampOut = 1 - smoothstep(0.72, 1, t) * 0.82;
    ctx.setLineWidth(Math.max(0.5, 1.9 * rampIn * rampOut));
    const path = new Path();
    path.move(new Point(pts[i][0], pts[i][1]));
    path.addLine(new Point(pts[i + 1][0], pts[i + 1][1]));
    ctx.addPath(path);
    ctx.strokePath();
  }

  return ctx.getImage();
}

const todayRingImage = buildTodayRingImage();

// ================= WIDGET UI =================
// sin título: todo el widget es la grilla (pedido de Cal — el mes ya se
// infiere por ser "el mes actual", no hace falta repetirlo como texto)
const widget = new ListWidget();
// padding horizontal fijo (MIN_PAD, ver arriba) — el centrado horizontal
// real lo hacen los spacers de cada fila (ver addCenteredRow más abajo),
// este padding solo da el margen mínimo garantizado del marco
widget.setPadding(vPad, MIN_PAD, vPad, MIN_PAD);

try {
  const { strengthDays, racquetDays, notes } = await loadMonthData();
  if (notes.length) {
    const notePadding = Math.max(0, (CANVAS - gridHeight - NOTE_HEIGHT) / 2);
    widget.setPadding(notePadding, MIN_PAD, notePadding, MIN_PAD);
  }
  const strengthSet = new Set(strengthDays.filter(d => isCurrentMonth(d.date)).map(d => d.date));
  const racquetSet = new Set(racquetDays.filter(d => isCurrentMonth(d.date)).map(d => d.date));

  // CENTRADO HORIZONTAL — cada fila se centra a sí misma
  //
  // Los intentos anteriores centraban el BLOQUE entero (un `outerRow` con
  // spacers, conteniendo un `grid` vertical con todas las filas adentro).
  // Eso falla porque el ancho del bloque lo determina Scriptable a partir
  // de sus filas hijas, y si ese cálculo no coincide con el ancho real
  // renderizado, TODO el bloque queda corrido (Cal lo vio en pantalla:
  // ~30pt de margen izquierdo contra ~60pt del derecho).
  //
  // Acá cada fila (encabezado y cada semana) es hija DIRECTA de `widget`
  // —un solo nivel de anidamiento, el único donde `addSpacer()` flexible
  // está confirmado funcionando— y lleva sus PROPIOS spacers a los lados.
  // Así cada fila ocupa el ancho completo disponible y centra sus 7 celdas
  // por su cuenta: ninguna fila puede quedar corrida respecto a otra,
  // porque ninguna depende del ancho computado de un contenedor común.
  const addCenteredRow = () => {
    const row = widget.addStack();
    row.layoutHorizontally();
    row.addSpacer(); // empuja desde la izquierda
    const cells = row.addStack();
    cells.layoutHorizontally();
    // espacio fijo antes de la columna del lunes, igual en TODAS las filas
    // (encabezado incluido) para no romper la alineación entre columnas
    if (LEFT_NUDGE > 0) cells.addSpacer(LEFT_NUDGE);
    row.addSpacer(); // empuja desde la derecha → las 7 celdas quedan centradas
    return cells;
  };

  // encabezado de días de la semana (L M X J V S D — mismo ancho fijo que las columnas de días,
  // mismo tamaño de fuente que los números del mes para que no se vea desproporcionado)
  const headerRow = addCenteredRow();
  for (const label of WEEKDAY_LABELS) {
    const cell = headerRow.addStack();
    cell.size = CELL_SIZE; // mismo tamaño que las celdas de número — misma fila de grilla
    // vertical, no horizontal: centerAlignContent() solo centra en el eje
    // transversal — con layoutHorizontally() el ancho (que es lo que hay que
    // centrar acá) es el eje principal y queda sin efecto (bug encontrado en review)
    cell.layoutVertically();
    cell.centerAlignContent();
    // pad2: la letra ocupa el mismo ancho de 2 caracteres que los números,
    // así cae en la misma posición que ellos dentro de la columna
    const t = cell.addText(pad2(label));
    t.font = Font.semiboldMonospacedSystemFont(NUM_SIZE);
    t.textColor = WEEKDAY_COLOR;
  }

  widget.addSpacer(ROW_GAP);

  for (let r = 0; r < rows; r++) {
    const rowStack = addCenteredRow(); // mismo mecanismo de centrado que el encabezado

    for (let c = 0; c < 7; c++) {
      const cellIndex = r * 7 + c;
      const dayNum = cellIndex - firstWeekday + 1;

      // tamaño fijo (mismo CELL_SIZE que el encabezado) — antes la altura
      // era "0" (auto), variaba según si la celda tenía puntito o no, y la
      // separación entre filas no quedaba pareja (encontrado en captura real)
      const cellStack = rowStack.addStack();
      cellStack.size = CELL_SIZE;
      cellStack.layoutVertically();
      cellStack.centerAlignContent();
      cellStack.spacing = 0.5;

      if (dayNum < 1 || dayNum > daysInMonth) {
        continue; // celda vacía: igual reserva su ancho de columna (size ya seteado arriba)
      }

      if (dayNum === now.getDate()) {
        cellStack.backgroundImage = todayRingImage;
      }

      const dateStr = dateStrFor(dayNum);
      const hasStrength = strengthSet.has(dateStr);
      const hasRacquet = racquetSet.has(dateStr);
      const hasBoth = hasStrength && hasRacquet;

      // Nota: `centerAlignContent()` en un stack VERTICAL no centra el eje
      // horizontal (parece centrar el principal) — por eso acá el centrado
      // NO depende de él sino de que todos los textos midan lo mismo (pad2).
      // La alternativa que también funciona, usada en Dólar Binance.js, es
      // `centerAlignText()` sobre el WidgetText dentro de un stack más ancho
      // que el texto.
      //
      // Dos condiciones para que la separación se vea IGUAL en toda la grilla,
      // sin importar si el día es de uno o dos dígitos ni si está marcado:
      //   1. fuente monoespaciada → cada dígito ocupa el mismo ancho (con una
      //      proporcional, "1" es más angosto que "3" y las columnas bailan);
      //   2. MISMO tamaño de fuente para marcados y no marcados (NUM_SIZE) —
      //      en monoespaciada el ancho de avance depende del tamaño, no del
      //      peso, así que bold y regular al mismo tamaño ocupan exactamente
      //      lo mismo; cuando eran tamaños distintos (14 vs 13) las columnas
      //      quedaban geométricamente distintas entre sí.
      // pad2: los días 1-9 llevan un FIGURE SPACE adelante para medir lo mismo
      // que los de dos dígitos (ver comentario de pad2 arriba)
      const numLabel = cellStack.addText(pad2(dayNum));
      if (hasStrength || hasRacquet) {
        numLabel.font = Font.boldMonospacedSystemFont(NUM_SIZE);
        numLabel.textColor = hasStrength ? ACCENT_STRENGTH : ACCENT_RACQUET;
      } else {
        numLabel.font = Font.regularMonospacedSystemFont(NUM_SIZE);
        numLabel.textColor = NUM_COLOR;
      }

      // puntito solo para el caso "hiciste los dos" — reservado en todas las
      // celdas con día real para que la altura de fila no varíe entre celdas
      const dot = cellStack.addStack();
      dot.size = new Size(4, 4);
      if (hasBoth) {
        dot.cornerRadius = 2;
        dot.backgroundColor = DOT_COLOR;
      }
    }
    if (r < rows - 1) widget.addSpacer(ROW_GAP);
  }
  if (notes.length) {
    widget.addSpacer(1);
    const note = widget.addText(notes.join(" · "));
    note.font = Font.mediumSystemFont(8);
    note.textColor = WEEKDAY_COLOR;
    note.lineLimit = 1;
    note.minimumScaleFactor = 0.85;
    note.centerAlignText();
  }
} catch (e) {
  const msg = widget.addText(String(e.message || e));
  msg.font = Font.systemFont(11);
  msg.textColor = Color.red();
}

// ================= PRESENT =================
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentSmall();
}
Script.complete();
