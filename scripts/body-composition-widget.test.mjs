import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../composicion-corporal/composicionCorporal.js", import.meta.url), "utf8");
const stamp = "2026-12-17T20:00:00Z";
const day = "2026-12-17";
const start = "2026-10-19";
const lean = "lean_body_mass";
const fat = "body_fat_percentage";

function measurement(metric, date, value, unit, hour = "07:00:00") {
  return { metric, date, value, unit, timestamp: `${date} ${hour} -0400` };
}

function tools(context = {}) {
  const code = source.slice(0, source.indexOf("// Ejecución en Scriptable"));
  const h = runInNewContext(code + "\n({ windowDates, measurementsToSeries, plotScale, loadData })", context);
  return h;
}

const plain = value => JSON.parse(JSON.stringify(value));

test("60 días calendario, incluido hoy, con el corte de Bolivia", () => {
  const h = tools();
  assert.deepEqual(plain(h.windowDates(new Date(stamp))), { first: start, last: day });
  assert.deepEqual(plain(h.windowDates(new Date("2026-12-18T02:30:00Z"))), { first: start, last: day });
});

test("elige la última medición válida por día y respeta unidad, huecos y límites", () => {
  const h = tools();
  const rows = [
    measurement(lean, day, 61.4, "kg", "13:00:00"),
    measurement(fat, "2026-12-10", 22.7, "%"),
    measurement(lean, day, 61, "kg"),
    measurement(lean, "2026-10-18", 60, "kg"),
    measurement(lean, start, 59.2, "kg"),
    measurement(lean, day, 130, "lb", "17:00:00"),
    measurement(fat, day, 25, "fraction"),
    measurement(fat, day, 101, "%"),
    measurement(fat, "2026-12-18", 22.1, "%"),
  ];
  assert.deepEqual(plain(h.measurementsToSeries(rows, { first: start, last: day })), {
    lean: [{ date: start, value: 59.2 }, { date: day, value: 61.4 }],
    fat: [{ date: "2026-12-10", value: 22.7 }],
  });
});

test("la escala contiene todas las mediciones y admite un único valor", () => {
  const h = tools();
  for (const data of [[59.3], [59.2, 61.4], [22.5, 22.6], [0.1, 100]]) {
    const scale = h.plotScale(data.map(value => ({ value })));
    assert.ok(scale.low <= Math.min(...data));
    assert.ok(scale.high >= Math.max(...data));
    assert.ok(scale.high > scale.low);
  }
});

test("lee todas las páginas con cabecera privada y conserva el caché ante un fallo", async () => {
  let saved = null;
  let fail = false;
  const urls = [];
  const fm = {
    fileExists: () => saved !== null,
    readString: () => saved,
    writeString: (_, contents) => { saved = contents; },
  };
  const h = tools({
    Keychain: { contains: () => true, get: () => "fixture" },
    Request: class {
      constructor(url) { this.url = new URL(url); urls.push(this.url); }
      async loadJSON() {
        assert.equal(this.headers["X-Health-Key"], "fixture");
        assert.equal(this.url.searchParams.has("key"), false);
        this.response = { statusCode: fail ? 503 : 200 };
        return this.url.searchParams.has("cursor")
          ? { data: [measurement(fat, day, 22.7, "%")], next_cursor: null }
          : { data: [measurement(lean, day, 61.4, "kg")], next_cursor: 1 };
      }
    },
  });
  const range = { first: start, last: day };
  const fresh = plain(await h.loadData(fm, "/cache", range));
  assert.equal(fresh.isCache, false);
  assert.equal(fresh.data.lean[0].value, 61.4);
  assert.equal(fresh.data.fat[0].value, 22.7);
  assert.equal(urls[0].searchParams.get("start"), start);
  assert.equal(urls[0].searchParams.get("end"), day);
  assert.equal(urls[1].searchParams.get("cursor"), "1");
  fail = true;
  const cache = plain(await h.loadData(fm, "/cache", range));
  assert.deepEqual(cache, { data: fresh.data, isCache: true });
});

test("distingue un fallo sin caché de una ventana válida vacía", async () => {
  let corrupt = true;
  const fm = { fileExists: () => true, readString: () => "{", writeString: () => {} };
  const h = tools({
    Keychain: { contains: () => true, get: () => "fixture" },
    Request: class {
      async loadJSON() {
        this.response = { statusCode: 200 };
        return corrupt ? { data: [null], next_cursor: null } : { data: [], next_cursor: null };
      }
    },
  });
  const range = { first: start, last: day };
  await assert.rejects(h.loadData(fm, "/cache", range), /No se pudo leer Apple Salud/);
  corrupt = false;
  assert.deepEqual(plain(await h.loadData(fm, "/cache", range)), { data: { lean: [], fat: [] }, isCache: false });
});

async function render(family, rows, dark = false, cache = null) {
  const texts = [], images = [];
  let preview;
  class Stack {
    addStack() { return new Stack(); }
    layoutHorizontally() {}
    centerAlignContent() {}
    bottomAlignContent() {}
    setPadding() {}
    addSpacer() {}
    addText(s) { texts.push(s); return {}; }
    addImage(image) { images.push(image); return { centerAlignImage() {}, applyFittingContentMode() {} }; }
    async presentLarge() { preview = "large"; }
    async presentMedium() { preview = "medium"; }
  }
  class DrawContext {
    labels = [];
    dots = [];
    setFont() {} setTextColor() {} setStrokeColor() {} setFillColor() {}
    setTextAlignedRight() {} setTextAlignedLeft() {} setTextAlignedCenter() {}
    addPath() {} setLineWidth() {} strokePath() {}
    drawTextInRect(s) { this.labels.push(s); }
    fillEllipse({ x, w }) { this.dots.push(x + w / 2); }
    getImage() { return this; }
  }
  const env = {
    config: { widgetFamily: family, runsInWidget: !!family },
    Date: class extends Date { constructor(value = stamp) { super(value); } },
    Device: { isUsingDarkAppearance: () => dark },
    Script: { setWidget() {}, complete() {} }, ListWidget: Stack,
    DrawContext, Color: class {}, Path: class { move() {} addLine() {} },
    Point: class {}, Size: class { constructor(w, h) { this.width = w; this.height = h; } },
    Rect: class { constructor(x, y, w) { this.x = x; this.w = w; } },
    Font: { systemFont() {}, boldSystemFont() {}, semiboldSystemFont() {} },
    Keychain: { contains: () => !cache, get: () => "fixture" },
    FileManager: { local: () => ({
      joinPath() {}, documentsDirectory() {}, writeString() {},
      fileExists: () => !!cache, readString: () => JSON.stringify(cache),
    }) },
    Request: class {
      response = { statusCode: 200 };
      async loadJSON() { return { data: rows, next_cursor: null }; }
    },
  };
  await runInNewContext("(async () => {\n" + source + "\n})()", env);
  return { texts, images, preview };
}

test("grande separa las escalas, alinea los días y muestra la fecha propia de cada serie", async () => {
  const rows = [
    measurement(lean, start, 59.1, "kg"), measurement(lean, day, 60.4, "kg"),
    measurement(fat, start, 24.8, "%"), measurement(fat, "2026-12-10", 22.8, "%"),
  ];
  const { texts, images } = await render("large", rows);
  assert.deepEqual(texts, ["Masa magra", "17 dic", "60,4", "kg", "Grasa corporal", "10 dic", "22,8", "%"]);
  assert.equal(images.length, 2);
  for (const chart of images) assert.deepEqual(chart.labels.slice(-3), ["19 oct", "18 nov", "17 dic"]);
  assert.notDeepEqual(images[0].labels.slice(0, 3), images[1].labels.slice(0, 3));
  assert.equal(images[0].dots[0], images[1].dots[0]);
  assert.ok(images[0].dots.at(-1) > images[1].dots.at(-1));
  const medium = await render("medium", rows);
  assert.equal(medium.images.length, 1);
  assert.ok(medium.images[0].labels.includes("60 días"));
});

test("la app abre en grande y distingue caché, lectura única y serie vacía", async () => {
  const result = await render(null, [], true, { lean: [{ date: day, value: 61 }], fat: [] });
  assert.equal(result.preview, "large");
  assert.ok(result.texts.includes("Caché · 17 dic"));
  assert.equal(result.images[0].dots.length, 1);
  assert.ok(result.images[1].labels.includes("Sin mediciones en los últimos 60 días"));
  assert.equal(result.images[1].dots.length, 0);
});
