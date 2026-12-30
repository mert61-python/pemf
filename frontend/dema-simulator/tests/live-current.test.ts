/** Kapalı biçimli tepe akım, ürünün R–L modelinin örnekleriyle aynı (örneklerin kendisi: frontend/ui/tests/test_studio_coil_map.py). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DRIVE, peakCurrent } from "../src/live";
import examples from "./peak-current.json";

test("tepe akım ürünün modeliyle %1 içinde", () => {
  assert.deepEqual(DRIVE, examples.drive);
  for (const { duty, frequency, bipolar, peak } of examples.rows) {
    const mine = peakCurrent(duty, frequency, bipolar);
    assert.ok(Math.abs(mine / peak - 1) < 0.01, `${duty} ${frequency} Hz ${bipolar}: ${mine} ≠ ${peak}`);
  }
});
