/** Doluluktan akım: AI Pro'nun ölçülmüş eğrisi ve R–L modelinin örnekleriyle aynı (örneklerin kendisi: frontend/ui/tests/test_studio_coil_map.py). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DRIVE, drive } from "../src/live";
import curve from "../src/drive-curve.json";
import examples from "./peak-current.json";

test("tepe akım ve en dik eğim ürünün modeliyle %1 içinde", () => {
  assert.deepEqual(DRIVE, examples.drive);
  for (const { device, duty, frequency, bipolar, peak, slope } of examples.rows) {
    const mine = drive(device, duty, frequency, bipolar), row = `bobin ${device} ${duty} ${frequency} Hz ${bipolar}`;
    assert.ok(Math.abs(mine.peak / peak - 1) < 0.01, `${row}: ${mine.peak} ≠ ${peak}`);
    assert.ok(Math.abs(mine.slope / slope - 1) < 0.01, `${row}: ${mine.slope} ≠ ${slope} A/s`);
  }
});

test("ölçüm frekansında ölçülen noktalar aynen; eğrinin üstünde akım kesintisiz artar", () => {
  curve.duty.forEach((duty, i) => {
    assert.ok(Math.abs(drive(2, duty, 100, true).peak - curve.native[1][i]) < 1e-9);
    assert.ok(Math.abs(drive(2, duty, 100, false).peak - curve.unipolar[1][i]) < 1e-9);
    assert.ok(Math.abs(drive(7, duty, 100, false).peak - curve.native[6][i]) < 1e-9);
  });
  const peaks = [0.5, 0.501, 0.7, 0.9, 1].map((duty) => drive(6, duty, 50, false).peak);
  assert.ok(peaks[1] / peaks[0] < 1.01 && peaks.every((peak, i) => !i || peak > peaks[i - 1]), String(peaks));
  assert.deepEqual(drive(1, 0, 50, true), { peak: 0, slope: 0 });
  assert.equal(drive(1, 0.8, 50, true).peak, drive(1, 0.5, 50, true).peak); // çift yönlü darbe yarı periyodu aşamaz
});
