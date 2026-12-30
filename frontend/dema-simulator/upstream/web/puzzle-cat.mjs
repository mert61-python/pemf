// Cartoon cat of the field puzzle. Each drawn part takes its colours from the calculated field of the same body region.

const CREAM = "#fff4e2", INK = "#1b2438", PINK = "#ff6f9c";
const HEAD = { x: 168, y: -122, scale: 0.68 };

// Paths in cat coordinates (mm, y up), listed from back to front. `from` names the regions that colour the part.
function shapes() {
  const make = draw => {
    const path = new Path2D();
    draw(path);
    path.closePath();
    return path;
  };
  return [
    { region: "torso", from: ["torso", "neck"], box: [-172, -272, 172, -96], path: make(p => {
      p.moveTo(-120, -266);
      p.bezierCurveTo(-178, -262, -176, -188, -132, -150);
      p.bezierCurveTo(-88, -108, -10, -104, 48, -118);
      p.bezierCurveTo(90, -128, 128, -140, 150, -160);
      p.bezierCurveTo(174, -190, 164, -262, 128, -266);
    }) },
    { region: "hindleg", from: ["hindleg"], box: [-164, -272, 0, -156], path: make(p => {
      p.moveTo(-104, -266);
      p.bezierCurveTo(-166, -264, -164, -170, -98, -164);
      p.bezierCurveTo(-46, -160, -28, -204, -36, -238);
      p.bezierCurveTo(-8, -240, -4, -266, -30, -266);
    }) },
    { region: "foreleg", from: ["foreleg"], box: [84, -272, 244, -208], path: make(p => {
      p.moveTo(110, -266);
      p.bezierCurveTo(82, -262, 84, -216, 116, -214);
      p.bezierCurveTo(146, -212, 172, -222, 202, -224);
      p.bezierCurveTo(250, -226, 250, -266, 210, -266);
    }) },
    { region: "tail", from: ["tail"], box: [-176, -284, 88, -216], path: make(p => {
      p.moveTo(-136, -278);
      p.bezierCurveTo(-182, -276, -178, -222, -146, -222);
      p.bezierCurveTo(-128, -224, -132, -244, -112, -246);
      p.lineTo(18, -246);
      p.bezierCurveTo(36, -246, 32, -222, 54, -220);
      p.bezierCurveTo(88, -218, 88, -278, 34, -278);
    }) },
    { region: "head", from: ["head"], box: [86, -190, 250, -18], path: make(p => {
      p.moveTo(168, -184);
      p.bezierCurveTo(116, -186, 90, -158, 92, -120);
      p.bezierCurveTo(93, -92, 92, -56, 98, -32);
      p.bezierCurveTo(101, -22, 110, -24, 116, -31);
      p.bezierCurveTo(126, -43, 134, -55, 143, -64);
      p.bezierCurveTo(158, -60, 178, -60, 193, -64);
      p.bezierCurveTo(202, -55, 210, -43, 220, -31);
      p.bezierCurveTo(226, -24, 235, -22, 238, -32);
      p.bezierCurveTo(244, -56, 243, -92, 244, -120);
      p.bezierCurveTo(246, -158, 220, -186, 168, -184);
    }) },
  ];
}

// Colour bitmap of one part: every node blends the four nearest calculated side-view squares of its regions.
export function catParts(field) {
  return shapes().map(shape => {
    const found = new Map();
    field.points.forEach(([x, y], i) => {
      if (!shape.from.includes(field.regions[i])) return;
      const key = `${x},${y}`;
      if (!found.has(key)) found.set(key, { x, y, points: [] });
      found.get(key).points.push(i);
    });
    const cells = [...found.values()], [left, bottom, right, top] = shape.box;
    const columns = Math.ceil((right - left) / 9), rows = Math.ceil((top - bottom) / 9);
    const nodes = Array.from({ length: columns * rows }, (_, n) => {
      let x = left + (n % columns + 0.5) * (right - left) / columns, y = bottom + (Math.floor(n / columns) + 0.5) * (top - bottom) / rows;
      // The drawn head is larger than the model's; shrink it back onto the calculated head.
      if (shape.region === "head") [x, y] = [HEAD.x + (x - HEAD.x) * HEAD.scale, HEAD.y + (y - HEAD.y) * HEAD.scale];
      const near = cells.map((cell, index) => [index, (cell.x - x) ** 2 + (cell.y - y) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, 4);
      const total = near.reduce((sum, [, distance]) => sum + 1 / (distance + 20), 0);
      return near.map(([index, distance]) => [index, 1 / (distance + 20) / total]);
    });
    const bitmap = document.createElement("canvas");
    Object.assign(bitmap, { width: columns, height: rows });
    return { ...shape, cells, nodes, bitmap, shown: nodes.map(() => 0), aim: nodes.map(() => 0) };
  });
}

// Values for the drawing to move towards, on a 0–1 scale shared by all parts. Returns the upper end of the scale (mT).
export function aimParts(parts, values) {
  const means = parts.map(part => part.cells.map(({ points }) => points.reduce((sum, i) => sum + values[i], 0) / points.length));
  const sorted = means.flat().sort((a, b) => a - b), limit = sorted[Math.floor(0.95 * (sorted.length - 1))];
  parts.forEach((part, p) => {
    part.aim = part.nodes.map(near => limit ? Math.min(1, near.reduce((sum, [index, weight]) => sum + weight * means[p][index], 0) / limit) : 0);
  });
  return limit;
}

export function drawCat(context, parts, { target, color, glow, lids, happy }) {
  context.save();
  context.lineJoin = context.lineCap = "round";
  context.strokeStyle = CREAM;
  context.lineWidth = 15;
  for (const { path } of parts) context.stroke(path);
  for (const part of parts) {
    const { path, bitmap, box: [left, bottom, right, top], region, shown } = part;
    const pixels = bitmap.getContext("2d"), image = pixels.createImageData(bitmap.width, bitmap.height);
    shown.forEach((value, i) => image.data.set([...color(value), 255], 4 * i));
    pixels.putImageData(image, 0, 0);
    context.save();
    context.clip(path);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, left, bottom, right - left, top - bottom);
    stripes(context, region);
    context.restore();
    context.strokeStyle = region === target ? PINK : "rgba(255, 244, 226, .75)";
    context.lineWidth = region === target ? 6 + 2.5 * glow : 3;
    context.stroke(path);
    if (region === "tail" && target === "hindleg") {
      // The tail lies in front of the hind paws; keep their frame closed.
      context.strokeStyle = PINK;
      context.lineWidth = 6 + 2.5 * glow;
      context.stroke(parts.find(item => item.region === target).path);
    }
    if (region === "foreleg" || region === "hindleg") toes(context, region === "foreleg" ? 214 : -24);
  }
  face(context, lids, happy);
  context.restore();
}

function lines(context, list) {
  context.beginPath();
  for (const [x1, y1, cx, cy, x2, y2] of list) {
    context.moveTo(x1, y1);
    context.quadraticCurveTo(cx, cy, x2, y2);
  }
  context.stroke();
}

function stripes(context, region) {
  context.strokeStyle = "rgba(255, 244, 226, .26)";
  context.lineWidth = 8;
  lines(context, {
    torso: [[-70, -110, -84, -134, -76, -156], [-30, -100, -42, -128, -34, -156], [12, -98, 2, -126, 10, -152], [54, -108, 46, -130, 54, -150]],
    hindleg: [[-128, -178, -116, -192, -120, -206]],
    tail: [[-90, -244, -96, -262, -90, -280], [-54, -244, -60, -262, -54, -280], [-18, -244, -24, -262, -18, -280]],
    head: [[168, -58, 168, -70, 168, -82], [150, -62, 152, -72, 154, -80], [186, -62, 184, -72, 182, -80]],
    foreleg: [],
  }[region]);
}

function toes(context, x) {
  context.strokeStyle = "rgba(27, 36, 56, .6)";
  context.lineWidth = 2.6;
  lines(context, [[x, -264, x - 3, -258, x, -251], [x + 12, -263, x + 9, -257, x + 11, -251]]);
}

function face(context, lids, happy) {
  const oval = (x, y, a, b, fill, angle = 0) => {
    context.fillStyle = fill;
    context.beginPath();
    context.ellipse(x, y, a, b, angle, 0, 2 * Math.PI);
    context.fill();
  };
  for (const side of [-1, 1]) {
    const ear = x => HEAD.x + side * x;
    context.fillStyle = "#ffb3c4";
    context.beginPath();
    context.moveTo(ear(62), -44);
    context.quadraticCurveTo(ear(68), -68, ear(64), -80);
    context.quadraticCurveTo(ear(48), -76, ear(38), -68);
    context.closePath();
    context.fill();
    oval(HEAD.x + side * 50, -146, 12, 8, "rgba(255, 128, 158, .6)");
  }
  oval(HEAD.x, -154, 27, 19, CREAM);
  for (const side of [-1, 1]) {
    const x = HEAD.x + side * 33, y = -118;
    if (happy || lids > 0.85) {
      const bend = happy ? 16 : -8;
      context.strokeStyle = CREAM;
      context.lineWidth = 9;
      lines(context, [[x - 14, y - 3, x, y + bend, x + 14, y - 3]]);
      context.strokeStyle = INK;
      context.lineWidth = 4.5;
      lines(context, [[x - 14, y - 3, x, y + bend, x + 14, y - 3]]);
      continue;
    }
    const open = 1 - lids;
    oval(x, y, 18.5, 21 * open, CREAM);
    oval(x, y, 15.5, 18 * open, "#58b98c");
    oval(x, y, 10.5, 15 * open, INK);
    oval(x - 4.5, y + 7 * open, 4.8, 5.4 * open, "#ffffff");
    oval(x + 4.5, y - 6 * open, 2.4, 2.8 * open, "#ffffff");
  }
  context.fillStyle = "#f0688c";
  context.beginPath();
  context.moveTo(HEAD.x - 7, -143);
  context.quadraticCurveTo(HEAD.x, -140, HEAD.x + 7, -143);
  context.quadraticCurveTo(HEAD.x + 4, -151, HEAD.x, -152);
  context.quadraticCurveTo(HEAD.x - 4, -151, HEAD.x - 7, -143);
  context.fill();
  context.strokeStyle = INK;
  context.lineWidth = 3;
  lines(context, [[HEAD.x, -152, HEAD.x - 3, -163, HEAD.x - 12, -159], [HEAD.x, -152, HEAD.x + 3, -163, HEAD.x + 12, -159]]);
  context.strokeStyle = "rgba(255, 244, 226, .9)";
  context.lineWidth = 2;
  lines(context, [-1, 1].flatMap(side => [[HEAD.x + side * 58, -140, HEAD.x + side * 74, -136, HEAD.x + side * 90, -137],
    [HEAD.x + side * 57, -151, HEAD.x + side * 73, -151, HEAD.x + side * 88, -156]]));
}
