import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const previous = [{ date: "2026-11-01", count: 1 }];
const updated = [{ date: "2026-11-03", count: 2 }];
const reply = (data, statusCode = 200) => ({ statusCode, body: { data } });
const annual = [
  ["anual-fuerza/anualFuerza.js", "strength"],
  ["anual-padel/anualPadel.js", "racquet"],
];

function widget(relativePath, initialCache, fixtures) {
  const combined = relativePath.startsWith("mes-combinado/");
  const code = readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
  const category = code.match(/const CATEGORY = "(\w+)"/)?.[1];
  const script = code.slice(code.indexOf("function apiKey()"),
    code.indexOf(combined ? "// ================= DATE HELPERS" : "// ================= AGGREGATE"));
  let cache = initialCache == null ? null : JSON.stringify(initialCache);
  let writes = 0;
  const fm = {
    documentsDirectory: () => "/fixture",
    joinPath: (folder, file) => `${folder}/${file}`,
    fileExists: () => cache !== null,
    readString: () => cache,
    writeString: (_, value) => { writes++; cache = value; },
  };
  const context = {
    BASE_URL: "https://fixture.test",
    CACHE_FILE: "fitness-cache.json",
    CATEGORY: category,
    Keychain: { contains: () => true, get: () => "synthetic" },
    FileManager: { local: () => fm },
    Request: class {
      constructor(url) { this.category = new URL(url).searchParams.get("category"); }
      async loadJSON() {
        const fixture = fixtures[this.category];
        if (fixture instanceof Error) throw fixture;
        this.response = { statusCode: fixture.statusCode };
        return fixture.body;
      }
    },
  };
  runInNewContext(script, context);
  return {
    load: async () => JSON.parse(JSON.stringify(await (combined ? context.loadMonthData() : context.loadDays()))),
    cache: () => JSON.parse(cache),
    writes: () => writes,
  };
}

for (const [file, category] of annual) {
  test(`${category}: protege la caché ante errores y acepta un vacío válido`, async () => {
    const fixtures = { [category]: reply([], 503) };
    const app = widget(file, previous, fixtures);
    for (const fixture of [reply([], 503), reply(undefined), reply({}), reply([null]), new Error("timeout")]) {
      fixtures[category] = fixture;
      assert.deepEqual(await app.load(), { days: previous, isCache: true });
      assert.equal(app.writes(), 0);
    }
    fixtures[category] = reply([]);
    assert.deepEqual(await app.load(), { days: [], isCache: false });
    assert.deepEqual(app.cache(), []);
  });
}

test("Mes Combinado: mezcla datos nuevos con la última lectura válida de la otra disciplina", async () => {
  const fixtures = { strength: reply(updated), racquet: reply([], 503) };
  const app = widget("mes-combinado/mesCombinado.js", { strengthDays: previous, racquetDays: previous }, fixtures);
  let month = await app.load();
  assert.deepEqual(month.strengthDays, updated);
  assert.deepEqual(month.racquetDays, previous);
  assert.deepEqual(month.notes, ["Pádel: caché"]);
  assert.deepEqual(app.cache(), { strengthDays: updated, racquetDays: previous });

  fixtures.strength = new Error("timeout");
  fixtures.racquet = reply([]);
  month = await app.load();
  assert.deepEqual(month.notes, ["Fuerza: caché"]);
  assert.deepEqual(app.cache(), { strengthDays: updated, racquetDays: [] });

  fixtures.racquet = reply(undefined);
  month = await app.load();
  assert.deepEqual(month.notes, ["Fuerza: caché", "Pádel: caché"]);
  assert.equal(app.writes(), 2);
});

test("Mes Combinado: una disciplina sin caché se distingue de un historial vacío", async () => {
  const fixtures = { strength: reply(updated), racquet: new Error("timeout") };
  const app = widget("mes-combinado/mesCombinado.js", null, fixtures);
  const month = await app.load();
  assert.deepEqual(month.strengthDays, updated);
  assert.deepEqual(month.racquetDays, []);
  assert.deepEqual(month.notes, ["Pádel: sin datos"]);
  assert.deepEqual(app.cache(), { strengthDays: updated });

  fixtures.strength = new Error("timeout");
  const cold = widget("mes-combinado/mesCombinado.js", { strengthDays: [null] }, fixtures);
  await assert.rejects(cold.load(), /Sin historial disponible/);
  assert.equal(cold.writes(), 0);
});
