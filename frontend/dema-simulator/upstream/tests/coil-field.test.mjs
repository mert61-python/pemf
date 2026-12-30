import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyGrid, cabinetToCat, catToCabinet, combine, loopField, statistics, torusFields, unitFields } from "../web/coil-field.mjs";
import { EXAMPLES } from "../web/examples.mjs";

const load = name => JSON.parse(readFileSync(new URL(`../model/${name}`, import.meta.url), "utf8"));
const cabinet = load("cabinet.json");
const cat = load("cat-sphinx.json");
const near = (actual, expected, relative) =>
  assert.ok(Math.abs(actual / expected - 1) < relative, `${actual} ≠ ${expected}`);
const ones = () => cabinet.coils.map(() => ({ on: true, current: 1, phase: 0 }));

test("loop field matches the closed form on the axis and direct Biot–Savart off the axis", () => {
  for (const z of [0, 37, 200]) near(loopField(120, 200, 0, z)[0], 0.2 * Math.PI * 200 * 120 ** 2 / (120 ** 2 + z * z) ** 1.5, 1e-9);
  for (const [rho, z] of [[60, 37], [118, 20], [180, -45], [400, 90]]) {
    let axial = 0, radial = 0;
    const count = 20000;
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * (i + 0.5) / count;
      const dx = rho - 120 * Math.cos(angle), dy = -120 * Math.sin(angle);
      const factor = 0.1 * 200 * 120 * 2 * Math.PI / count / Math.hypot(dx, dy, z) ** 3;
      axial += factor * (120 - rho * Math.cos(angle));
      radial += factor * z * Math.cos(angle);
    }
    const [a, r] = loopField(120, 200, rho, z);
    near(a, axial, 1e-6);
    near(r, radial, 1e-6);
  }
});

test("field stays finite inside the winding", () => {
  assert.deepEqual(loopField(120, 200, 120, 0, 7.5), [0, 0]);
  const [inner, outer] = [124, 127.4999].map(rho => Math.hypot(...loopField(120, 200, rho, 0, 7.5)));
  near(inner / outer, 4 / 7.5, 0.01);
  near(outer, Math.hypot(...loopField(120, 200, 127.5001, 0, 7.5)), 0.001);
});

test("placements map between cat and cabinet coordinates", () => {
  for (const placement of ["coils", "frame"]) {
    assert.deepEqual(cabinetToCat(placement, catToCabinet(placement, [12, -200, 31])), [12, -200, 31]);
  }
  assert.deepEqual(catToCabinet("coils", [0, -265, 0]).map(v => v + 0), [-150, 0, 0]);
});

test("reproduces the independent seven-coil Biot–Savart study in the coil placement", () => {
  // performans/kutu_7bobin_cozum.json: 3 mm grid, thin 120 mm rings, 200 turns, 1 A.
  const { points, regions } = bodyGrid(cat);
  const fields = unitFields(cabinet, "coils", points);
  [0.26056, 0.28127, 0.02668, 0.03039, 0.0572, 0.05322, 0.08324].forEach((expected, k) => {
    const coils = ones().map((coil, i) => ({ ...coil, on: i === k }));
    near(statistics(combine(fields, coils), regions).mean, expected, 0.01);
  });
  const all = statistics(combine(fields, ones()), regions);
  near(all.mean, 0.51539, 0.01);
  near(all.max, 1.37345, 0.05);
  // Same geometry on the 3 mm grid, direct Biot–Savart sum over 90 segments per ring.
  const expected = { head: [0.40965, 0.7048], ear: [0.27774, 0.3356], neck: [0.47058, 0.6748], torso: [0.4403, 0.9323],
    foreleg: [0.98321, 1.3735], hindleg: [0.67538, 1.1079], tail: [0.71282, 1.1811] };
  for (const [region, [mean, max]] of Object.entries(expected)) {
    const found = statistics(combine(fields, ones()), regions, region);
    near(found.mean, mean, 0.02);
    near(found.max, max, 0.03);
  }
});

test("superposition scales with current, cancels at opposite phase and honours switches", () => {
  const points = [[0, -191, 0]];
  const fields = unitFields(cabinet, "coils", points);
  const base = combine(fields, ones())[0];
  near(combine(fields, ones().map(c => ({ ...c, current: 2 })))[0], 2 * base, 1e-9);
  near(combine(fields, ones().map(c => ({ ...c, phase: 70 })))[0], base, 1e-9);
  assert.equal(combine(fields, ones().map(c => ({ ...c, on: false })))[0], 0);
  const same = [fields[0], fields[0]];
  assert.ok(combine(same, [{ on: true, current: 1, phase: 0 }, { on: true, current: 1, phase: 180 }])[0] < 1e-12);
});

test("example cards match the driver firmware profiles and the figures in their text", () => {
  const { points, regions } = bodyGrid(cat);
  const fields = Object.fromEntries(["coils", "frame"].map(name => [name, unitFields(cabinet, name, points)]));
  fields.torus = [...torusFields(cabinet, points), ...fields.coils.slice(2)];
  const show = value => value.toFixed(2).replace(".", ",");
  const figures = Object.fromEntries(EXAMPLES.filter(item => item.project).map(({ id, text, project }) => {
    const [now, before] = [project, project.compare].map(item => item &&
      statistics(combine(fields[item.lower === "spft" ? "torus" : item.placement], item.coils), regions, project.region));
    const quoted = id === "vet-even" ? [before.max, now.max] : [before?.mean, now.mean].filter(Boolean);
    for (const value of quoted) assert.ok(text.includes(`${show(value)} mT`), `${id}: ${show(value)}`);
    return [id, now.mean];
  }));
  // firmware/kutu_surucu/profiller.h, body mean in mT per ampere.
  near(figures["vet-drive"], 0.493 * 1.009, 0.01);
  near(figures["vet-even"], 0.514, 0.01);
  near(figures["vet-mean"], 0.562, 0.01);
});

test("SP-FT-180 tori match the independent wire-path study", () => {
  // PEMF/tek_bobin_lite/spft_bs.npz: 3 mm grid, 400 segments per turn, 1 A; rings 3-7 as in the test above.
  const { points, regions } = bodyGrid(cat);
  const tori = torusFields(cabinet, points), rings = unitFields(cabinet, "coils", points);
  const mean = (fields, used, region) =>
    statistics(combine(fields, ones().slice(0, fields.length).map((coil, k) => ({ ...coil, on: used.includes(k) }))), regions, region).mean;
  near(mean(tori, [0]), 0.00759, 0.03);
  near(mean(tori, [1]), 0.007874, 0.03);
  const all = [...tori, ...rings.slice(2)];
  near(mean(all, [0, 1, 2, 3, 4, 5, 6]), 0.16177, 0.01);
  near(mean(all, [0, 1, 2, 3, 4, 5, 6], "foreleg"), 0.24618, 0.02);
  near(mean(all, [0, 1, 2, 3, 4, 5, 6], "torso"), 0.14064, 0.02);
});
