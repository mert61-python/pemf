"use strict";

(() => {
  const panel = el("cat-voxels");
  const toggle = el("cat-voxel-toggle");
  const status = el("voxel-status");
  const view = el("voxel-view");
  const fileInput = el("voxel-file");
  const ctFileInput = el("voxel-ct-file");
  const canvas = el("voxel-slice");
  const slider = el("voxel-position");
  const windowLow = el("voxel-window-low");
  const windowHigh = el("voxel-window-high");
  const modeButtons = { labels: el("voxel-label-mode"), ct: el("voxel-ct-mode") };
  const files = { labels: null, ct: null };
  const planeButtons = [...panel.querySelectorAll("[data-voxel-plane]")];
  const anatomicalNames = ["Aksiyel", "Koronal", "Sagital"];
  const indexNames = ["I–J", "I–K", "J–K"];
  const directions = [["L", "R", "A", "P"], ["L", "R", "S", "I"], ["P", "A", "S", "I"]];
  const colors = [[251, 116, 103], [247, 200, 100], [233, 240, 244], [100, 216, 148], [236, 140, 179], [87, 163, 245]];
  // The predicted volume numbers tissues differently from the manual mask files (model/sparc/README.md).
  const tissueNames = ["Ön sinir kökleri", "Epidural yağ", "Beyaz madde", "Arka sinir kökleri", "Gri madde", "Beyin-omurilik sıvısı"];
  const distance = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 });
  const count = new Intl.NumberFormat("tr-TR");
  let worker;
  let study;
  let slice;
  let raster;
  let plane = 0;
  let request = 0;
  let mode = "labels";

  function labelColor(id) {
    return colors[(id - 1) % colors.length];
  }

  function paint() {
    if (!raster || !slice) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width < 70 || height < 70) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const context = canvas.getContext("2d");
    context.scale(dpr, dpr);
    const physicalWidth = slice.width * slice.spacing[0];
    const physicalHeight = slice.height * slice.spacing[1];
    const scale = Math.min((width - 64) / physicalWidth, (height - 66) / physicalHeight);
    const w = physicalWidth * scale;
    const h = physicalHeight * scale;
    const left = (width - w) / 2;
    const top = (height - 30 - h) / 2;
    context.imageSmoothingEnabled = mode === "ct";
    context.drawImage(raster, left, top, w, h);
    context.fillStyle = "#c3d2db";
    context.strokeStyle = "#c3d2db";
    context.font = "12px system-ui";
    context.textAlign = "center";
    if (study.anatomical) {
      const [west, east, north, south] = directions[plane];
      context.fillText(west, left - 14, top + h / 2);
      context.fillText(east, left + w + 14, top + h / 2);
      context.fillText(north, width / 2, top - 5);
      context.fillText(south, width / 2, top + h + 15);
    }
    const rulerMm = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1].find(mm => mm <= physicalWidth / 3) ?? physicalWidth / 4;
    const barWidth = rulerMm * scale;
    const barY = height - 23;
    context.beginPath();
    context.moveTo(16, barY - 3);
    context.lineTo(16, barY);
    context.lineTo(16 + barWidth, barY);
    context.lineTo(16 + barWidth, barY - 3);
    context.stroke();
    context.fillText(`${distance.format(rulerMm)} mm`, 16 + barWidth / 2, barY + 15);
  }

  function renderSlice() {
    if (!slice) return;
    const intensity = mode === "ct";
    const low = windowLow.valueAsNumber;
    const range = windowHigh.valueAsNumber - low;
    if (intensity && (!Number.isFinite(range) || range <= 0)) return;
    raster = document.createElement("canvas");
    raster.width = slice.width;
    raster.height = slice.height;
    const context = raster.getContext("2d");
    const image = context.createImageData(slice.width, slice.height);
    if (intensity) {
      for (let i = 0; i < slice.pixels.length; i++) {
        const gray = (slice.pixels[i] * study.slope + study.intercept - low) * 255 / range;
        const offset = i * 4;
        image.data[offset] = gray;
        image.data[offset + 1] = gray;
        image.data[offset + 2] = gray;
        image.data[offset + 3] = 255;
      }
    } else {
      for (const [index, id] of slice.pixels.entries()) {
        if (!id) continue;
        const color = labelColor(id);
        const offset = index * 4;
        image.data[offset] = color[0];
        image.data[offset + 1] = color[1];
        image.data[offset + 2] = color[2];
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    paint();
  }

  function showSlice(message) {
    slice = message;
    const pos = slider.valueAsNumber;
    const caption = `${pos + 1}. kesit · ${distance.format(slice.mm)} mm`;
    el("voxel-position-text").textContent = caption;
    slider.setAttribute("aria-valuetext", caption);
    const kind = mode === "ct" ? "BT" : "doku";
    canvas.setAttribute("aria-label", `${(study.anatomical ? anatomicalNames : indexNames)[plane]} ${kind} kesiti, ${caption}`);
    renderSlice();
  }

  function requestSlice() {
    if (!study) return;
    worker.postMessage({ type: "slice", request: ++request, plane, position: slider.valueAsNumber });
  }

  function selectPlane(next) {
    if (!study) return;
    plane = next;
    slice = raster = null;
    const axis = study.axes[2 - plane];
    slider.min = axis.low;
    slider.max = axis.high;
    slider.value = Math.floor((axis.low + axis.high) / 2);
    for (const [index, button] of planeButtons.entries()) button.setAttribute("aria-pressed", String(index === plane));
    requestSlice();
  }

  function resetWindow() {
    if (!study?.window) return;
    [windowLow.value, windowHigh.value] = study.window;
    updateWindow();
  }

  function updateWindow() {
    const range = windowHigh.valueAsNumber - windowLow.valueAsNumber;
    const valid = Number.isFinite(range) && range > 0;
    windowLow.setAttribute("aria-invalid", String(!valid));
    windowHigh.setAttribute("aria-invalid", String(!valid));
    el("voxel-window-status").hidden = valid;
    if (valid) renderSlice();
  }

  function showStudy(message, file) {
    study = message;
    const example = !file;
    const intensity = mode === "ct";
    status.textContent = example ? "SPARC CatSpine3 · Bel–sakrum bölgesi · Otomatik doku segmentasyonu" :
      `${intensity ? "Yerel BT hacmi" : "Yerel doku etiket haritası"} · ${file.name}`;
    el("voxel-size").textContent = `${study.shape.map(size => count.format(size)).join(" × ")} voksel`;
    el("voxel-spacing").textContent = `${study.spacing.map(size => distance.format(size)).join(" × ")} mm`;
    const names = study.anatomical ? anatomicalNames : indexNames;
    planeButtons.forEach((button, index) => { button.textContent = names[index]; });
    el("voxel-labels").replaceChildren(...(study.labels ?? []).map(({ id, count: voxels }) => {
      const row = document.createElement("li");
      const swatch = document.createElement("span");
      row.title = `${count.format(voxels)} voksel`;
      swatch.className = "voxel-swatch";
      swatch.setAttribute("aria-hidden", "true");
      swatch.style.backgroundColor = `rgb(${labelColor(id).join(",")})`;
      row.append(swatch, example && tissueNames[id - 1] ? `${id} · ${tissueNames[id - 1]}` : `Etiket ${id}`);
      return row;
    }));
    el("voxel-credit").hidden = !example;
    el("voxel-window").hidden = !intensity;
    if (intensity) resetWindow();
    view.hidden = false;
    selectPlane(0);
  }

  function load() {
    const file = files[mode];
    worker?.terminate();
    worker = null;
    study = null;
    slice = raster = null;
    view.hidden = true;
    if (mode === "ct" && !file) {
      status.textContent = "";
      return;
    }
    status.textContent = file ? "Yerel hacim okunuyor…" : "SPARC örneği yükleniyor…";
    function fail(message) {
      status.textContent = message;
      view.hidden = true;
      worker?.terminate();
      worker = null;
    }
    try {
      const task = new Worker("voxel-worker.mjs", { type: "module" });
      worker = task;
      task.onmessage = ({ data }) => {
        if (worker !== task) return;
        if (data.type === "loaded") showStudy(data, file);
        else if (data.type === "slice" && data.request === request) showSlice(data);
        else if (data.type === "error") fail(data.message);
      };
      task.onerror = () => { if (worker === task) fail("Voksel görüntüleyici başlatılamadı."); };
      task.postMessage({ type: "load", file, mode });
    } catch {
      fail("Voksel görüntüleyici başlatılamadı.");
    }
  }

  function selectMode(next) {
    if (mode === next) return;
    mode = next;
    const intensity = mode === "ct";
    modeButtons.labels.setAttribute("aria-pressed", String(!intensity));
    modeButtons.ct.setAttribute("aria-pressed", String(intensity));
    el("voxel-label-source").hidden = intensity;
    el("voxel-ct-source").hidden = !intensity;
    load();
  }

  toggle.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (!open) return;
    if (!worker) load();
    el("cat-voxel-title").focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start" });
  });
  modeButtons.labels.addEventListener("click", () => selectMode("labels"));
  modeButtons.ct.addEventListener("click", () => selectMode("ct"));
  el("voxel-example").addEventListener("click", () => {
    files.labels = null;
    load();
  });
  el("voxel-open").addEventListener("click", () => fileInput.click());
  el("voxel-ct-open").addEventListener("click", () => ctFileInput.click());
  for (const [kind, input] of [["labels", fileInput], ["ct", ctFileInput]]) {
    input.addEventListener("change", () => {
      const file = input.files[0];
      if (file) {
        files[kind] = file;
        load();
      }
      input.value = "";
    });
  }
  windowLow.addEventListener("input", updateWindow);
  windowHigh.addEventListener("input", updateWindow);
  el("voxel-window-reset").addEventListener("click", resetWindow);
  for (const [index, button] of planeButtons.entries()) button.addEventListener("click", () => selectPlane(index));
  slider.addEventListener("input", requestSlice);
  new ResizeObserver(paint).observe(canvas);
})();
