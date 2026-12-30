"use strict";

const el = (id) => document.getElementById(id);
const canvas = el("plot");
const ctx = canvas.getContext("2d");
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const depths = [0.5, 3, 8, 18, 28];
const profiles = ["axis", ...depths.map(String)];
const running = { id: null };
const camera = { yaw: -0.65, pitch: 0.58 };
let geometry = [];
let catModel;
let catView = "3d";
let activeWorkspace = "cat";
let currentPage = "home";
let reference;
let result;
let measurements = {};
let projectName = CAT_NAME;
let recent = [];
let comparison;
let pulseBase;
let view = "geometry";
let plotArea;
let drag;

for (const depth of depths) {
  el("profile").add(new Option(`E · ${number.format(depth)} mm derinlik`, depth));
}

// True in the published copy, which has no Elmer solver behind it.
let webVersion = false;
// True on a shared server, where a cat calculation needs the invite code from the link.
let sharedServer = false;

function readInvite() {
  const code = /^#davet=([A-Za-z0-9]+)$/.exec(location.hash)?.[1];
  try {
    if (code) localStorage.setItem("pemf-invite", code);
    el("invite").value = code || localStorage.getItem("pemf-invite") || "";
  } catch {
    el("invite").value = code || "";
  }
  if (code) history.replaceState(null, "", location.pathname + location.search);
}

async function api(url, options) {
  if (webVersion && options) throw Error("Elmer hesabı yalnızca bilgisayara kurulan sürümde çalışır.");
  if (sharedServer && options) {
    const code = el("invite").value.trim();
    if (!/^[A-Za-z0-9]+$/.test(code)) throw Error("Davet kodunu girin. Kod, size gönderilen bağlantıda bulunur.");
    options = { ...options, headers: { ...options.headers, "X-Invite-Code": code } };
  }
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "İşlem tamamlanamadı.");
  return data;
}

function notice(text, error = false) {
  const message = el(currentPage === "home" ? "home-notice" : currentPage === "play" ? "play-notice" : activeWorkspace === "coil" ? "notice" :
    currentPage === "results" ? "cat-results-notice" : "cat-notice");
  message.textContent = text;
  message.classList.toggle("error", error);
}

function setPage(page) {
  const changed = page !== currentPage;
  currentPage = page;
  const home = page === "home", play = page === "play";
  const cat = activeWorkspace === "cat";
  el("home-page").hidden = !home;
  el("play-page").hidden = !play;
  window.catPlay?.show(play);
  el("work-page").hidden = home || play || cat;
  el("cat-page").hidden = !cat || page !== "work";
  el("cat-results-page").hidden = !cat || page !== "results";
  el("menu-export").disabled = cat ? el("cat-field-result").hidden : !result;
  for (const name of ["home", "work", "results", "play"]) {
    const button = el(`nav-${name}`);
    if (name === page) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (changed) window.scrollTo(0, 0);
  if (page === "results" && cat) el("cat-results-project").textContent = projectName;
  if (page === "work" && cat) renderCat();
  if (!home && !play && !cat) draw();
}

function openResults() {
  setPage("results");
  const heading = el(activeWorkspace === "cat" ? "cat-results-title" : "result-title");
  heading.focus({ preventScroll: true });
  if (activeWorkspace === "coil") heading.scrollIntoView({ block: "start" });
}

function settings() {
  return {
    connection: el("connection").value,
    frequency: el("frequency").valueAsNumber,
    current: el("current").valueAsNumber,
  };
}

function validSettings(data) {
  const { min, max } = el("frequency");
  return data && Number.isFinite(data.frequency) && data.frequency >= Number(min) && data.frequency <= Number(max) &&
    Number.isFinite(data.current) && data.current >= 0.01 && data.current <= 10 &&
    ["A", "B"].includes(data.connection);
}

function setSettings(data) {
  el("frequency").value = data.frequency;
  el("current").value = data.current;
  el("connection").value = data.connection;
}

function setResult(data) {
  result = data;
  el("export").disabled = !result;
  el("result-label").textContent = result?.label ?? "—";
  if (result) {
    const { frequency, current, connection } = result.settings;
    el("result-settings").textContent = `${number.format(frequency)} Hz · ${number.format(current)} A · ${connection} bağlantısı`;
    const closest = result.axis.reduce((a, b) => Math.abs(a[0] - 12) < Math.abs(b[0] - 12) ? a : b);
    el("b-metric").textContent = `${number.format(closest[1])} µT`;
    const largest = Math.max(...result.depths[0].points.map((point) => point[1]));
    el("e-metric").textContent = `${number.format(largest)} mV/m`;
  }
  updateDrive();
  draw();
}

function setView(next) {
  view = next;
  for (const button of document.querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  el("profile-controls").hidden = view !== "profiles";
  el("time-controls").hidden = view !== "drive";
  el("reset-view").hidden = view !== "geometry";
  el("probe").textContent = "";
  canvas.setAttribute("aria-label", {
    geometry: "CW-FT-50 bobininin döndürülebilir sarım geometrisi",
    b: "y = 0 düzleminde manyetik akı yoğunluğu kesiti",
    e: "y = 0 düzleminde iletken ortamın elektrik alan kesiti",
    profiles: "Seçilen Elmer alan profili ve varsa ölçüm noktaları",
    drive: "Akım, manyetik akı yoğunluğu ve indüklenen elektrik alan için darbe ve sinüs karşılaştırması",
  }[view]);
  draw();
}

function draw() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.font = "12px Segoe UI, system-ui, sans-serif";
  plotArea = null;
  if (view === "geometry") {
    drawGeometry(width, height);
    el("caption").textContent = "Döndürmek için sürükleyin veya ok tuşlarını kullanın.";
  } else if (view === "drive") {
    const overlay = el("drive-plot").value;
    if (overlay !== "traces" && comparison) {
      const at = comparison.at(el("drive-phase").valueAsNumber / 1000);
      const ref = pulseBase.settings;
      const scale = overlay === "b" ? Math.abs(at.pulseI) / ref.current :
        Math.abs(at.pulseSlope) / (2 * Math.PI * ref.frequency * ref.current);
      const peakScale = overlay === "b" ? settings().current / ref.current :
        settings().current / (Math.min(comparison.timing.rise, comparison.timing.fall) * 2 * Math.PI * ref.frequency * ref.current);
      el("time-readout").textContent = `${number.format(at.time * 1000)} ms`;
      drawSection(width, height, overlay, pulseBase.section, scale, peakScale);
      el("caption").textContent = "Yaklaşık darbe kesiti · y = 0 mm · Renk ölçeği darbenin tepesine sabit" +
        (overlay === "e" ? " · İletken model ortamı" : "");
    } else {
      drawDrive(width, height);
      el("caption").textContent = "Büyüklükler Elmer referansından düşük frekans yaklaşımıyla ölçeklenir.";
    }
  } else if (!result) {
    ctx.fillStyle = "#b1c4d4";
    ctx.fillText("Bir Elmer çözümü veya örnek açın.", 22, 32);
    el("caption").textContent = "Elmer FEM";
  } else if (view === "profiles") {
    drawProfile(width, height);
    el("caption").textContent = "Elmer SaveLine · Ölçüm noktalarının birimi seçili profille aynı olmalı.";
  } else {
    drawSection(width, height, view);
    el("caption").textContent = view === "e" ?
      "Elmer VTU · y = 0 mm · İletken model ortamı · 20.000 S/m (ölçekli)" :
      "Elmer VTU · y = 0 mm · 1 mm örnekleme · Beyaz çizgi modeldeki ortam yüzeyi";
  }
}

function drawGeometry(width, height) {
  ctx.strokeStyle = "#263543";
  ctx.lineWidth = 0.55;
  for (let i = 15; i < Math.max(width, height); i += 25) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, height);
    ctx.moveTo(0, i);
    ctx.lineTo(width, i);
    ctx.stroke();
  }
  const factor = Math.min(width / 73, height / 63);
  const { yaw, pitch } = camera;
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const project = ([x, y, z]) => {
    const u = cy * x - sy * y;
    const v = sy * x + cy * y;
    return [width / 2 + factor * u, height / 2 - factor * (sp * v + cp * (z - 11.6)), cp * v - sp * z];
  };
  const lines = [];
  geometry.forEach((wire, index) => {
    const projected = wire.map(project);
    projected.forEach((point, i) => {
      const next = projected[(i + 1) % projected.length];
      lines.push({ point, next, index, depth: (point[2] + next[2]) / 2 });
    });
  });
  lines.sort((a, b) => a.depth - b.depth);
  ctx.lineWidth = 1.8;
  for (const { point, next, index, depth } of lines) {
    ctx.globalAlpha = Math.max(0.31, Math.min(1, 0.74 + depth / 77));
    ctx.strokeStyle = index ? "#f1ad6c" : "#6cddd3";
    ctx.beginPath();
    ctx.moveTo(point[0], point[1]);
    ctx.lineTo(next[0], next[1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#6cddd3";
  ctx.fillText("●  Derin sarım", 16, 23);
  ctx.fillStyle = "#f1ad6c";
  ctx.fillText("●  Sığ sarım", 16, 42);
}

function renderCat() {
  const scene = catView === "3d";
  el("cat-canvas").hidden = scene;
  for (const id of ["cat-scene-box", "scene-summary", "cat-coils"]) el(id).hidden = !scene;
  window.catScene?.render();
  if (!scene) drawCatModel(el("cat-canvas"), catModel, catView, el("cat-region").value);
  el("cat-placement-detail").textContent = CAT_PLACEMENTS[el("cat-placement").value];
  el("cat-caption").textContent = scene ? "Döndürmek için sürükleyin veya ok tuşlarını kullanın. Yakınlaştırma: + ve −" : `${CAT_VIEWS[catView][0].toLocaleUpperCase("tr")}${CAT_VIEWS[catView].slice(1)} görünüm · Vücut koordinatları · mm`;
  el("cat-canvas").setAttribute("aria-label", `Parametrik kedi modelinin ${CAT_VIEWS[catView]} görünümü`);
  for (const button of document.querySelectorAll("[data-cat-view]")) {
    button.setAttribute("aria-pressed", String(catView === button.dataset.catView));
  }
}

const catResize = new ResizeObserver(renderCat);
catResize.observe(el("cat-canvas"));
for (const button of document.querySelectorAll("[data-cat-view]")) {
  button.addEventListener("click", () => {
    catView = button.dataset.catView;
    renderCat();
  });
}
for (const id of ["cat-region", "cat-placement"]) el(id).addEventListener("change", renderCat);
el("cat-settings").addEventListener("submit", event => event.preventDefault());

function driveSettings() {
  return {
    kind: el("drive-kind").value,
    duty: el("pulse-duty").valueAsNumber,
    rise: el("pulse-rise").valueAsNumber,
    fall: el("pulse-fall").valueAsNumber,
  };
}

function setDrive(drive) {
  el("drive-kind").value = drive.kind;
  el("pulse-duty").value = drive.duty;
  el("pulse-rise").value = drive.rise;
  el("pulse-fall").value = drive.fall;
  el("drive-phase").value = 0;
  el("drive-plot").value = "traces";
  updateDrive();
}

function validDrive(drive) {
  return drive && ["sine", "unipolar", "bipolar"].includes(drive.kind) &&
    Number.isFinite(drive.duty) && drive.duty >= 0.1 && drive.duty <= 100 &&
    [drive.rise, drive.fall].every((value) => Number.isFinite(value) && value >= 0.001);
}

function updateDrive() {
  const drive = driveSettings();
  const pulse = drive.kind !== "sine";
  const inputs = ["pulse-duty", "pulse-rise", "pulse-fall"].map(el);
  inputs.forEach((input) => { input.disabled = !pulse; });
  el("pulse-fields").hidden = !pulse;
  el("compare-pulse").hidden = !pulse;
  el("pulse-summary").hidden = !pulse;
  el("freq-label").textContent = pulse ? "Tekrar frekansı" : "Frekans";
  el("solve").classList.toggle("secondary", pulse);
  if (!running.id && !el("solve").disabled) {
    el("solve").textContent = pulse ? "Elmer’de sinüs referansı çöz" : "▶ Elmer ile çöz";
  }
  comparison = undefined;
  pulseBase = undefined;
  el("compare-pulse").disabled = false;
  el("export-pulse").disabled = true;
  for (const id of ["pulse-b", "pulse-e", "pulse-ratio", "pulse-b-ref", "pulse-e-ref", "pulse-edge",
    "pulse-source", "pulse-warning", "pulse-timing"]) el(id).textContent = "";
  if (!pulse) {
    if (view === "drive") setView("geometry");
    return;
  }
  for (const id of ["pulse-b", "pulse-e", "pulse-ratio"]) el(id).textContent = "—";
  const target = settings();
  let warning = "";
  if (!validSettings(target) || !validDrive(drive)) {
    warning = "Frekansı, akımı ve darbe sürelerini geçerli aralıklarda girin.";
  } else {
    const time = pulseTimings(drive, target.frequency);
    el("pulse-timing").textContent = `Periyot ${number.format(time.period * 1000)} ms · Bir darbe ${number.format(time.on * 1000)} ms${drive.kind === "bipolar" ? " · Doluluk yarım periyot başına" : ""}`;
    if (time.rise + time.fall > time.on * (1 + 1e-12)) {
      warning = "Yükselme ve düşme sürelerinin toplamı darbe süresini aşamaz.";
    } else {
      const base = result?.settings.connection === target.connection ? result :
        reference?.settings.connection === target.connection ? reference : null;
      if (base) showComparison(drive, target, base);
      else warning = "Bu sarım bağlantısı için önce Elmer’de sinüs referansı çözün.";
    }
  }
  if (warning) el("pulse-warning").textContent = warning;
  if (view === "drive") draw();
}

function showComparison(drive, target, base) {
  pulseBase = base;
  const b = base.axis.reduce((a, p) => Math.abs(a[0] - 12) < Math.abs(p[0] - 12) ? a : p)[1];
  const e = Math.max(...base.depths[0].points.map((point) => point[1]));
  comparison = pulseComparison(drive, target, { b, e, ...base.settings });
  const { peakB, peakE, sinePeakE, edgeHz, ratioE } = comparison;
  el("pulse-b").textContent = `${number.format(peakB)} µT`;
  el("pulse-e").textContent = `${number.format(peakE)} mV/m`;
  el("pulse-ratio").textContent = `${number.format(ratioE)}×`;
  el("pulse-b-ref").textContent = `z = 12 mm · Sinüs tepesi ${number.format(peakB)} µT`;
  el("pulse-e-ref").textContent = `0,5 mm derinlik · Sinüs tepesi ${number.format(sinePeakE)} mV/m`;
  el("pulse-edge").textContent = `Kenar için 1/(2t) ≈ ${number.format(edgeHz)} Hz`;
  el("pulse-source").textContent = `Elmer referansı ${number.format(base.settings.frequency)} Hz, ${number.format(base.settings.current)} A, ${base.settings.connection} bağlantısı. Yaklaşım |B| ∝ |I| ve |E| ∝ |dI/dt|; geçici FEM çözümü değildir.`;
  el("pulse-warning").textContent = edgeHz > Number(el("frequency").max)
    ? "Kenarın karakteristik frekansı 10 kHz’i aşıyor. Bu tahmin frekans sınırı dışında bileşenler içeriyor."
    : "Darbe harmonikleri ve frekansa bağlı malzeme etkileri bu yaklaşıma dahil edilmez.";
  el("export-pulse").disabled = false;
}

function drawDrive(width, height) {
  const { rows, timing, at } = comparison || {};
  if (!rows) {
    el("time-readout").textContent = "";
    ctx.fillStyle = "#b1c4d4";
    ctx.fillText("Geçerli bir darbe ve aynı bağlantıya ait Elmer referansı seçin.", 15, 31);
    return;
  }
  const left = 68, right = width - 16, bottom = 38, gap = 26, top = 27;
  const band = (height - top - bottom - gap * 2) / 3;
  const fraction = el("drive-phase").valueAsNumber / 1000;
  const px = (time) => left + (right - left) * time / timing.period;
  const selected = at(fraction);
  el("time-readout").textContent = `${number.format(selected.time * 1000)} ms`;
  const charts = [
    ["Akım (A)", "pulseI", "sineI", Math.max(...rows.map(row => Math.abs(row.sineI))), true],
    ["|B| (µT)", "pulseB", "sineB", comparison.peakB, false],
    ["|E| (mV/m)", "pulseE", "sineE", Math.max(comparison.peakE, comparison.sinePeakE), false],
  ];
  charts.forEach(([label, key, sineKey, max, signed], index) => {
    const y = top + index * (band + gap);
    const min = signed ? -max : 0;
    const py = (value) => y + band - band * (value - min) / (max - min || 1);
    ctx.fillStyle = "#b3c4d3";
    ctx.fillText(label, left, y - 6);
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    for (const amount of signed ? [min, 0, max] : [0, max / 2, max]) {
      ctx.fillText(number.format(amount), left - 7, py(amount) + 4);
      ctx.strokeStyle = "#324452";
      ctx.beginPath();
      ctx.moveTo(left, py(amount));
      ctx.lineTo(right, py(amount));
      ctx.stroke();
    }
    ctx.textAlign = "left";
    for (const [name, color, dashes] of [[sineKey, "#9fb1c4", [4, 4]], [key, "#7be6d2", []]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.65;
      ctx.setLineDash(dashes);
      ctx.beginPath();
      rows.forEach((row, i) => i ? ctx.lineTo(px(row.time), py(row[name])) : ctx.moveTo(px(row.time), py(row[name])));
      ctx.stroke();
    }
    ctx.strokeStyle = "#f8b57a";
    ctx.beginPath();
    ctx.moveTo(px(selected.time), y);
    ctx.lineTo(px(selected.time), y + band);
    ctx.stroke();
    ctx.fillStyle = "#f8b57a";
    ctx.beginPath();
    ctx.arc(px(selected.time), py(selected[key]), 3, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.textAlign = "center";
  ctx.fillStyle = "#b3c4d3";
  for (let i = 0; i <= 4; i++) ctx.fillText(number.format(i * timing.period * 250), px(timing.period * i / 4), height - 22);
  ctx.fillText("zaman (ms)", (left + right) / 2, height - 7);
  ctx.textAlign = "right";
  ctx.fillText("━ Darbe     ┄ Sinüs", right, 13);
}

const palette = [[19, 24, 48], [56, 59, 110], [34, 116, 137], [61, 175, 155], [246, 219, 116]];
const coilMediumSurface = -2;
function heatColor(fraction) {
  const value = Math.max(0, Math.min(1, fraction)) * (palette.length - 1);
  const lower = Math.min(Math.floor(value), palette.length - 2);
  return palette[lower].map((channel, i) => Math.round(channel + (value - lower) * (palette[lower + 1][i] - channel)));
}

function drawSection(width, height, key, section = result.section, scale = 1, peakScale = 1) {
  const { x, z, columns, rows, step } = section;
  // Previous project files can contain E samples above the CW-FT-50 conducting block.
  const samples = key === "e" ? section.e.map((value, index) =>
    z + Math.floor(index / columns) * step <= coilMediumSurface ? value : null) : section.b;
  const values = samples.map(value => value === null ? null : value * scale);
  const unit = key === "b" ? "µT" : "mV/m";
  const limit = Math.max(...samples) * peakScale || 1;
  const factor = Math.min((width - 104) / columns, (height - 66) / rows);
  const left = (width - columns * factor - 28) / 2;
  const top = (height - rows * factor - 22) / 2;
  const w = columns * factor;
  const h = rows * factor;
  const raster = document.createElement("canvas");
  raster.width = columns;
  raster.height = rows;
  const rasterCtx = raster.getContext("2d");
  const pixels = rasterCtx.createImageData(columns, rows);
  values.forEach((value, index) => {
    if (value === null) return;
    const column = index % columns;
    const row = Math.floor(index / columns);
    pixels.data.set([...heatColor(value / limit), 255], 4 * ((rows - 1 - row) * columns + column));
  });
  rasterCtx.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(raster, left, top, w, h);
  ctx.strokeStyle = "#d5e0e8";
  ctx.setLineDash([4, 4]);
  const surfaceY = top + (rows - 0.5 - (coilMediumSurface - z) / step) * factor;
  ctx.beginPath();
  ctx.moveTo(left, surfaceY);
  ctx.lineTo(left + w, surfaceY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#aec1d2";
  ctx.textAlign = "center";
  for (const mm of [-40, -20, 0, 20, 40]) {
    ctx.fillText(mm, left + ((mm - x) / step + 0.5) * factor, top + h + 16);
  }
  ctx.fillText("x (mm)", left + w / 2, top + h + 31);
  ctx.textAlign = "right";
  for (const mm of [-30, -15, 0, 15, 30, 45]) {
    ctx.fillText(mm, left - 6, top + (rows - 0.5 - (mm - z) / step) * factor + 4);
  }
  ctx.fillText("z (mm)", left - 4, top - 5);
  ctx.textAlign = "left";
  const barX = left + w + 15;
  for (let i = 0; i < h; i++) {
    ctx.fillStyle = `rgb(${heatColor(1 - i / h).join(",")})`;
    ctx.fillRect(barX, top + i, 9, 1);
  }
  ctx.fillStyle = "#aec1d2";
  ctx.fillText(number.format(limit), barX + 12, top + 10);
  ctx.fillText(unit, barX, top + h + 15);
  ctx.fillText("0", barX + 12, top + h);
  plotArea = { left, top, factor, unit, section, values };
}

function selectedProfile() {
  const key = el("profile").value;
  return key === "axis" ? result.axis : result.depths.find((item) => String(item.depth) === key).points;
}

function drawProfile(width, height) {
  const key = el("profile").value;
  const samples = selectedProfile();
  const measured = measurements[key] || [];
  const combined = [...samples, ...measured];
  const left = 70, top = 25, w = width - 90, h = height - 75;
  const xmin = Math.min(...combined.map(([x]) => x));
  const xmax = Math.max(...combined.map(([x]) => x));
  const ymax = (Math.max(...combined.map(([, y]) => y)) || 1) * 1.08;
  const px = (x) => left + ((x - xmin) / (xmax - xmin || 1)) * w;
  const py = (y) => top + h - y / ymax * h;
  ctx.fillStyle = "#aec1d2";
  ctx.textAlign = "right";
  ctx.strokeStyle = "#334350";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = ymax * i / 4;
    ctx.fillText(number.format(y), left - 8, py(y) + 4);
    ctx.beginPath();
    ctx.moveTo(left, py(y));
    ctx.lineTo(left + w, py(y));
    ctx.stroke();
  }
  ctx.textAlign = "center";
  for (let i = 0; i <= 4; i++) {
    const x = xmin + (xmax - xmin) * i / 4;
    ctx.fillText(number.format(x), px(x), top + h + 18);
  }
  ctx.fillText(key === "axis" ? "z (mm)" : "x (mm)", left + w / 2, top + h + 34);
  ctx.textAlign = "left";
  ctx.fillText(key === "axis" ? "|B| (µT)" : "|E| (mV/m)", 12, 13);
  ctx.strokeStyle = "#79ded0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  samples.forEach(([x, y], i) => i ? ctx.lineTo(px(x), py(y)) : ctx.moveTo(px(x), py(y)));
  ctx.stroke();
  ctx.fillStyle = "#f1ad6c";
  for (const [x, y] of measured) {
    ctx.beginPath();
    ctx.arc(px(x), py(y), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (measured.length) ctx.fillText("●  Ölçüm", Math.max(left, width - 73), 17);
  ctx.fillStyle = "#79ded0";
  ctx.fillText("━  Elmer", Math.max(left, width - 150), 17);
}

function mouseProbe(event) {
  if (!plotArea) return;
  const { offsetX, offsetY } = event;
  const { left, top, factor, unit, section, values } = plotArea;
  const { columns, rows, step, x, z } = section;
  const c = Math.floor((offsetX - left) / factor);
  const r = rows - 1 - Math.floor((offsetY - top) / factor);
  const value = values[r * columns + c];
  el("probe").textContent = c >= 0 && c < columns && r >= 0 && r < rows && value != null
    ? `x: ${x + c * step} mm · z: ${z + r * step} mm · ${number.format(value)} ${unit}` : "";
}

canvas.addEventListener("pointerdown", (event) => {
  if (view !== "geometry") return;
  canvas.setPointerCapture(event.pointerId);
  drag = [event.clientX, event.clientY];
});
canvas.addEventListener("pointermove", (event) => {
  if (drag && view === "geometry") {
    camera.yaw += (event.clientX - drag[0]) * 0.012;
    camera.pitch += (event.clientY - drag[1]) * 0.012;
    drag = [event.clientX, event.clientY];
    draw();
  } else {
    mouseProbe(event);
  }
});
canvas.addEventListener("lostpointercapture", () => { drag = null; });
canvas.addEventListener("pointerleave", () => { el("probe").textContent = ""; });
canvas.addEventListener("keydown", (event) => {
  if (view !== "geometry") return;
  const delta = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[event.key];
  if (!delta) return;
  event.preventDefault();
  camera.yaw += delta[0];
  camera.pitch += delta[1];
  draw();
});
el("reset-view").addEventListener("click", () => {
  Object.assign(camera, { yaw: -0.65, pitch: 0.58 });
  draw();
});
new ResizeObserver(draw).observe(canvas);
for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => setView(button.dataset.view));
}
el("profile").addEventListener("change", draw);

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el("measurement").addEventListener("click", () => el("measurement-file").click());
el("measurement-file").addEventListener("change", async ({ target }) => {
  const file = target.files[0];
  const profile = el("profile").value;
  target.value = "";
  if (!file) return;
  try {
    if (file.size > 262144) throw Error("Ölçüm dosyası 256 KB sınırını aşıyor.");
    const [header, ...rows] = (await file.text()).trim().split(/\r?\n/);
    if (header.replace(/^\uFEFF/, "").trim() !== "position_mm,value") {
      throw Error("CSV başlığı position_mm,value olmalıdır.");
    }
    const points = rows.filter((line) => line.trim()).map((line) => line.split(",").map((value) => value.trim() ? Number(value) : NaN));
    if (!points.length || !validPoints(points, 3000)) throw Error("Ölçüm satırları iki sayı içermelidir. Ondalık için nokta kullanın.");
    measurements[profile] = points.sort((a, b) => a[0] - b[0]);
    notice(`${points.length} ölçüm noktası eklendi.`);
    draw();
  } catch (error) {
    notice(error.message, true);
  }
});

function validPoints(points, max = 200) {
  return Array.isArray(points) && points.length > 0 && points.length <= max &&
    points.every((item) => Array.isArray(item) && item.length === 2 && item.every(Number.isFinite) && item[1] >= 0);
}

function validResult(data) {
  if (!data || !validSettings(data.settings) || typeof data.label !== "string" || !validPoints(data.axis) ||
      !Array.isArray(data.depths) || data.depths.length !== depths.length ||
      !data.depths.every((item, i) => item?.depth === depths[i] && validPoints(item.points))) return false;
  const section = data.section;
  return section?.columns === 97 && section.rows === 81 && section.x === -48 && section.z === -35 &&
    section.step === 1 && ["b", "e"].every((key) => Array.isArray(section[key]) &&
      section[key].length === section.rows * section.columns &&
      section[key].every((value) => value === null || Number.isFinite(value) && value >= 0));
}

function validProject(data) {
  if (data?.model === CAT_MODEL) {
    return data.version === 3 && typeof data.name === "string" && data.name.trim() && data.name.length <= 80 &&
      (data.fit === undefined || (Number.isFinite(data.fit?.length) && data.fit.length >= 150 && data.fit.length <= 600 &&
        Number.isFinite(data.fit.height) && data.fit.height >= 60 && data.fit.height <= 300 &&
        (data.fit.width === undefined || (Number.isFinite(data.fit.width) && data.fit.width >= 50 && data.fit.width <= 300)) &&
        (data.fit.coil === undefined || ["reference", "ring-200"].includes(data.fit.coil)))) &&
      (data.drive === undefined || catDriveValid(data.drive)) &&
      (data.coils === undefined || validCoils(data.coils)) &&
      validLower(data.lower) && (data.compare === undefined || validComparison(data.compare)) &&
      typeof data.placement === "string" && typeof data.view === "string" &&
      Object.hasOwn(CAT_PLACEMENTS, data.placement) && Object.hasOwn(CAT_VIEWS, data.view) &&
      Array.from(el("cat-region").options).some(option => option.value === data.region);
  }
  return data && [1, 2].includes(data.version) && data.model === "CW-FT-50" &&
    validSettings(data.settings) && validResult(data.result) && data.measurements &&
    typeof data.measurements === "object" && !Array.isArray(data.measurements) &&
    Object.entries(data.measurements).every(([key, value]) => profiles.includes(key) && validPoints(value, 3000)) &&
    (data.version === 1 || (typeof data.name === "string" && data.name.trim() && data.name.length <= 80 &&
      validDrive(data.drive)));
}

function activateProject(data, fileName, remember = true) {
  projectName = data.name || fileName?.replace(/(?:\.pemf)?\.json$/i, "").slice(0, 80) || "CW-FT-50 Torus";
  if (data.model === CAT_MODEL) {
    activeWorkspace = "cat";
    catView = data.view;
    el("cat-title").textContent = projectName;
    el("cat-region").value = data.region;
    el("cat-placement").value = data.placement;
    resetCatPhoto(data.fit, data.drive);
    window.catScene?.load(data.coils, data.compare, data.lower);
    setPage("work");
    if (remember) rememberProject(data, fileName);
    notice("Kedi projesi açıldı.");
    return;
  }
  activeWorkspace = "coil";
  el("work-title").textContent = projectName;
  measurements = data.measurements;
  setSettings(data.settings);
  setDrive(data.drive || { ...DEFAULT_PULSE, kind: "sine" });
  setResult(data.result);
  setPage("work");
  setView(el("drive-kind").value === "sine" ? "geometry" : "drive");
  el("log-box").hidden = true;
  notice("Proje açıldı.");
}

function listRecent() {
  el("recent-empty").hidden = recent.length > 0;
  el("recent-list").replaceChildren(...recent.map((item) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const name = document.createElement("strong");
    name.textContent = item.name;
    const detail = document.createElement("small");
    detail.textContent = item.fileName;
    button.append(name, detail);
    button.addEventListener("click", () => {
      if (!el("solve").disabled) activateProject(item.data, item.fileName);
    });
    li.append(button);
    return li;
  }));
}

function rememberProject(data, fileName = "CW-FT-50.pemf.json") {
  recent = [{ name: projectName, fileName, data }, ...recent.filter(item => item.fileName !== fileName)].slice(0, 4);
  try {
    localStorage.setItem("pemf-recent-v2", JSON.stringify(recent));
  } catch {
    // The list remains available for this session if browser storage is full or disabled.
  }
  listRecent();
}

function closeMenu() {
  el("file-actions").hidden = true;
  el("file-menu").setAttribute("aria-expanded", "false");
}

function saveProject() {
  closeMenu();
  if (activeWorkspace === "cat") {
    if (!catModel) return;
    const drive = savedCatDrive();
    if (!catDriveValid(drive)) {
      setPage("work");
      el("cat-drive-settings").scrollIntoView({ block: "nearest" });
      notice("Frekans ve darbe ayarlarını kontrol edin.", true);
      return;
    }
    const fileName = projectFileName("kedi-sfenks");
    const data = {
      version: 3, model: CAT_MODEL, name: projectName, placement: el("cat-placement").value,
      view: catView, region: el("cat-region").value, drive,
    };
    if (window.catScene) {
      ({ coils: data.coils, lower: data.lower } = window.catScene.state());
      const compare = window.catScene.compared();
      if (compare) data.compare = compare;
    }
    const fit = fittedCat();
    if (fit) data.fit = fit;
    download(fileName, JSON.stringify(data, null, 2), "application/json");
    rememberProject(data, fileName);
    notice("Kedi projesi kaydedildi.");
    return;
  }
  if (!result || !validSettings(settings())) {
    setPage("work");
    el("setup-form").reportValidity();
    return;
  }
  const drive = driveSettings();
  if (drive.kind !== "sine" && !validDrive(drive)) {
    setPage("work");
    el("setup-form").reportValidity();
    return;
  }
  const data = {
    version: 2, name: projectName, model: "CW-FT-50", settings: settings(),
    drive: validDrive(drive) ? drive : { ...DEFAULT_PULSE, kind: "sine" },
    result, measurements,
  };
  download(projectFileName("CW-FT-50"), JSON.stringify(data, null, 2), "application/json");
  notice("Proje dosyası kaydedildi.");
}

function projectFileName(fallback) {
  return (projectName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/, "") || fallback) + ".pemf.json";
}

function openProjectPicker() {
  closeMenu();
  if (!el("solve").disabled) el("project-file").click();
}

async function readProject(file) {
  if (!file || el("solve").disabled) return;
  try {
    if (file.size > 2000000) throw Error("Proje dosyası 2 MB sınırını aşıyor.");
    const data = JSON.parse(await file.text());
    if (!validProject(data)) throw Error("Geçerli bir PEMF proje dosyası seçin.");
    if (!el("solve").disabled) activateProject(data, file.name);
  } catch (error) {
    notice(error.message, true);
  }
}

el("file-menu").addEventListener("click", () => {
  if (!el("file-actions").hidden) closeMenu();
  else {
    el("file-actions").hidden = false;
    el("file-menu").setAttribute("aria-expanded", "true");
    el("menu-new").focus();
  }
});
document.addEventListener("click", (event) => {
  if (!el("file-menu").parentElement.contains(event.target)) closeMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !el("file-actions").hidden) {
    closeMenu();
    el("file-menu").focus();
  }
  const key = event.key.toLowerCase();
  if (el("save-dialog").open) return;
  if ((event.ctrlKey || event.metaKey) && key === "s") {
    event.preventDefault();
    if (event.shiftKey) el("save-as").click();
    else saveProject();
  } else if (event.altKey && key === "o") {
    event.preventDefault();
    openProjectPicker();
  } else if (event.altKey && key === "n") {
    event.preventDefault();
    el("menu-new").click();
  }
});
for (const id of ["open", "hero-open", "recent-open"]) el(id).addEventListener("click", openProjectPicker);
for (const id of ["save", "quick-save", "save-cat"]) el(id).addEventListener("click", saveProject);
el("save-as").addEventListener("click", () => {
  closeMenu();
  if (activeWorkspace === "cat" ? !catModel : !result) return;
  el("save-name").value = projectName;
  el("save-dialog").showModal();
  el("save-name").select();
});
el("save-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = el("save-name").value.trim();
  if (!name) return;
  projectName = name;
  el(activeWorkspace === "cat" ? "cat-title" : "work-title").textContent = projectName;
  if (activeWorkspace === "cat") el("cat-results-project").textContent = projectName;
  el("save-dialog").close();
  saveProject();
});
el("cancel-save").addEventListener("click", () => el("save-dialog").close());
for (const id of ["nav-home", "brand-home"]) el(id).addEventListener("click", () => setPage("home"));
el("nav-work").addEventListener("click", () => setPage("work"));
el("nav-results").addEventListener("click", openResults);
el("nav-play").addEventListener("click", () => setPage("play"));
for (const id of ["hero-new", "menu-new"]) el(id).addEventListener("click", () => {
  closeMenu();
  setPage("home");
  el("project-name").focus();
});
el("menu-recent").addEventListener("click", () => {
  closeMenu();
  setPage("home");
  el("recent-projects").focus();
});
el("new-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!catModel || el("solve").disabled) return;
  const name = el("project-name").value.trim();
  if (!name) return;
  const placement = new FormData(event.currentTarget).get("template");
  activateProject({
    name, model: CAT_MODEL, placement, view: "3d", region: "",
  }, undefined, false);
  notice("");
});
el("project-file").addEventListener("change", ({ target }) => {
  const file = target.files[0];
  target.value = "";
  readProject(file);
});
document.addEventListener("dragover", (event) => {
  if (event.dataTransfer.types.includes("Files")) event.preventDefault();
});
document.addEventListener("drop", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  readProject(event.dataTransfer.files[0]);
});
el("export").addEventListener("click", () => {
  if (!result) return;
  const rows = ["profile,position_mm,elmer,measurement,unit"];
  for (const key of profiles) {
    const unit = key === "axis" ? "uT" : "mV/m";
    const label = key === "axis" ? "B_axis_z" : `E_x_depth_${key}_mm`;
    const values = key === "axis" ? result.axis : result.depths.find((item) => String(item.depth) === key).points;
    for (const [p, v] of values) rows.push(`${label},${p},${v},,${unit}`);
    for (const [p, v] of measurements[key] || []) rows.push(`${label},${p},,${v},${unit}`);
  }
  download("CW-FT-50-profiller.csv", rows.join("\n") + "\n", "text/csv;charset=utf-8");
});
el("menu-export").addEventListener("click", () => {
  closeMenu();
  if (activeWorkspace === "cat") {
    el("cat-export-csv").click();
    return;
  }
  el(view === "drive" && comparison ? "export-pulse" : "export").click();
});
el("export-pulse").addEventListener("click", () => {
  if (!comparison) return;
  const rows = ["time_ms,pulse_A,sine_A,pulse_dI_dt_A_s,sine_dI_dt_A_s,pulse_B_uT,sine_B_uT,pulse_E_mV_m,sine_E_mV_m"];
  for (const p of comparison.rows) rows.push([
    p.time * 1000, p.pulseI, p.sineI, p.pulseSlope, p.sineSlope, p.pulseB, p.sineB, p.pulseE, p.sineE,
  ].join(","));
  download("CW-FT-50-darbe-karsilastirmasi.csv", rows.join("\n") + "\n", "text/csv;charset=utf-8");
});
for (const id of ["frequency", "current", "connection", "pulse-duty", "pulse-rise", "pulse-fall"]) {
  el(id).addEventListener("input", updateDrive);
}
el("drive-kind").addEventListener("change", () => {
  updateDrive();
  if (el("drive-kind").value !== "sine") setView("drive");
});
el("compare-pulse").addEventListener("click", () => {
  setView("drive");
  el("plot").focus();
});
el("drive-phase").addEventListener("input", draw);
el("drive-plot").addEventListener("change", draw);

el("load-example").addEventListener("click", () => {
  if (!reference || running.id) return;
  setSettings(reference.settings);
  setDrive({ ...DEFAULT_PULSE, kind: "sine" });
  setResult(reference);
  el("log-box").hidden = true;
  setView("b");
  notice("Arşivlenmiş 100 Hz çözümü yüklendi.");
});

function setBusy(busy) {
  for (const id of ["solve", "open", "load-example", "frequency", "current", "connection", "drive-kind", "create"]) {
    el(id).disabled = busy;
  }
  el("solve").textContent = busy ? "Elmer çalışıyor…" : "▶ Elmer ile çöz";
  if (!busy) updateDrive();
}

el("setup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (running.id || !el("frequency").reportValidity() || !el("current").reportValidity()) return;
  const request = settings();
  el("log-box").hidden = true;
  setBusy(true);
  notice("Elmer hazırlanıyor.");
  try {
    const { id } = await api("api/runs", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
    });
    running.id = id;
    await poll(id);
  } catch (error) {
    notice(error.message, true);
  } finally {
    running.id = null;
    setBusy(false);
  }
});

async function poll(id) {
  const base = `api/runs/${id}`;
  el("download-log").href = base + "/log";
  for (;;) {
    const job = await api(base);
    if (job.log) {
      el("log-box").hidden = false;
      el("log").textContent = job.log;
    }
    notice(job.message, job.state === "failed");
    if (job.state === "complete") {
      const data = await api(base + "/result");
      setResult(data);
      setView("b");
      if (data.warnings?.length) notice("Çözüm tamamlandı. Yakınsama uyarıları için Elmer günlüğünü inceleyin.", true);
      return;
    }
    if (job.state === "failed") return;
    await new Promise((resolve) => setTimeout(resolve, 1800));
  }
}

async function initialize() {
  el("save").disabled = true;
  el("menu-export").disabled = true;
  el("export").disabled = true;
  el("load-example").disabled = true;
  el("create").disabled = true;
  try {
    const stored = JSON.parse(localStorage.getItem("pemf-recent-v2") || "[]");
    recent = Array.isArray(stored) ? stored.filter(item => item?.data?.model === CAT_MODEL &&
      typeof item.name === "string" && typeof item.fileName === "string" && validProject(item.data)).slice(0, 4) : [];
  } catch {
    recent = [];
  }
  listRecent();
  api("api/status").then(({ solver, web, shared }) => {
    webVersion = Boolean(web);
    sharedServer = Boolean(shared);
    document.body.classList.toggle("shared", sharedServer);
    if (sharedServer) readInvite();
    document.body.classList.toggle("web", webVersion);
    updateFit();
    el("solver").textContent = webVersion ? "Web sürümü" : sharedServer ? (solver ? "Ortak Elmer sunucusu" : "Elmer şu anda kapalı") : solver ? "Elmer FEM hazır" : "ElmerSolver bulunamadı";
    el("solver").classList.toggle("ready", solver);
  }).catch(() => { el("solver").textContent = "Yerel çözücü kontrol edilemedi"; });
  api("api/cat-model").then((model) => {
    catModel = model;
    renderCat();
    updateFit();
    el("save").disabled = false;
    el("create").disabled = false;
  }).catch(error => notice(error.message, true));
  Promise.all([api("api/reference"), api("api/geometry")]).then(([example, model]) => {
    reference = example;
    geometry = model;
    if (activeWorkspace !== "coil") setResult(reference);
    else draw();
    el("load-example").disabled = false;
  }).catch(() => {});
}

document.addEventListener("DOMContentLoaded", initialize, { once: true });
