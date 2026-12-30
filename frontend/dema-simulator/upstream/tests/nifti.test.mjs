import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { readNiftiCT, readNiftiLabels, readNrrdCT, voxelSlice } from "../web/nifti.mjs";

function fixture({ little = true, qform = true } = {}) {
  const blob = new Uint8Array(352 + 12 * 4);
  const header = new DataView(blob.buffer);
  header.setInt32(0, 348, little);
  [3, 2, 3, 2].forEach((value, i) => header.setInt16(40 + i * 2, value, little));
  header.setInt16(70, 16, little);
  header.setInt16(72, 32, little);
  [-1, 0.5, 1, 2].forEach((value, i) => header.setFloat32(76 + i * 4, value, little));
  header.setFloat32(108, 352, little);
  blob[123] = 2;
  if (qform) {
    header.setInt16(252, 1, little);
    [-0.5, 0.5, -0.5, 10, 20, 30].forEach((value, i) => header.setFloat32(256 + i * 4, value, little));
  }
  blob.set([110, 43, 49, 0], 344);
  for (let i = 0; i < 12; i++) header.setFloat32(352 + i * 4, i + 1, little);
  return blob;
}

function stream(bytes) {
  const block = 17;
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) controller.close();
      else {
        controller.enqueue(bytes.subarray(offset, offset + block));
        offset += block;
      }
    },
  });
}

test("reads label IDs and preserves SPARC axis permutation, flips, and millimetre scale", async () => {
  const study = await readNiftiLabels(stream(fixture()));
  assert.deepEqual(study.shape, [2, 3, 2]);
  assert.deepEqual(study.spacing, [0.5, 1, 2]);
  assert.deepEqual(study.axes.map(({ index, sign, origin }) => [index, sign, origin]), [[2, -1, 8], [0, -1, 19.5], [1, -1, 28]]);
  assert.deepEqual(study.labels.map(({ id }) => id), Array.from({ length: 12 }, (_, i) => i + 1));
  const slice = voxelSlice(study, 0, 1);
  assert.deepEqual([...slice.pixels], [9, 3, 10, 4]);
  assert.deepEqual(slice.spacing, [2, 0.5]);
  assert.equal(slice.mm, 29);
});

test("uses voxel planes when anatomy orientation is unspecified and reads big-endian labels", async () => {
  const study = await readNiftiLabels(stream(fixture({ little: false, qform: false })));
  assert.equal(study.anatomical, false);
  assert.deepEqual([...voxelSlice(study, 0, 0).pixels], [5, 6, 3, 4, 1, 2]);
});

test("rejects truncated volumes and non-integer label values", async () => {
  const bytes = fixture();
  await assert.rejects(readNiftiLabels(stream(bytes.subarray(0, bytes.length - 2))), /kesilmiş/);
  new DataView(bytes.buffer).setFloat32(352, 1.5, true);
  await assert.rejects(readNiftiLabels(stream(bytes)), /tam sayı/);
});

test("keeps signed CT values and applies NIfTI calibration to the intensity window", async () => {
  const bytes = fixture({ little: false, qform: false });
  const header = new DataView(bytes.buffer);
  header.setFloat32(112, 2, false);
  header.setFloat32(116, -1024, false);
  header.setFloat32(352, -4, false);
  const study = await readNiftiCT(stream(bytes));
  assert.equal(study.slope, 2);
  assert.equal(study.intercept, -1024);
  assert.deepEqual(study.window, [-1032, -1000]);
  assert.deepEqual([...voxelSlice(study, 0, 0).pixels], [5, 6, 3, 4, -4, 2]);
  await assert.rejects(readNiftiLabels(stream(bytes)), /Ölçeklenmemiş/);
});

function nrrd(encoding, payload) {
  const header = ["NRRD0005", "type: short", "dimension: 3", "space: left-posterior-superior",
    "sizes: 2 2 2", "space directions: (0.6,0,0) (0,0.8,0) (0,0,1.2)", "endian: big",
    `encoding: ${encoding}`, "space origin: (10,20,30)", "test:=with : separated metadata", "", ""].join("\r\n");
  return new Blob([header, payload]);
}

test("opens raw and gzip NRRD CT with LPS orientation and physical slice position", async () => {
  const pixels = new Uint8Array(16);
  const view = new DataView(pixels.buffer);
  [-1024, -100, 0, 80, 95, 300, 800, 1600].forEach((value, index) => view.setInt16(index * 2, value));
  for (const [encoding, payload] of [["raw", pixels], ["gzip", gzipSync(pixels)]]) {
    const study = await readNrrdCT(nrrd(encoding, payload));
    assert.equal(study.anatomical, true);
    assert.deepEqual(study.spacing, [0.6, 0.8, 1.2]);
    assert.deepEqual(study.window, [-1024, 1600]);
    const slice = voxelSlice(study, 0, 0);
    assert.equal(slice.mm, 30);
    assert.deepEqual([...slice.pixels], [-100, -1024, 80, 0]);
  }
  await assert.rejects(readNrrdCT(nrrd("raw", pixels.subarray(0, 14))), /kesilmiş/);
  await assert.rejects(readNrrdCT(nrrd("gzip", gzipSync(pixels).subarray(0, -3))));
});
