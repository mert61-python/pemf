// Screen of the daily field puzzle. Uses el, api, number, heatColor, setPage, activateProject, currentPage and CAT_MODEL from workspace.js.
import { cabinetToCat, unitFields } from "./coil-field.mjs";
import { HINTS, TRIES, dayNumber, hint, paws, percent, playField, puzzle, quality, shareText, solve, strengths } from "./field-puzzle.mjs";
import { aimParts, catParts, drawCat } from "./puzzle-cat.mjs";

const ADDRESS = "https://cellular1973-ai.github.io/pemf-dema-studio/#bulmaca";
const STORE = "pemf-puzzle-v1";
// Side view in cat coordinates (mm): x forward, y up.
const VIEW = { left: -360, top: 205, width: 720, height: 555 };
const PLACES = ["alt, baş tarafı", "alt, kuyruk tarafı", "üst, kuyruk tarafı", "üst, baş tarafı", "yan", "kuyruk ucu", "baş ucu"];
const DIRECTIONS = { 1: "turuncu yön", 0: "kapalı", "-1": "mavi yön" };
const COLORS = { 1: "#f0a35e", 0: "#4b5a66", "-1": "#6db3ff" };
const LESSONS = {
  focus: "Hedefe yakın bobinler alanı güçlendirir. Ters yöndeki bir bobin, diğer bölgelerdeki alanı azaltabilir.",
  shield: "Korunan bölgeye yakın bobinleri kapatmak veya ters çevirmek oradaki alanı azaltır.",
  even: "Karşılıklı duran ve aynı yönde çalışan bobinler alanı daha eşit dağıtır.",
};
const PRAISE = ["Denemeye devam!", "İyi gidiyorsun!", "Çok yaklaştın!", "Harika!"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const board = el("puzzle-board"), canvas = el("puzzle-canvas"), context = canvas.getContext("2d");
let field, cabinet, parts, needles, answer, current, frame, last = 0;
let stars = [], smiling = 0;
let game = { states: Array(7).fill(1), tries: [], tried: [], hints: 0, done: false, daily: true };

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
    const states = list => Array.isArray(list) && list.length === 7 && list.every(v => [-1, 0, 1].includes(v));
    const valid = Number.isInteger(saved.day) && states(saved.states) && Array.isArray(saved.tries) && Array.isArray(saved.tried) &&
      saved.tries.length <= TRIES && saved.tries.length === saved.tried.length && saved.tried.every(states) &&
      saved.tries.every(v => Number.isInteger(v) && v >= 0 && v <= 100);
    return { ...(valid ? saved : {}), hints: Math.min(HINTS, Math.max(0, Math.trunc(saved.hints) || 0)), streak: Number(saved.streak) || 0, last: Number(saved.last) || 0 };
  } catch {
    return { hints: 0, streak: 0, last: 0 };
  }
}

function save() {
  if (!game.daily) return;
  const before = read(), day = current.number;
  const finished = game.done && before.last !== day;
  try {
    localStorage.setItem(STORE, JSON.stringify({
      day, states: game.states, tries: game.tries, tried: game.tried, hints: game.hints, done: game.done,
      last: finished ? day : before.last, streak: finished ? (before.last === day - 1 ? before.streak + 1 : 1) : before.streak,
    }));
  } catch { /* The game works without storage; only the day's record is lost. */ }
}

async function prepare() {
  if (field) return;
  const [cabinetData, model] = await Promise.all([api("api/cabinet"), api("api/cat-model")]);
  cabinet = cabinetData;
  field = playField(cabinet, model);
  parts = catParts(field);
  const points = [];
  for (let x = -335; x < 360; x += 42) for (let y = -330; y < 200; y += 42) points.push([x, y, 0]);
  needles = { points, fields: unitFields(cabinet, "coils", points), shown: points.map(() => [0, 0]), aim: [] };
  board.append(...cabinet.coils.map((coil, k) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "puzzle-coil";
    button.addEventListener("click", () => turn(k));
    const [x, y] = buttonPlace(k);
    button.style.left = `${100 * (x - VIEW.left) / VIEW.width}%`;
    button.style.top = `${100 * (VIEW.top - y) / VIEW.height}%`;
    return button;
  }));
}

// The side coil surrounds the cat in this view, so its button sits on the upper edge of the ring.
function buttonPlace(k) {
  const [x, y] = cabinetToCat("coils", cabinet.coils[k].center);
  return k === 4 ? [x, y + cabinet.radius] : [x, y];
}

// Arrow of the field at the centre of the coil, as seen from the side.
function arrow(k, state) {
  const { axis, sign } = cabinet.coils[k], way = sign * state;
  if (axis === "x") return way > 0 ? "↑" : "↓";
  if (axis === "y") return way > 0 ? "←" : "→";
  return way > 0 ? "⊙" : "⊗";
}

function begin(daily) {
  const today = dayNumber();
  current = puzzle(daily ? today : 1 + Math.floor(77 * Math.random()));
  answer = solve(field, current);
  const states = Array(7).fill(1);
  states[current.faulty] = 0;
  const saved = daily ? read() : {};
  const resumed = saved.day === today && !saved.states[current.faulty];
  game = resumed ? { states: saved.states, tries: saved.tries, tried: saved.tried, hints: saved.hints, done: Boolean(saved.done), daily }
    : { states, tries: [], tried: [], hints: 0, done: false, daily };
  stars = [];
  smiling = 0;
  update();
}

function turn(k) {
  if (game.done || k === current.faulty) return;
  game.states[k] = { 1: -1, "-1": 0, 0: 1 }[game.states[k]];
  save();
  update();
}

function measure() {
  if (game.done || !game.states.some(Boolean)) return;
  const score = percent(quality(current.goal, field.regions, strengths(field.fields, game.states)), answer);
  game.tries.push(score);
  game.tried.push([...game.states]);
  smiling = performance.now() / 1000 + (paws(score) ? 2.5 : 0);
  if (score === 100 || game.tries.length === TRIES) finish();
  else {
    save();
    update();
  }
}

function finish() {
  game.done = true;
  game.states = [...game.tried[game.tries.indexOf(Math.max(...game.tries))]];
  save();
  update();
  const count = paws(Math.max(...game.tries));
  if (count && !calm.matches) stars = Array.from({ length: 14 * count }, (_, i) => ({
    x: 60 + 300 * (Math.random() - 0.5), y: -120, up: 180 + 200 * Math.random(), side: 420 * (Math.random() - 0.5), age: 0,
    turn: 6 * Math.random(), color: ["#ffd86b", "#ff8fb0", "#7be0cf"][i % 3],
  }));
}

function giveHint() {
  if (game.done || game.hints >= HINTS) return;
  const next = hint(game.states, answer.states);
  if (next) {
    game.states[next.coil] = next.state;
    game.hints++;
    save();
  }
  update();
  el("puzzle-status").textContent = next ? `İpucu: ${next.coil + 1} numaralı bobin ${DIRECTIONS[next.state]} olmalı. Senin için ayarladım.`
    : "Bu ayar çok iyi görünüyor. Ölç düğmesine bas!";
}

const same = (a, b) => a.every((value, i) => value === b[i]);
const settingText = states => states.map((state, k) => state ? `${k + 1} ${state > 0 ? "turuncu" : "mavi"}` : "").filter(Boolean).join(", ");

function update() {
  const { goal, number: day, faulty } = current, { states, tries, done, daily } = game;
  el("puzzle-number").textContent = daily ? `Günün bulmacası #${day}` : "Serbest bulmaca";
  el("puzzle-goal").textContent = goal.title;
  el("puzzle-text").textContent = goal.text;
  el("puzzle-faulty").textContent = `${daily ? "Bugün" : "Bu bulmacada"} ${faulty + 1} numaralı bobin arızalı.`;
  board.querySelectorAll(".puzzle-coil").forEach((button, k) => {
    const state = states[k], broken = k === faulty;
    button.dataset.state = broken ? "broken" : state;
    button.disabled = done || broken;
    button.replaceChildren(...[k + 1, broken ? "✕" : state ? arrow(k, state) : "–"].map(text => {
      const part = document.createElement("span");
      part.textContent = text;
      return part;
    }));
    button.setAttribute("aria-label", `Bobin ${k + 1}, ${PLACES[k]}: ${broken ? "arızalı" : DIRECTIONS[state]}`);
  });
  const best = Math.max(0, ...tries);
  el("puzzle-tries").replaceChildren(...Array.from({ length: TRIES }, (_, i) => {
    const item = document.createElement("li"), value = tries[i];
    item.textContent = value === undefined ? "–" : `%${value}`;
    if (value !== undefined) item.dataset.level = paws(value);
    return item;
  }));
  const active = states.some(Boolean);
  el("puzzle-measure").hidden = el("puzzle-reset").hidden = done;
  el("puzzle-measure").disabled = !active;
  el("puzzle-measure").textContent = `Ölç (${TRIES - tries.length} hak)`;
  el("puzzle-stop").hidden = done || !tries.length;
  el("puzzle-how").hidden = tries.length > 0 || done;
  el("puzzle-hint").hidden = done;
  el("puzzle-hint").disabled = game.hints >= HINTS;
  el("puzzle-hint").textContent = `💡 İpucu (${HINTS - game.hints})`;
  el("puzzle-daily").hidden = daily;
  el("puzzle-result").hidden = !done;
  el("puzzle-status").textContent = done ? "" : !active ? "En az bir bobini açın." : tries.length
    ? `%${tries.at(-1)}. ${tries.at(-1) < best ? `Önceki %${best} daha iyiydi.` : PRAISE[paws(best)]}` : "";
  if (done) showResult(best);
  aim();
}

function showResult(best) {
  const count = paws(best), optimal = same(game.states, answer.states);
  el("puzzle-paws").textContent = "🐾".repeat(count) || "—";
  el("puzzle-paws").setAttribute("aria-label", `3 patiden ${count}`);
  el("puzzle-score").textContent = `%${best}`;
  el("puzzle-lesson").textContent = `${best === 100 ? "En iyi ayarı buldun" : "En iyi ayar"}: ${settingText(answer.states)}. ${LESSONS[current.goal.kind]}`;
  el("puzzle-best").hidden = best === 100;
  el("puzzle-best").textContent = optimal ? "Benim ayarımı göster" : "En iyi ayarı göster";
  for (const id of ["puzzle-whatsapp", "puzzle-copy", "puzzle-next"]) el(id).hidden = !game.daily;
  if (!game.daily) return;
  const text = shareText({ number: current.number, tries: game.tries, streak: read().streak, hints: game.hints }, ADDRESS);
  el("puzzle-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  el("puzzle-copy").dataset.text = text;
  el("puzzle-copy").textContent = "Sonucu kopyala";
}

// Sets the values that the drawing moves towards.
function aim() {
  const values = strengths(field.fields, game.states);
  const limit = aimParts(parts, values);
  needles.aim = needles.points.map((_, i) => {
    const sum = [0, 1].map(axis => game.states.reduce((total, state, k) => total + state * needles.fields[k][3 * i + axis], 0));
    // Needle vectors were computed in cabinet axes; turn them into cat axes.
    const [x, y] = [-sum[1], sum[0]], size = Math.hypot(x, y);
    return size ? [x / size, y / size].map(v => v * Math.min(1, 0.25 + 0.75 * size / (limit || 1))) : [0, 0];
  });
  start();
}

function start() {
  cancelAnimationFrame(frame);
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

function tick(now) {
  if (!canvas.clientWidth) return;
  const time = Math.min(100, Math.max(0, now - last)), part = calm.matches ? 1 : 1 - Math.exp(-time / 110);
  last = now;
  const step = (from, to) => from + (to - from) * part;
  for (const item of parts) item.shown = item.shown.map((value, i) => step(value, item.aim[i]));
  stars = stars.filter(star => (star.age += time / 1000) < 2.2);
  for (const star of stars) {
    star.up -= 300 * time / 1000;
    star.x += star.side * time / 1000;
    star.y += star.up * time / 1000;
  }
  needles.shown = needles.shown.map((vector, i) => vector.map((v, axis) => step(v, needles.aim[i][axis])));
  draw();
  // Blinking and the pulsing frame need a steady loop; without motion one picture is enough.
  if (!calm.matches) frame = requestAnimationFrame(tick);
}

function draw() {
  const width = canvas.clientWidth, dpr = Math.min(2, devicePixelRatio || 1);
  Object.assign(canvas, { width: Math.round(width * dpr), height: Math.round(width * dpr * VIEW.height / VIEW.width) });
  const scale = canvas.width / VIEW.width;
  context.setTransform(scale, 0, 0, -scale, -VIEW.left * scale, VIEW.top * scale);
  context.lineCap = "round";
  needles.points.forEach(([x, y], i) => {
    const [u, v] = needles.shown[i], size = Math.hypot(u, v);
    if (size < 0.02) return;
    context.strokeStyle = `rgba(143, 190, 205, ${0.12 + 0.5 * size})`;
    context.lineWidth = 2;
    const [dx, dy] = [u / size, v / size].map(value => value * (6 + 7 * size));
    context.beginPath();
    context.moveTo(x - dx, y - dy);
    context.lineTo(x + dx, y + dy);
    context.stroke();
    context.fillStyle = context.strokeStyle;
    context.beginPath();
    context.arc(x + dx, y + dy, 2.8, 0, 7);
    context.fill();
  });
  cabinet.coils.forEach(({ center }, k) => {
    const [x, y] = cabinetToCat("coils", center);
    context.strokeStyle = COLORS[game.states[k]];
    context.lineWidth = 9;
    context.setLineDash(k === current.faulty ? [4, 16] : []);
    context.beginPath();
    if (k === 4) context.arc(x, y, cabinet.radius, 0, 7);
    else if (k > 4) { context.moveTo(x, y - cabinet.radius); context.lineTo(x, y + cabinet.radius); }
    else { context.moveTo(x - cabinet.radius, y); context.lineTo(x + cabinet.radius, y); }
    context.stroke();
  });
  context.setLineDash([]);
  const now = performance.now() / 1000, still = calm.matches;
  // Cushion under the cat.
  context.fillStyle = "#7d4f6d";
  context.beginPath();
  context.ellipse(28, -272, 238, 17, 0, 0, 7);
  context.fill();
  drawCat(context, parts, {
    target: current.goal.region, color: heatColor, glow: still ? 0 : 0.5 + 0.5 * Math.sin(3 * now),
    lids: still ? 0 : Math.max(0, 1 - Math.abs(now % 4.3 - 0.13) / 0.13), happy: now < smiling,
  });
  for (const { x, y, age, turn: angle, color } of stars) {
    context.save();
    context.translate(x, y);
    context.rotate(angle + 2 * age);
    context.globalAlpha = Math.min(1, 2 * (2.2 - age));
    context.fillStyle = color;
    context.beginPath();
    for (let i = 0; i < 10; i++) context.lineTo(...[Math.cos, Math.sin].map(f => (i % 2 ? 5 : 12) * f(Math.PI * i / 5)));
    context.fill();
    context.restore();
  }
}

async function select(name) {
  const chosen = name === "puzzle";
  el("play-pet").hidden = chosen;
  el("play-puzzle").hidden = !chosen;
  for (const tab of ["pet", "puzzle"]) el(`play-tab-${tab}`).setAttribute("aria-pressed", String(tab === name));
  window.catPlay?.show(currentPage === "play");
  if (!chosen) return;
  try {
    await prepare();
    // A page left open overnight moves on to the new day's puzzle.
    if (!current || game.daily && current.number !== dayNumber()) begin(true);
    else start();
  } catch (error) {
    el("puzzle-status").textContent = error.message;
  }
}

function openLink() {
  if (location.hash !== "#bulmaca") return;
  setPage("play");
  select("puzzle");
}

el("play-tab-pet").addEventListener("click", () => select("pet"));
el("play-tab-puzzle").addEventListener("click", () => select("puzzle"));
el("puzzle-measure").addEventListener("click", measure);
el("puzzle-hint").addEventListener("click", giveHint);
el("puzzle-stop").addEventListener("click", finish);
el("puzzle-reset").addEventListener("click", () => {
  game.states = game.states.map((_, k) => Number(k !== current.faulty));
  save();
  update();
});
el("puzzle-best").addEventListener("click", () => {
  const mine = game.tried[game.tries.indexOf(Math.max(...game.tries))];
  game.states = [...(same(game.states, answer.states) ? mine : answer.states)];
  update();
});
el("puzzle-copy").addEventListener("click", async ({ currentTarget: button }) => {
  try {
    await navigator.clipboard.writeText(button.dataset.text);
    button.textContent = "Kopyalandı";
  } catch {
    button.textContent = "Kopyalanamadı";
  }
});
el("puzzle-again").addEventListener("click", () => begin(false));
el("puzzle-daily").addEventListener("click", () => begin(true));
el("puzzle-model").addEventListener("click", () => {
  if (!catModel) return;
  activateProject({
    model: CAT_MODEL, view: "3d", region: current.goal.region, placement: "coils", name: `Alan bulmacası – ${current.goal.title}`,
    coils: game.states.map(state => ({ on: state !== 0, current: 1, phase: state < 0 ? 180 : 0 })),
  }, undefined, false);
});
new ResizeObserver(() => { if (current && canvas.clientWidth) start(); }).observe(board);
addEventListener("hashchange", openLink);
openLink();
