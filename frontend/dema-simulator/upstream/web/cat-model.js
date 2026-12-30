"use strict";

const CAT_MODEL = "cat-sphinx";
const CAT_NAME = "Yetişkin kedi – Sfenks";
const CAT_PLACEMENTS = {
  frame: "Kedi kafes kirişleri üzerinde. Gövde merkezinin kafes x konumu −30 mm.",
  coils: "Kedi alt bobin çiftinin üzerinde. Karın düzleminin kafes x konumu −150 mm.",
};
const CAT_VIEWS = { "3d": "3B", side: "yan", top: "üst", front: "ön" };

function validCoils(coils) {
  return Array.isArray(coils) && coils.length === 7 && coils.every(coil => coil && typeof coil.on === "boolean" &&
    Number.isFinite(coil.current) && coil.current >= 0 && coil.current <= 10 &&
    Number.isFinite(coil.phase) && Math.abs(coil.phase) <= 360);
}

function validLower(lower) {
  return lower === undefined || lower === "ring" || lower === "spft";
}

function validComparison(compare) {
  return Boolean(compare) && validLower(compare.lower) && typeof compare.placement === "string" && Object.hasOwn(CAT_PLACEMENTS, compare.placement) &&
    validCoils(compare.coils);
}

function catPrimitive(kind, parameters) {
  const rings = [];
  if (kind === "cyl" || kind === "cone") {
    const [axis, center, span, lower, upper] = kind === "cone" ? ["y", ...parameters] : parameters;
    const direction = "xyz".indexOf(axis);
    for (const [end, radius] of [[span[0], lower], [span[1], upper ?? lower]]) {
      rings.push(catRing(direction, end, center, radius));
    }
    return rings.flat();
  }
  const [axis, center, perpendicular, length] = kind === "sphere"
    ? ["x", parameters[0], parameters[1], parameters[1]] : parameters;
  const direction = "xyz".indexOf(axis);
  const other = center.filter((_, i) => i !== direction);
  for (let i = 0; i <= 12; i++) {
    const angle = Math.PI * i / 12;
    rings.push(catRing(direction, center[direction] + length * Math.cos(angle), other, perpendicular * Math.sin(angle)));
  }
  return rings.flat();
}

function catRing(axis, position, center, radius) {
  return Array.from({ length: 24 }, (_, i) => {
    const angle = i * Math.PI / 12;
    const coordinates = [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius];
    coordinates.splice(axis, 0, position);
    return coordinates;
  });
}

function hull(points) {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const edge = (sequence) => {
    const line = [];
    for (const point of sequence) {
      while (line.length > 1) {
        const [a, b] = line.slice(-2);
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        line.pop();
      }
      line.push(point);
    }
    return line.slice(0, -1);
  };
  return [...edge(sorted), ...edge(sorted.reverse())];
}

function drawCatModel(canvas, model, view, region = "") {
  if (!model) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext("2d");
  context.scale(dpr, dpr);
  const [horizontal, vertical, depth] = { side: [0, 1, 2], top: [0, 2, 1], front: [2, 1, 0] }[view];
  const groups = model.parts.map(([, kind, parameters, partRegion]) => {
    const mesh = catPrimitive(kind, parameters);
    const outline = hull(mesh.map(point => [point[horizontal], -point[vertical]]));
    const layer = mesh.reduce((sum, point) => sum + point[depth], 0) / mesh.length;
    return { outline, layer, region: partRegion };
  }).sort((a, b) => a.layer - b.layer);
  const all = groups.flatMap(part => part.outline);
  const [xs, ys] = [all.map(point => point[0]), all.map(point => point[1])];
  const [xmin, xmax, ymin, ymax] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - 46) / (xmax - xmin), (height - 64) / (ymax - ymin));
  const x = (value) => width / 2 + (value - (xmin + xmax) / 2) * scale;
  const y = (value) => height / 2 - 6 + (value - (ymin + ymax) / 2) * scale;
  context.strokeStyle = "#314854";
  context.globalAlpha = 0.58;
  for (let i = 15; i < Math.max(width, height); i += 25) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, height);
    context.moveTo(0, i);
    context.lineTo(width, i);
    context.stroke();
  }
  context.globalAlpha = 1;
  for (const part of groups) {
    const highlighted = !region || part.region === region;
    context.beginPath();
    part.outline.forEach(([px, py], i) => i ? context.lineTo(x(px), y(py)) : context.moveTo(x(px), y(py)));
    context.closePath();
    const fill = context.createLinearGradient(0, y(ymin), 0, y(ymax));
    fill.addColorStop(0, highlighted ? "#408d83cc" : "#263b4790");
    fill.addColorStop(1, highlighted ? "#1a464fdd" : "#1a2a3488");
    context.fillStyle = fill;
    context.strokeStyle = highlighted ? "#9aeadacc" : "#557a8788";
    context.lineWidth = highlighted ? 1.35 : 0.9;
    context.fill();
    context.stroke();
  }
  const start = width - 30 - 50 * scale;
  const bottom = height - 23;
  context.strokeStyle = "#9aeadacc";
  context.beginPath();
  context.moveTo(start, bottom - 4);
  context.lineTo(start, bottom);
  context.lineTo(width - 30, bottom);
  context.lineTo(width - 30, bottom - 4);
  context.stroke();
  context.fillStyle = "#b6cbd6";
  context.font = "12px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.fillText("50 mm", start + 25 * scale, bottom + 16);
}
