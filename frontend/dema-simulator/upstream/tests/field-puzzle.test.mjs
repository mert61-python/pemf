import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyGrid, combine, statistics, unitFields } from "../web/coil-field.mjs";
import { GOALS, dayNumber, hint, paws, percent, playField, puzzle, quality, shareText, solve, strengths } from "../web/field-puzzle.mjs";

const load = name => JSON.parse(readFileSync(new URL(`../model/${name}`, import.meta.url), "utf8"));
const cabinet = load("cabinet.json"), cat = load("cat-sphinx.json");
const field = playField(cabinet, cat);
const score = (item, answer, states) => percent(quality(item.goal, field.regions, strengths(field.fields, states)), answer);

test("puzzle strengths match the solver behind the 3D scene", () => {
  const states = [1, -1, 0, 1, 0, -1, 1];
  const expected = combine(field.fields, states.map(state => ({ on: state !== 0, current: 1, phase: state < 0 ? 180 : 0 })));
  strengths(field.fields, states).forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9));
});

test("77 consecutive days have different puzzles and the calendar starts on 27 December 2026", () => {
  const days = Array.from({ length: 77 }, (_, i) => puzzle(i + 1));
  assert.equal(new Set(days.map(({ goal, faulty }) => `${goal.title}/${faulty}`)).size, 77);
  days.slice(1).forEach((day, i) => assert.notEqual(day.goal, days[i].goal));
  assert.equal(dayNumber(new Date(2026, 11, 27, 0, 1)), 1);
  assert.equal(dayNumber(new Date(2026, 11, 27, 23, 59)), 1);
  assert.equal(dayNumber(new Date(2027, 0, 1)), 6);
  assert.equal(dayNumber(new Date(2020, 0, 1)), 1);
});

test("every puzzle is solvable without the faulty coil and is not solved at the start", () => {
  for (let day = 1; day <= 77; day++) {
    const item = puzzle(day), answer = solve(field, item);
    assert.equal(answer.states[item.faulty], 0);
    assert.equal(score(item, answer, answer.states), 100);
    assert.equal(score(item, answer, answer.states.map(state => -state)), 100);
    const start = Array.from({ length: 7 }, (_, k) => Number(k !== item.faulty));
    assert.ok(paws(score(item, answer, start)) <= 1, `gün ${day}`);
  }
});

test("best settings do what the goal says, also on a finer grid", () => {
  const { points, regions } = bodyGrid(cat, 5), fields = unitFields(cabinet, "coils", points);
  const names = regions.map(name => name === "ear" ? "head" : name);
  for (const goal of GOALS.filter(({ region }) => region)) {
    const { states } = solve(field, { goal, faulty: 4 });
    const values = strengths(fields, states);
    const ratio = statistics(values, names, goal.region).mean / statistics(values, names).mean;
    assert.ok(goal.kind === "focus" ? ratio > 1.05 : ratio < 0.6, `${goal.title}: ${ratio}`);
  }
});

test("hints lead to a best setting from anywhere and stop there", () => {
  for (let day = 1; day <= 11; day++) {
    const item = puzzle(day), answer = solve(field, item);
    for (const first of [1, -1]) {
      const states = Array.from({ length: 7 }, (_, k) => k === item.faulty ? 0 : first);
      for (let next, i = 0; (next = hint(states, answer.states)); i++) {
        assert.ok(i < 7 && next.coil !== item.faulty);
        states[next.coil] = next.state;
      }
      assert.equal(score(item, answer, states), 100);
    }
  }
});

test("shared text shows the best score, paws and attempts", () => {
  assert.equal(shareText({ number: 12, tries: [10, 55, 80, 97], streak: 3 }, "https://ornek"),
    "DEMA Alan Bulmacası #12 · %97\n🐾🐾🐾 🟥🟧🟨🟩\n3 gün üst üste\nhttps://ornek");
  assert.match(shareText({ number: 1, tries: [100], streak: 1, hints: 2 }, "x"), /🐾🐾🐾 🟩💡💡\nx$/);
  assert.match(shareText({ number: 1, tries: [5], streak: 1 }, "x"), /%5\n▫️▫️▫️ 🟥\nx$/);
});
