/** Hızlı gövde ızgarası hocanınkiyle nokta nokta aynıdır: aynı noktalar, aynı sıra, aynı bölge. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyGrid } from "../src/body-grid";
import * as source from "../src/field-source";
import * as formula from "../upstream/web/coil-field.mjs";
import { same } from "./same";

const cat = JSON.parse(readFileSync("upstream/model/cat-sphinx.json", "utf8"));

test("standart kedi: 74 807 nokta, hocanın listesiyle aynı; sahne hızlı olanı kullanır", () => {
  const mine = bodyGrid(cat), theirs = formula.bodyGrid(cat);
  assert.equal(mine.points.length, 74_807);
  same(mine.points, theirs.points);
  same(mine.regions, theirs.regions);
  assert.equal(source.bodyGrid, bodyGrid);
});

test("her parça türü, eksen ve adım: ters aralık, sınır dışına taşan, üst üste binen parçalar", () => {
  const parts = [
    ["a", "sphere", [[-157, -48, 117], 30.5], "tail"], ["b", "cone", [[20, 10], [-60, -200], 25, 3], "ear"], ["c", "cyl", ["z", [40, -150], [-90, 60], 21.7], "neck"],
    ["d", "cyl", ["x", [-120, 0], [-300, 300], 12], "foreleg"], ["e", "spheroid", ["y", [0, -150, 0], 60, 40], "torso"], ["f", "cyl", ["y", [60, 30], [-250, -100], 14], "hindleg"],
  ];
  for (const step of [4, 7]) {
    const mine = bodyGrid({ parts } as never, step), theirs = formula.bodyGrid({ parts }, step);
    same(mine.points, theirs.points, `adım ${step}`);
    same(mine.regions, theirs.regions, `adım ${step}`);
  }
});
