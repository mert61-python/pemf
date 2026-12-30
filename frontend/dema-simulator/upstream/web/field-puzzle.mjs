// Rules of the daily field puzzle. Every coil carries the same current in direction A (1), direction B (-1) or none (0).
import { bodyGrid, unitFields } from "./coil-field.mjs";

export const TRIES = 5;
export const HINTS = 2;
export const PAWS = [40, 70, 95];
const FIRST_DAY = Date.UTC(2026, 11, 27) / 864e5;
const NAMES = { head: "Başı", torso: "Gövdeyi", foreleg: "Ön patileri", hindleg: "Arka patileri", tail: "Kuyruğu" };

const focus = region => ({ kind: "focus", region, title: `${NAMES[region]} parlat`,
  text: "Pembe çerçeveli yer sarı olsun, diğer yerler koyu kalsın." });
const shield = region => ({ kind: "shield", region, title: `${NAMES[region]} koru`,
  text: "Pembe çerçeveli yer koyu kalsın, diğer yerler sarı olsun." });

export const GOALS = [
  focus("torso"), shield("head"), focus("tail"), shield("foreleg"), focus("head"),
  { kind: "even", region: "", title: "Her yeri eşitle", text: "Kedinin her yeri birbirine yakın renkte olsun." },
  shield("hindleg"), focus("foreleg"), shield("torso"), focus("hindleg"), shield("tail"),
];

// Puzzle 1 is 27 December 2026 in the player's own calendar.
export function dayNumber(date = new Date()) {
  return Math.max(1, Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5 - FIRST_DAY + 1);
}

// 11 goals and 7 faulty coils share no factor, so all 77 combinations appear before one repeats.
export function puzzle(number) {
  return { number, goal: GOALS[4 * number % GOALS.length], faulty: 3 * number % 7 };
}

export function playField(cabinet, model, step = 8) {
  const { points, regions } = bodyGrid(model, step);
  // Ears belong to the head for the player.
  return { points, regions: regions.map(name => name === "ear" ? "head" : name), fields: unitFields(cabinet, "coils", points), step };
}

export function strengths(fields, states) {
  const values = new Float64Array(fields[0].length / 3);
  const active = fields.filter((_, k) => states[k]), signs = states.filter(Boolean);
  for (let i = 0; i < values.length; i++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < active.length; k++) {
      x += signs[k] * active[k][3 * i];
      y += signs[k] * active[k][3 * i + 1];
      z += signs[k] * active[k][3 * i + 2];
    }
    values[i] = Math.sqrt(x * x + y * y + z * z);
  }
  return values;
}

// Larger is better. The value does not change when all currents are scaled together.
export function quality({ kind, region }, regions, values) {
  let inside = 0, outside = 0, count = 0, squares = 0;
  for (let i = 0; i < values.length; i++) {
    if (kind === "even") squares += values[i] ** 2;
    if (regions[i] === region) { inside += values[i]; count++; } else outside += values[i];
  }
  if (kind === "even") {
    const mean = outside / values.length;
    return -Math.sqrt(squares / values.length / mean ** 2 - 1);
  }
  const ratio = Math.log(inside / count / (outside / (values.length - count)));
  return kind === "focus" ? ratio : -ratio;
}

// Tries every allowed setting. Reversing all coils gives the same strength, so the first active coil stays in direction A.
export function solve(field, { goal, faulty }) {
  let best = -Infinity, states;
  const all = [];
  for (let code = 1; code < 3 ** 7; code++) {
    const item = Array.from({ length: 7 }, (_, k) => [0, 1, -1][Math.floor(code / 3 ** k) % 3]);
    if (item[faulty] || item.find(Boolean) !== 1) continue;
    const value = quality(goal, field.regions, strengths(field.fields, item));
    if (value > best) [best, states] = [value, item];
    all.push(value);
  }
  return { best, middle: all.sort((a, b) => a - b)[Math.floor(all.length / 2)], states };
}

// 0 is the median of all allowed settings (or worse) and 100 the best one; 100 is never reached by rounding.
export function percent(value, { best, middle }) {
  return value >= best - 1e-9 ? 100 : Math.max(0, Math.min(99, Math.round(100 * (value - middle) / (best - middle))));
}

// One coil to change on the way to the best setting, or its mirror image when that is closer. Null when nothing is left.
export function hint(states, best) {
  const options = [1, -1].map(sign => best.map(state => sign * state || 0));
  const wrong = option => option.flatMap((state, k) => state === states[k] ? [] : [k]);
  const closest = wrong(options[0]).length <= wrong(options[1]).length ? options[0] : options[1];
  const [coil] = wrong(closest);
  return coil === undefined ? null : { coil, state: closest[coil] };
}

export const paws = score => PAWS.filter(limit => score >= limit).length;

export function shareText({ number, tries, streak, hints = 0 }, address) {
  const score = Math.max(...tries), count = paws(score);
  const squares = tries.map(value => ["🟥", "🟧", "🟨", "🟩"][paws(value)]).join("");
  return [
    `DEMA Alan Bulmacası #${number} · %${score}`,
    `${"🐾".repeat(count)}${"▫️".repeat(3 - count)} ${squares}${"💡".repeat(hints)}`,
    ...(streak > 1 ? [`${streak} gün üst üste`] : []),
    address,
  ].join("\n");
}
