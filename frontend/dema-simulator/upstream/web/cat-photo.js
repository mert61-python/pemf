"use strict";

const photo = el("photo-canvas");
const topPhoto = el("top-photo-canvas");
const fieldCanvas = el("cat-field-map");
const catWaveCanvas = el("cat-wave-plot");
const resultWaveCanvas = el("cat-result-wave");
const markNames = ["Omuz ucu", "Sağrı ucu", "Sırt seviyesi", "Karın seviyesi"];
const topMarkNames = ["Omuz ucu", "Sağrı ucu", "Gövdenin sol kenarı", "Gövdenin sağ kenarı"];
const photoLength = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const defaultCatDrive = { ...DEFAULT_PULSE, kind: "sine", frequency: 100, current: 1 };
const standardCatHeightRatio = 144 / 300;
const catDriveInputs = { kind: "cat-wave", frequency: "cat-frequency", current: "cat-current", duty: "cat-duty", rise: "cat-rise", fall: "cat-fall" };
let catImage;
let photoBox;
let catMarks = [];
let markCursor = [0.5, 0.5];
let calibratedHeightRatio;
let catField;
let catFieldBusy = false;
let catRunProblem = "";
let photoSelection = 0;
let topSelection = 0;
let topImage;
let topBox;
let topMarks = [];
let topCursor = [0.5, 0.5];
let calibratedWidthRatio;

function photoRatio(image, marks) {
  const span = (a, b) => Math.hypot((a[0] - b[0]) * image.width, (a[1] - b[1]) * image.height);
  return span(marks[2], marks[3]) / span(marks[0], marks[1]);
}

function getCatDrive() {
  return Object.fromEntries(Object.entries(catDriveInputs).map(([key, id]) => [
    key, key === "kind" ? el(id).value : el(id).valueAsNumber,
  ]));
}

function catDriveValid(drive) {
  if (!drive || !Number.isFinite(drive.frequency) || drive.frequency < 1 || drive.frequency > 10000) return false;
  if (isBridgeDrive(drive)) return Number.isFinite(drive.voltage) && drive.voltage >= 12 && drive.voltage <= 36;
  if (!validDrive(drive) || !Number.isFinite(drive.current) || drive.current < 0.01 || drive.current > 10) return false;
  if (drive.kind === "sine") return true;
  const { rise, fall, on } = pulseTimings(drive, drive.frequency);
  return rise + fall <= on * (1 + 1e-12);
}

function savedCatDrive() {
  const drive = getCatDrive();
  if (isBridgeDrive(drive)) {
    return { kind: drive.kind, frequency: drive.frequency, voltage: el("cat-bridge-voltage").valueAsNumber };
  }
  if (drive.kind === "sine") {
    return { ...defaultCatDrive, frequency: drive.frequency, current: drive.current };
  }
  return drive;
}

function catSignal(drive) {
  if (isBridgeDrive(drive)) return bridgeSignal(drive);
  if (drive.kind === "sine") {
    return { peak: drive.current, peakPhase: 0.25, edges: [], currentAt: phase => drive.current * Math.sin(2 * Math.PI * phase) };
  }
  const timing = pulseTimings(drive, drive.frequency);
  const { rise, on, fall, period, slot } = timing;
  const bipolar = drive.kind === "bipolar";
  const edges = (bipolar ? [0, slot] : [0]).flatMap(start =>
    [start, start + rise, start + on - fall, start + on].map(time => time / period));
  return {
    peak: drive.current,
    peakPhase: (rise + on - fall) / (2 * period),
    edges,
    currentAt: phase => pulseSample(phase * period, timing, bipolar, drive.current).i,
  };
}

function showCatPeak() {
  const drive = savedCatDrive();
  if (catDriveValid(drive)) el("cat-field-phase").value = catSignal(drive).peakPhase;
  drawCatResultTime();
}

function setCatDrive(drive) {
  for (const [key, id] of Object.entries(catDriveInputs)) el(id).value = drive[key] ?? defaultCatDrive[key];
  el("cat-bridge-voltage").value = drive.voltage ?? DEFAULT_BRIDGE_VOLTAGE;
  el("cat-field-phase").value = catSignal(drive).peakPhase;
}

function updateCatDrive() {
  const drive = savedCatDrive();
  const bridge = isBridgeDrive(drive);
  const pulse = !bridge && drive.kind !== "sine";
  el("cat-current-field").hidden = bridge;
  el("cat-current").disabled = bridge;
  el("cat-bridge-field").hidden = !bridge;
  el("cat-bridge-voltage").disabled = !bridge;
  el("cat-bridge-note").hidden = !bridge;
  el("cat-bridge-legend").hidden = !bridge;
  el("cat-result-bridge-legend").hidden = !bridge;
  el("cat-result-supply-row").hidden = !bridge;
  el("cat-result-load-row").hidden = !bridge;
  el("cat-pulse-controls").hidden = !pulse;
  for (const id of ["cat-duty", "cat-rise", "cat-fall"]) el(id).disabled = !pulse;
  let message = "Frekans 1–10.000 Hz.";
  if (!catDriveValid(drive)) {
    if (bridge) message += " Besleme gerilimi 12–36 V.";
    if (pulse) message = "Sürüşü kontrol edin. İki kenarın toplamı darbe süresini aşamaz.";
  } else if (bridge) {
    const signal = bridgeSignal(drive);
    message = `Periyot ${number.format(1000 / drive.frequency)} ms · Köprü ±${number.format(signal.voltagePeak)} V · Tepe akımı ${number.format(signal.peak)} A`;
  } else if (pulse) {
    const timing = pulseTimings(drive, drive.frequency);
    message = `Periyot ${number.format(timing.period * 1000)} ms · Darbe ${number.format(timing.on * 1000)} ms`;
    if (drive.kind === "bipolar") message += " · Doluluk yarım periyot başına";
  } else {
    message += ` Periyot ${number.format(1000 / drive.frequency)} ms.`;
  }
  el("cat-drive-message").textContent = message;
  drawCatWave();
  return catDriveValid(drive);
}

function drawCatWave(target = catWaveCanvas) {
  const { width, height } = target.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  target.width = Math.round(width * dpr);
  target.height = Math.round(height * dpr);
  const context = target.getContext("2d");
  context.scale(dpr, dpr);
  const drive = savedCatDrive();
  if (!catDriveValid(drive)) return;
  const signal = catSignal(drive);
  const px = phase => 12 + phase * (width - 24);
  const py = fraction => height / 2 - fraction * (height / 2 - 14);
  context.strokeStyle = "#405361";
  context.beginPath();
  context.moveTo(px(0), py(0));
  context.lineTo(px(1), py(0));
  context.stroke();
  if (signal.voltageAt) {
    const boundaries = [0, ...signal.edges, 1];
    context.strokeStyle = "#ffb47a";
    context.beginPath();
    boundaries.slice(1).forEach((right, index) => {
      const left = boundaries[index];
      const y = py(signal.voltageAt((left + right) / 2) / signal.voltagePeak);
      if (index) context.lineTo(px(left), y);
      else context.moveTo(px(left), y);
      context.lineTo(px(right), y);
    });
    context.stroke();
  }
  target.setAttribute("aria-label", signal.voltageAt ? "Bir periyotta köprü gerilimi ve bobin akımı" : "Bir periyotta bobin akımı ve seçili zaman");
  const samples = Array.from({ length: 201 }, (_, i) => i / 200).concat(signal.edges).sort((a, b) => a - b);
  context.strokeStyle = "#79ded0";
  context.lineWidth = 2;
  context.beginPath();
  samples.forEach((phase, i) => {
    const y = py(signal.currentAt(phase) / signal.peak);
    if (i) context.lineTo(px(phase), y);
    else context.moveTo(px(phase), y);
  });
  context.stroke();
  const phase = el("cat-field-phase").valueAsNumber;
  context.fillStyle = "#ffb47a";
  context.beginPath();
  context.arc(px(phase), py(signal.currentAt(phase) / signal.peak), 3.5, 0, 2 * Math.PI);
  context.fill();
}

function fittedCat() {
  if (catImage && catMarks.length < 4) return null;
  const ratio = catImage ? photoRatio(catImage, catMarks) : calibratedHeightRatio ?? standardCatHeightRatio;
  const length = el("cat-length").valueAsNumber * 10;
  const height = length * ratio;
  if (!(length >= 150 && length <= 600 && height >= 60 && height <= 300)) return null;
  const fit = { length, height, coil: el("cat-coil").value };
  const widthRatio = topMarks.length === 4 ? photoRatio(topImage, topMarks) : calibratedWidthRatio;
  if (widthRatio !== undefined) {
    const width = length * widthRatio;
    if (!(width >= 50 && width <= 300)) return null;
    fit.width = width;
  }
  return fit;
}

function updateFit() {
  const fit = fittedCat();
  const validSignal = updateCatDrive();
  el("solve-cat-field").disabled = !catModel || !fit || !validSignal || catFieldBusy;
  const source = catImage ? "Fotoğrafa göre gövde" : calibratedHeightRatio === undefined ? "Standart kedi modeli" : "Kayıtlı gövde ölçüleri";
  if (fit) {
    const width = fit.width ? `, ${photoLength.format(fit.width / 10)} cm genişlik` : "";
    el("photo-fit").textContent = `${source} · ${photoLength.format(fit.length / 10)} cm uzunluk, ${photoLength.format(fit.height / 10)} cm yükseklik${width}.`;
  } else if (catImage && catMarks.length < 4) {
    el("photo-fit").textContent = "Hesaplama için yan fotoğrafta dört ölçü noktasını işaretleyin.";
  } else {
    el("photo-fit").textContent = "Omuz–sağrı uzunluğu 15–60 cm, gövde yüksekliği 6–30 cm ve girildiyse genişlik 5–30 cm olmalıdır.";
  }
  const matches = catField && fit && validSignal && catField.settings.coil === fit.coil &&
    Math.abs(catField.settings.length - fit.length) <= 0.02 && Math.abs(catField.settings.height - fit.height) <= 0.02 &&
    Math.abs((catField.settings.width ?? 0) - (fit.width ?? 0)) <= 0.02;
  el("cat-field-result").hidden = !matches;
  el("cat-results-empty").hidden = Boolean(matches);
  if (activeWorkspace === "cat") el("menu-export").disabled = !matches;
  el("cat-results-status").textContent = catFieldBusy ? "Elmer hesabı sürüyor. Harita hazır olduğunda burada görünür." :
    catRunProblem || (catField ? "Geçerli ölçüleri ve sürüş ayarlarını kontrol edin. Bobin veya ölçüler değiştiyse alanı yeniden hesaplayın." :
      webVersion ? "Elmer haritası yalnızca bilgisayara kurulan sürümde hesaplanır. Yedi bobinin alanı, model çalışma alanındaki 3B sahnede ve bölge tablosundadır." :
        "Alan haritasını görmek için model çalışma alanında bir Elmer hesabı başlatın.");
  el("cat-results-go").textContent = webVersion ? "3B sahneye git" : "Hesaplamaya git";
  if (matches) updateCatResultSummary();
}

function updateCatResultSummary() {
  const drive = savedCatDrive();
  el("cat-result-coil").textContent = catField.settings.coil === "ring-200" ? "Dairesel bobin" : "Dairesel referans halka";
  el("cat-result-turns").textContent = number.format(catField.turns);
  el("cat-result-frequency").textContent = `${number.format(drive.frequency)} Hz`;
  el("cat-result-kind").textContent = el("cat-wave").selectedOptions[0].textContent;
  el("cat-result-current").textContent = `${number.format(catSignal(drive).peak)} A`;
  if (isBridgeDrive(drive)) el("cat-result-supply").textContent = `${number.format(drive.voltage)} V`;
  const difference = 100 * Math.abs(catField.axisB / catField.axisCheck - 1);
  el("cat-result-axis").textContent = `Elmer hesabı tamamlandı. Bobin ekseninde, bobin düzleminden 30 mm yukarıda, ` +
    `1 amper-sarım için Elmer ${number.format(catField.axisB)} µT, analitik halka hesabı ${number.format(catField.axisCheck)} µT. ` +
    `Fark %${number.format(difference)}.`;
  drawCatResultTime();
}

function resetCatPhoto(fit, drive = defaultCatDrive) {
  photoSelection += 1;
  catImage?.close();
  catImage = undefined;
  catMarks = [];
  catField = undefined;
  catRunProblem = "";
  photoBox = undefined;
  markCursor = [0.5, 0.5];
  el("cat-photo").value = "";
  photo.hidden = true;
  el("clear-marks").hidden = true;
  el("photo-marks").textContent = "";
  el("cat-field-status").textContent = "";
  el("cat-field-log").hidden = true;
  el("cat-length").value = fit ? fit.length / 10 : el("cat-length").defaultValue;
  calibratedHeightRatio = fit ? fit.height / fit.length : undefined;
  topSelection += 1;
  topImage?.close();
  topImage = undefined;
  topMarks = [];
  topBox = undefined;
  topCursor = [0.5, 0.5];
  topPhoto.hidden = true;
  el("cat-top-photo").value = "";
  el("clear-top-marks").hidden = true;
  el("top-photo-marks").textContent = "";
  el("cat-field-view").value = "side";
  el("cat-export-menu").open = false;
  el("cat-results-notice").textContent = "";
  calibratedWidthRatio = fit?.width ? fit.width / fit.length : undefined;
  el("cat-coil").value = fit ? (fit.coil ?? "reference") : "ring-200";
  setCatDrive(drive);
  updateFit();
}

function paintPhoto(canvas, image, marks, cursor) {
  if (!image) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext("2d");
  context.scale(dpr, dpr);
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  const x = (width - w) / 2, y = (height - h) / 2;
  context.drawImage(image, x, y, w, h);
  for (const [i, [u, v]] of marks.entries()) {
    context.fillStyle = i < 2 ? "#8be9d3" : "#ffbe83";
    context.strokeStyle = "#101927";
    context.beginPath();
    context.arc(x + w * u, y + h * v, 12, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = "#101927";
    context.font = "bold 13px system-ui";
    context.textAlign = "center";
    context.fillText(i + 1, x + w * u, y + h * v + 4);
  }
  if (marks.length < 4 && document.activeElement === canvas) {
    const [u, v] = cursor;
    context.strokeStyle = "white";
    context.strokeRect(x + w * u - 5, y + h * v - 5, 10, 10);
  }
  return { x, y, w, h };
}

function drawPhoto() { photoBox = paintPhoto(photo, catImage, catMarks, markCursor); }
function drawTopPhoto() { topBox = paintPhoto(topPhoto, topImage, topMarks, topCursor); }

function photoPoint(event, box) {
  if (!box) return;
  const { x, y, w, h } = box;
  const u = (event.offsetX - x) / w, v = (event.offsetY - y) / h;
  if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return [u, v];
}

function loadCatImage(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw Error("12 MB’den küçük bir JPG, PNG veya WebP seçin.");
  }
  return createImageBitmap(file);
}

function updateMarks() {
  el("photo-marks").textContent = catMarks.length === 4 ? "Dört ölçü noktası işaretlendi." :
    `${catMarks.length + 1}/4 · ${markNames[catMarks.length]} noktasını işaretleyin.`;
  drawPhoto();
  updateFit();
}

el("home-photo").addEventListener("click", () => {
  if (!catModel || catFieldBusy || el("solve").disabled) return;
  if (activeWorkspace !== "cat") {
    activateProject({ name: CAT_NAME, model: CAT_MODEL, placement: "coils", view: "side", region: "" }, undefined, false);
  } else {
    setPage("work");
  }
  el("photo-title").scrollIntoView({ block: "start" });
  el("cat-photo").focus({ preventScroll: true });
  el("cat-photo").click();
});

el("cat-photo").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const selection = ++photoSelection;
  const status = el("cat-field-status");
  try {
    const image = await loadCatImage(file);
    if (selection !== photoSelection) {
      image.close();
      return;
    }
    if (!catImage && calibratedHeightRatio === undefined) el("cat-length").value = "";
    catImage?.close();
    catImage = image;
    catMarks = [];
    catField = undefined;
    catRunProblem = "";
    calibratedHeightRatio = undefined;
    markCursor = [0.5, 0.5];
    photo.hidden = false;
    el("clear-marks").hidden = false;
    status.textContent = "";
    updateMarks();
  } catch (error) {
    if (selection === photoSelection) status.textContent = error.message;
  }
});

photo.addEventListener("click", (event) => {
  const point = photoPoint(event, photoBox);
  if (!point || catMarks.length === 4) return;
  markCursor = point;
  catMarks.push(markCursor);
  updateMarks();
});
function updateTopMarks() {
  el("top-photo-marks").textContent = topMarks.length === 4 ? "Üstten ölçü noktaları tamamlandı." :
    `${topMarks.length + 1}/4 · ${topMarkNames[topMarks.length]} noktasını işaretleyin.`;
  drawTopPhoto();
  updateFit();
}

el("cat-top-photo").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const selection = ++topSelection;
  try {
    const image = await loadCatImage(file);
    if (selection !== topSelection) {
      image.close();
      return;
    }
    topImage?.close();
    topImage = image;
    topMarks = [];
    topCursor = [0.5, 0.5];
    calibratedWidthRatio = undefined;
    topPhoto.hidden = false;
    el("clear-top-marks").hidden = false;
    updateTopMarks();
  } catch (error) {
    if (selection === topSelection) el("top-photo-marks").textContent = error.message;
  }
});
topPhoto.addEventListener("click", event => {
  const point = photoPoint(event, topBox);
  if (!point || topMarks.length === 4) return;
  topCursor = point;
  topMarks.push(point);
  updateTopMarks();
});
topPhoto.addEventListener("keydown", event => {
  if (topMarks.length === 4) return;
  const movement = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    topMarks.push(topCursor);
    updateTopMarks();
  } else if (movement[event.key]) {
    event.preventDefault();
    topCursor = topCursor.map((value, i) => Math.max(0, Math.min(1, value + movement[event.key][i] * 0.01)));
    drawTopPhoto();
  }
});
topPhoto.addEventListener("focus", drawTopPhoto);
topPhoto.addEventListener("blur", drawTopPhoto);
el("clear-top-marks").addEventListener("click", () => {
  topMarks = [];
  calibratedWidthRatio = undefined;
  updateTopMarks();
});
el("cat-coil").addEventListener("change", updateFit);
el("cat-field-view").addEventListener("change", drawCatField);
el("cat-results-go").addEventListener("click", () => {
  setPage("work");
  if (webVersion) return;
  const solve = el("solve-cat-field");
  const target = solve.disabled ? el("cat-photo") : solve;
  target.scrollIntoView({ block: "center" });
  target.focus({ preventScroll: true });
});
photo.addEventListener("keydown", (event) => {
  if (catMarks.length === 4) return;
  const movement = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    catMarks.push(markCursor);
    updateMarks();
  } else if (movement[event.key]) {
    event.preventDefault();
    markCursor = markCursor.map((value, i) => Math.max(0, Math.min(1, value + movement[event.key][i] * 0.01)));
    drawPhoto();
  }
});
photo.addEventListener("focus", drawPhoto);
photo.addEventListener("blur", drawPhoto);
el("clear-marks").addEventListener("click", () => {
  catMarks = [];
  calibratedHeightRatio = undefined;
  updateMarks();
});
el("cat-length").addEventListener("input", updateFit);
el("cat-drive-jump").addEventListener("click", () => {
  el("cat-drive-settings").scrollIntoView({ block: "center" });
  el("cat-wave").focus({ preventScroll: true });
});
for (const id of [...Object.values(catDriveInputs), "cat-bridge-voltage"]) {
  el(id).addEventListener("input", () => {
    const drive = savedCatDrive();
    if (catDriveValid(drive)) el("cat-field-phase").value = catSignal(drive).peakPhase;
    updateFit();
  });
}
el("cat-field-peak").addEventListener("click", showCatPeak);
el("cat-field-phase").addEventListener("input", drawCatResultTime);

function drawCatResultTime() {
  drawCatWave();
  drawCatWave(resultWaveCanvas);
  drawCatField();
}

function drawCatField() {
  if (!catField || !catModel) return;
  const { width, height } = fieldCanvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  fieldCanvas.width = Math.round(width * dpr);
  fieldCanvas.height = Math.round(height * dpr);
  const context = fieldCanvas.getContext("2d");
  context.scale(dpr, dpr);
  context.fillStyle = "#111a23";
  context.fillRect(0, 0, width, height);
  const grid = catField;
  const upper = el("cat-field-view").value === "top" && grid.top;
  const slice = upper || grid;
  const drive = savedCatDrive();
  if (!catDriveValid(drive)) return;
  const signal = catSignal(drive);
  const phase = el("cat-field-phase").valueAsNumber;
  const current = signal.currentAt(phase);
  const phaseFraction = Math.min(1, Math.abs(current) / signal.peak);
  const [xmin, xmax, ymin, ymax] = slice.extent;
  const lw = grid.settings.length / 300;
  const lh = (upper ? grid.settings.width : grid.settings.height) / 144;
  const max = Math.max(...grid.values, ...(grid.top?.values ?? []));
  const peak = max * signal.peak * grid.turns;
  const peakLabel = `${number.format(peak)} µT`;
  context.font = "12px system-ui";
  // Reserve room for the colour bar and its widest label.
  const legend = 28 + Math.ceil(context.measureText(peakLabel).width);
  const scale = Math.min((width - legend - 24) / ((xmax - xmin) * lw), (height - 36) / ((ymax - ymin) * lh));
  const w = (xmax - xmin) * lw * scale, h = (ymax - ymin) * lh * scale;
  const left = (width - w - legend) / 2, top = (height - h) / 2;
  const raster = document.createElement("canvas");
  raster.width = grid.width;
  raster.height = grid.height;
  const rasterContext = raster.getContext("2d");
  const pixels = rasterContext.createImageData(grid.width, grid.height);
  slice.values.forEach((value, i) => pixels.data.set([...heatColor(value / max * phaseFraction), 255], i * 4));
  rasterContext.putImageData(pixels, 0, 0);
  context.save();
  context.beginPath();
  for (const [, kind, parameters] of catModel.parts) {
    const outline = hull(catPrimitive(kind, parameters).map(([x, y, z]) => [x, upper ? z : -y]));
    outline.forEach(([px, py], i) => {
      const x = left + (px - xmin) * lw * scale;
      const y = top + (py + (upper ? -ymin : ymax)) * lh * scale;
      if (i) context.lineTo(x, y);
      else context.moveTo(x, y);
    });
    context.closePath();
  }
  context.clip();
  context.drawImage(raster, left, top, w, h);
  context.restore();
  const bar = context.createLinearGradient(0, top + h, 0, top);
  for (let i = 0; i < palette.length; i++) bar.addColorStop(i / (palette.length - 1), `rgb(${palette[i].join(",")})`);
  context.fillStyle = bar;
  context.fillRect(left + w + 14, top, 10, h);
  context.fillStyle = "#cbdbe4";
  context.fillText(peakLabel, left + w + 28, top + 12);
  context.fillText("0", left + w + 28, top + h);
  fieldCanvas.setAttribute("aria-label", `${upper ? "Üst" : "Yan"} izdüşümde Elmer manyetik alan haritası`);
  const bridgeVoltage = signal.voltageAt ? ` · Köprü ${number.format(signal.voltageAt(phase))} V` : "";
  el("cat-field-time").textContent = `${number.format(1000 * phase / drive.frequency)} ms · ${number.format(current)} A${bridgeVoltage}`;
  el("cat-field-range").textContent = `Renk aralığı 0–${number.format(peak)} µT · ${grid.turns} sarım${upper ? ` · Yatay kesit bobin düzleminden ${number.format(upper.heightMm)} mm yukarıda` : " · Düşey orta kesit"}.`;
}

new ResizeObserver(drawPhoto).observe(photo);
new ResizeObserver(drawTopPhoto).observe(topPhoto);
new ResizeObserver(drawCatField).observe(fieldCanvas);
new ResizeObserver(() => drawCatWave()).observe(catWaveCanvas);
new ResizeObserver(() => drawCatWave(resultWaveCanvas)).observe(resultWaveCanvas);

el("cat-export-png").addEventListener("click", () => {
  el("cat-export-menu").open = false;
  if (el("cat-results-page").hidden || el("cat-field-result").hidden) return;
  const view = el("cat-field-view").value === "top" ? "ust" : "yan";
  drawCatField();
  fieldCanvas.toBlob((image) => {
    if (image) download(`kedi-alan-haritasi-${view}.png`, image, "image/png");
    else notice("Alan haritası PNG olarak oluşturulamadı.", true);
  });
});

el("cat-export-csv").addEventListener("click", () => {
  el("cat-export-menu").open = false;
  if (el("cat-field-result").hidden) return;
  const grid = catField;
  const isTop = el("cat-field-view").value === "top" && Boolean(grid.top);
  const slice = isTop ? grid.top : grid;
  const [xmin, xmax, ymin, ymax] = slice.extent;
  const drive = savedCatDrive();
  const signal = catSignal(drive);
  const phase = el("cat-field-phase").valueAsNumber;
  const current = signal.currentAt(phase);
  const time = 1000 * phase / drive.frequency;
  const ampTurns = Math.abs(current) * grid.turns;
  const bridgeColumns = signal.voltageAt ? ",supply_V,bridge_output_V" : "";
  const bridgeValues = signal.voltageAt ? `,${drive.voltage},${signal.voltageAt(phase)}` : "";
  const rows = ["slice,model_x_mm,model_y_mm,model_z_mm,slice_height_from_coil_mm,time_ms,current_A,coil,turns,frequency_Hz,waveform,peak_current_A,B_uT" + bridgeColumns];
  for (const [index, value] of slice.values.entries()) {
    const x = (xmin + (xmax - xmin) * (index % grid.width) / (grid.width - 1)) * grid.settings.length / 300;
    const row = Math.floor(index / grid.width) / (grid.height - 1);
    const y = isTop ? "" : -(ymax - (ymax - ymin) * row) * grid.settings.height / 144;
    const z = isTop ? (ymin + (ymax - ymin) * row) * grid.settings.width / 144 : "";
    rows.push([isTop ? "top" : "side", x, y, z, isTop ? slice.heightMm : "", time, current,
      grid.settings.coil, grid.turns, drive.frequency, drive.kind, signal.peak, value * ampTurns].join(",") + bridgeValues);
  }
  download(`kedi-alan-verisi-${isTop ? "ust" : "yan"}.csv`, rows.join("\n") + "\n", "text/csv;charset=utf-8");
});

el("cat-field-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const fit = fittedCat();
  if (!catModel || !fit || !catDriveValid(savedCatDrive()) || catFieldBusy) return;
  const generation = photoSelection;
  catFieldBusy = true;
  catField = undefined;
  catRunProblem = "";
  el("cat-results-notice").textContent = "";
  el("cat-field-log").hidden = true;
  updateFit();
  const status = el("cat-field-status");
  status.textContent = "Elmer hesabı hazırlanıyor…";
  try {
    const { id } = await api("api/cat-runs", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fit),
    });
    const endpoint = `api/runs/${id}`;
    for (;;) {
      const job = await api(endpoint);
      if (generation === photoSelection) status.textContent = job.message;
      if (job.state === "failed") {
        if (generation === photoSelection) catRunProblem = job.message;
        if (generation === photoSelection && job.log) {
          el("cat-field-log").href = endpoint + "/log";
          el("cat-field-log").hidden = false;
        }
        break;
      }
      if (job.state === "complete") {
        const result = await api(endpoint + "/result");
        if (generation === photoSelection) {
          catField = result;
          el("cat-result-log").href = endpoint + "/log";
          el("cat-field-view").options[1].disabled = !result.top;
          el("cat-field-view").value = "side";
        }
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 750));
    }
  } catch (error) {
    if (generation === photoSelection) status.textContent = catRunProblem = error.message;
  } finally {
    catFieldBusy = false;
    updateFit();
    if (generation === photoSelection && activeWorkspace === "cat" && currentPage === "work" &&
        !el("cat-field-result").hidden) openResults();
  }
});
