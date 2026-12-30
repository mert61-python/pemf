/** Hazır örnek kartlarının iki dildeki metni, sahnenin o ayarla gösterdiği değeri yazar (kabin ölçümüyle ayarlı, Y816). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyGrid, combine, statistics, torusFields, unitFields } from "../src/field-source";
import en from "../src/i18n/en.json";
import tr from "../src/i18n/tr.json";
import dictionary from "../src/i18n/upstream.json";
import type { Scenario } from "../src/scene";
import { EXAMPLES } from "../upstream/web/examples.mjs";

const load = (name: string) => JSON.parse(readFileSync(`upstream/model/${name}`, "utf8"));
const texts = dictionary.texts as Record<string, { en: string; tr?: string }>;

test("örnek kartlarındaki mT değerleri sahnenin hesabıyla aynı, iki dilde", () => {
  const cabinet = load("cabinet.json"), { points, regions } = bodyGrid(load("cat-sphinx.json"));
  const fields = { coils: unitFields(cabinet, "coils", points), frame: unitFields(cabinet, "frame", points) };
  const torus = [...torusFields(cabinet, points), ...fields.coils.slice(2)];
  const drawn = (item: Scenario, region = "") => statistics(combine(item.lower === "spft" ? torus : fields[item.placement], item.coils), regions, region);
  let checked = 0;
  for (const { id, text, project } of EXAMPLES) {
    if (!project) continue;
    const now = drawn(project, project.region), before = project.compare && drawn(project.compare, project.region);
    const values = (id === "vet-even" ? [before!.max, now.max] : before ? [before.mean, now.mean] : [now.mean]).map((value) => value.toFixed(2));
    const quoted = (shown: string) => [...shown.matchAll(/(\d)[.,](\d\d) mT/g)].map(([, whole, part]) => `${whole}.${part}`);
    assert.deepEqual([quoted(texts[text].tr ?? text), quoted(texts[text].en)], [values, values], id);
    if (id === "vet-even") assert.ok(Math.abs(now.mean / before!.mean - 1) < 0.02, "ortalama neredeyse aynı kalır");
    checked += 1;
  }
  assert.equal(checked, 6);
});

test("ölçümle ayar iki dilde yazılı; «ideal bobinlerle hesaplanır, AI Pro farklı» notu kalktı", () => {
  assert.match(tr.source.adjusted, /kabinde yapılan ölçümlerle ayarlanmıştır/);
  assert.match(en.source.adjusted, /adjusted with measurements made in the cabinet/);
  assert.match(tr.source.adjustedTorus, /SP-FT-180.*ideal bobin olarak/);
  assert.match(en.source.adjustedTorus, /SP-FT-180.*as ideal coils/);
  for (const page of [tr, en]) assert.doesNotMatch(JSON.stringify(page), /AI Pro (?:ölçümle|shows)/);
  // Kabinde ölçülmeyen bobinlerin sayfaları: kullanıcının girdiği tek bobin ve CW-FT-50.
  for (const start of ["Elmer, havadaki statik", "Elmer FEM · Harmonik"]) {
    const [, page] = Object.entries(texts).find(([source]) => source.startsWith(start))!;
    assert.match(page.tr!, /ideal (?:bir )?bobin.*ayarlanmaz/, start);
    assert.match(page.en, /ideal coil.*not adjusted/, start);
  }
});
