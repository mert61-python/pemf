import { catFigure, PICTURE } from "./cat-figure.mjs";

const STAGE = { width: 1120, height: 760 };
const HEART_STEPS = [1, 4, 8];
const regions = {
  forehead: { x: 901, y: 163, message: "Gözlerini yavaşça kapattı." },
  cheek: { x: 845, y: 291, message: "Başını eline doğru eğdi." },
  back: { x: 475, y: 322, message: "Hafifçe gerindi." },
};
const heartMessages = ["İlk kalp! Mırıldanmaya başladı.", "İkinci kalp! Patilerini uzattı.", "Üç kalp! Minderinde uyukluyor."];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const stage = el("play-stage"), front = el("play-front"), cat = el("play-cat"), still = el("play-still");
const card = el("play-card"), cue = el("play-hint"), progress = el("play-progress");
const petButtons = [...el("play-form").querySelectorAll("[data-play-pet]")];
const pose = { breath: 0, tilt: 0, tail: 0, lids: 0, smile: 0, stretch: 0, paw: 0 };
const picture = new Image();
let figure, frame, last = 0, clock = 0;
let state = "idle", elapsed = 0, pets = 0, duration = 20, region = null, petted = -10, reached = -10;
let drag = null, displayedSeconds;
let hearts = [], sound;

const choice = name => document.querySelector(`input[name="${name}"]:checked`).value;
const catName = () => el("play-name").value.trim() || "Kediniz";
const earned = () => HEART_STEPS.filter(step => pets >= step).length;

function say(title, text) {
  el("play-title").textContent = title;
  el("play-text").textContent = text;
}

function showHearts(element, count) {
  element.textContent = "♥".repeat(count) + "♡".repeat(HEART_STEPS.length - count);
  element.setAttribute("aria-label", `3 kalpten ${count}`);
}

function showTime() {
  const seconds = Math.ceil(duration - elapsed);
  if (displayedSeconds === seconds) return;
  displayedSeconds = seconds;
  el("play-clock").textContent = `${seconds} sn`;
  progress.value = (duration - seconds) / duration;
}

function showScore() {
  el("play-pets").textContent = pets;
  showHearts(el("play-hearts"), earned());
}

function setState(next) {
  state = next;
  stage.dataset.state = next;
  el("play-start").textContent = { idle: "Oyuna başla", running: "Durdur", done: "Tekrar oyna" }[next];
  el("play-options").disabled = next === "running";
  for (const button of petButtons) button.disabled = next !== "running";
  cue.hidden = next !== "running";
  card.hidden = next !== "done";
  if (next !== "running") endDrag();
  if (next === "idle") say("Hazır mısın?", "Oyuna başla ve kediyi okşayarak üç kalp topla.");
  if (next === "running") say(`${catName()} minderinde`, "Kediye dokun, üzerinde gezdir veya bölge düğmelerini kullan.");
  if (next === "done") {
    const count = earned();
    say("Oyun bitti", count === 3 ? `${catName()} minderinde uyukluyor.` : `${count} kalp topladın.`);
    card.dataset.light = stage.dataset.light;
    el("play-card-name").textContent = catName();
    showHearts(el("play-card-hearts"), count);
    el("play-card-count").textContent = `${pets} okşama · ${count} kalp`;
  }
  displayedSeconds = undefined;
  showTime();
  showScore();
}

function start() {
  const stopping = state === "running";
  elapsed = pets = 0;
  region = null;
  petted = reached = -10;
  hearts = [];
  duration = Number(choice("play-duration"));
  setState(stopping ? "idle" : "running");
}

function addHeart(x, y) {
  if (hearts.length < 60) hearts.push({ x, y, age: 0, drift: Math.random() * 60 - 30, size: 20 + 18 * Math.random(), mark: Math.random() < 0.16 ? "🐾" : "♥" });
}

function pet(next, x, y) {
  if (state !== "running") return;
  region = next;
  petted = clock;
  cue.hidden = true;
  pets++;
  const index = HEART_STEPS.indexOf(pets);
  addHeart(x, y - 20);
  if (index >= 0) {
    reached = clock;
    say(catName(), heartMessages[index]);
    if (!calm.matches) {
      for (let i = 0; i < 6; i++) addHeart(x + (Math.random() - 0.5) * 154, y - Math.random() * 50);
    }
  } else {
    say(catName(), regions[next].message);
  }
  showScore();
}

function stagePoint(clientX, clientY) {
  const box = stage.getBoundingClientRect();
  return { x: (clientX - box.left) * STAGE.width / box.width, y: (clientY - box.top) * STAGE.height / box.height };
}

function figureBox() {
  return (cat.hidden ? still : cat).getBoundingClientRect();
}

function hitRegion(clientX, clientY) {
  const box = figureBox();
  const x = (clientX - box.left) * PICTURE.width / box.width;
  const y = (clientY - box.top) * PICTURE.height / box.height;
  const within = (cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  if (within(901, 162, 99, 65) || within(933, 207, 62, 37)) return "forehead";
  if (within(893, 278, 117, 75) || within(930, 328, 74, 44)) return "cheek";
  if (within(483, 438, 380, 165) || within(757, 491, 208, 112)) return "back";
  return null;
}

function petAt(clientX, clientY, hit) {
  const { x, y } = stagePoint(clientX, clientY);
  pet(hit, x, y);
}

function endDrag() {
  const pointerId = drag?.id;
  drag = null;
  if (pointerId !== undefined && stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
  stage.classList.remove("over");
}

// Low-pass noise pulsed about 25 times a second sounds close enough to purring.
function startSound() {
  const context = new AudioContext(), buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let value = 0;
  for (let i = 0; i < samples.length; i++) {
    value += 0.06 * (Math.random() * 2 - 1 - value);
    samples[i] = value * (0.25 + Math.max(0, Math.sin(2 * Math.PI * 25 * i / context.sampleRate)) ** 2) * 3;
  }
  const source = context.createBufferSource(), filter = context.createBiquadFilter(), volume = context.createGain();
  Object.assign(source, { buffer, loop: true });
  filter.frequency.value = 320;
  volume.gain.value = 0;
  source.connect(filter).connect(volume).connect(context.destination);
  source.start();
  return { context, volume };
}

function purr(amount) {
  if (!sound) return;
  const breath = 0.7 + 0.3 * Math.sin(clock * 2.1);
  sound.volume.gain.setTargetAtTime(el("play-sound").getAttribute("aria-pressed") === "true" ? 0.5 * amount * breath : 0, sound.context.currentTime, 0.15);
}

function drawHearts(step) {
  const context = front.getContext("2d");
  context.setTransform(front.width / STAGE.width, 0, 0, front.height / STAGE.height, 0, 0);
  context.clearRect(0, 0, STAGE.width, STAGE.height);
  context.textAlign = "center";
  hearts = hearts.filter(heart => (heart.age += step) < 2.4);
  for (const heart of hearts) {
    const t = heart.age / 2.4;
    context.globalAlpha = Math.min(1, 5 * t, 2.5 * (1 - t));
    context.font = `${heart.size}px "Segoe UI Emoji", "Segoe UI Symbol", sans-serif`;
    context.fillStyle = "#ffacc1";
    context.shadowColor = "#533044";
    context.shadowBlur = 6;
    const drift = calm.matches ? 0 : heart.drift * Math.sin(3 * t);
    context.fillText(heart.mark, heart.x + drift, heart.y - (calm.matches ? 0 : 148) * t);
  }
  context.globalAlpha = 1;
}

function tick(now) {
  frame = requestAnimationFrame(tick);
  const delta = Math.max(0, (now - last) / 1000);
  const step = Math.min(0.1, delta);
  last = now;
  if (document.hidden) return;
  clock += step;
  if (state === "running") {
    elapsed = Math.min(elapsed + delta, duration);
    showTime();
    if (elapsed === duration) setState("done");
  }
  const count = earned();
  const loved = clock - petted < 1.1;
  const sleepy = count === HEART_STEPS.length;
  const move = calm.matches ? 0 : 1;
  const blink = Math.max(0, 1 - Math.abs((clock % 5.2) - 0.18) / 0.18);
  const ease = (name, target, speed) => { pose[name] += (target - pose[name]) * Math.min(1, step * speed); };
  if (sleepy) ease("lids", 0.99, 3);
  else if (loved && region === "forehead") ease("lids", 0.97, 4);
  else if (blink > 0) pose.lids = Math.max(pose.lids, blink);
  else ease("lids", loved ? 0.24 : 0, 8);
  ease("smile", sleepy || loved ? 0.85 : 0, 4);
  ease("tilt", move * (loved && region === "cheek" ? 0.12 : sleepy ? 0.035 : 0), 5);
  ease("stretch", move * Number(loved && region === "back"), 5);
  ease("paw", move * Number(count === 2 && clock - reached < 1.4), 5);
  pose.breath = move * Math.sin(clock * (sleepy ? 1.5 : 2));
  pose.tail = move * (sleepy ? 0 : (loved && region === "back" ? 1.35 : 0.45) * Math.sin(clock * 2.6));
  purr(sleepy ? 0.38 : loved ? 0.85 : 0);
  figure?.(pose);
  drawHearts(step);
}

function resize() {
  const { width, height } = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (!width) return;
  Object.assign(front, { width: Math.round(width * dpr), height: Math.round(height * dpr) });
  const figureWidth = figureBox().width;
  Object.assign(cat, { width: Math.round(figureWidth * dpr), height: Math.round(figureWidth * dpr * PICTURE.height / PICTURE.width) });
}

function show(visible) {
  cancelAnimationFrame(frame);
  if (!visible || el("play-pet").hidden) {
    endDrag();
    sound?.context.suspend();
    return;
  }
  if (!picture.src) {
    picture.onload = () => {
      figure = catFigure(cat, picture);
      still.hidden = Boolean(figure);
      cat.hidden = !figure;
    };
    picture.src = "cat-hero.webp";
  }
  sound?.context.resume();
  resize();
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

stage.addEventListener("pointerdown", event => {
  if (state !== "running" || !event.isPrimary || event.button !== 0) return;
  const hit = hitRegion(event.clientX, event.clientY);
  if (!hit) return;
  drag = { id: event.pointerId, ...stagePoint(event.clientX, event.clientY), distance: 0 };
  stage.setPointerCapture(event.pointerId);
  petAt(event.clientX, event.clientY, hit);
});
stage.addEventListener("pointermove", event => {
  if (state !== "running" || !event.isPrimary) return;
  const hit = hitRegion(event.clientX, event.clientY);
  stage.classList.toggle("over", Boolean(hit));
  if (!drag || drag.id !== event.pointerId) return;
  const { x, y } = stagePoint(event.clientX, event.clientY);
  drag.distance = hit ? drag.distance + Math.hypot(x - drag.x, y - drag.y) : 0;
  drag.x = x;
  drag.y = y;
  if (hit && drag.distance >= 105 && clock - petted >= 0.12) {
    drag.distance = 0;
    pet(hit, x, y);
  }
});
for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
  stage.addEventListener(eventName, event => { if (drag?.id === event.pointerId) endDrag(); });
}
stage.addEventListener("pointerleave", () => stage.classList.remove("over"));
for (const button of petButtons) {
  button.addEventListener("click", () => {
    const next = button.dataset.playPet;
    const { x, y } = regions[next], box = figureBox();
    petAt(box.left + x * box.width / PICTURE.width, box.top + y * box.height / PICTURE.height, next);
  });
}
el("play-start").addEventListener("click", start);
el("play-sound").addEventListener("click", ({ currentTarget }) => {
  sound ??= startSound();
  const on = currentTarget.getAttribute("aria-pressed") !== "true";
  currentTarget.setAttribute("aria-pressed", String(on));
  currentTarget.textContent = on ? "Mırıltı sesi açık" : "Mırıltı sesi kapalı";
});
el("play-form").addEventListener("submit", event => event.preventDefault());
el("play-options").addEventListener("change", event => {
  if (event.target.name === "play-light") stage.dataset.light = choice("play-light");
  if (state !== "idle") return;
  duration = Number(choice("play-duration"));
  elapsed = 0;
  displayedSeconds = undefined;
  showTime();
});
document.addEventListener("visibilitychange", () => { last = performance.now(); });
new ResizeObserver(resize).observe(stage);
setState("idle");
window.catPlay = { show };
if (currentPage === "play") show(true);
