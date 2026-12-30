/** Kapalı biçimli tepe akım ve en dik eğim, ürünün R–L modelinin örnekleriyle aynı (örneklerin kendisi: frontend/ui/tests/test_studio_coil_map.py). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DRIVE, pulse } from "../src/live";
import examples from "./peak-current.json";

test("tepe akım ve en dik eğim ürünün modeliyle %1 içinde", () => {
  assert.deepEqual(DRIVE, examples.drive);
  for (const { duty, frequency, bipolar, peak, slope } of examples.rows) {
    const mine = pulse(duty, frequency, bipolar);
    assert.ok(Math.abs(mine.peak / peak - 1) < 0.01, `${duty} ${frequency} Hz ${bipolar}: ${mine.peak} ≠ ${peak}`);
    assert.ok(Math.abs(mine.slope / slope - 1) < 0.01, `${duty} ${frequency} Hz ${bipolar}: ${mine.slope} ≠ ${slope} A/s`);
  }
});
