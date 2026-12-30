// Seven circular coils in air: thin current loops, exact elliptic-integral field, phasor superposition.
// Cat coordinates: x forward, y up, z lateral (mm). Cabinet coordinates follow the CST model.

export const REGIONS = ["ear", "head", "neck", "foreleg", "tail", "hindleg", "torso"];

export function catToCabinet(placement, [x, y, z]) {
  return placement === "coils" ? [y + 115, -x, z] : [x - 30, y, z];
}

export function cabinetToCat(placement, [x, y, z]) {
  return placement === "coils" ? [-y, x - 115, z] : [x + 30, y, z];
}

// Axial and radial flux density (mT) of one ampere in `turns` turns. Lengths in mm.
export function loopField(radius, turns, rho, z, halfHeight = 0) {
  const distance = Math.hypot(rho - radius, z);
  if (distance < halfHeight) {
    // Inside the winding the ideal wire diverges; scale the field at its edge down to zero at the centre.
    if (distance < 1e-9) return [0, 0];
    const grow = halfHeight / distance;
    const edge = loopField(radius, turns, radius + (rho - radius) * grow, z * grow);
    return edge.map(value => value / grow);
  }
  const outer = (radius + rho) ** 2 + z * z;
  const inner = (radius - rho) ** 2 + z * z;
  let a = 1, b = Math.sqrt(inner / outer), power = 1;
  let sum = (1 - inner / outer) / 2;
  for (let i = 0; i < 12 && Math.abs(a - b) > 1e-14; i++) {
    const c = (a - b) / 2;
    [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    sum += power * c * c;
    power *= 2;
  }
  const K = Math.PI / (2 * a);
  const E = K * (1 - sum);
  const scale = 0.2 * turns / Math.sqrt(outer);
  const axial = scale * (K + (radius * radius - rho * rho - z * z) / inner * E);
  const radial = rho < 1e-6 ? 0 : scale * z / rho * (-K + (radius * radius + rho * rho + z * z) / inner * E);
  return [axial, radial];
}

// Unit fields (mT per ampere) of every coil at cat points: Float32Array [coil][3 * point].
export function unitFields(cabinet, placement, points) {
  const positions = points.map(point => catToCabinet(placement, point));
  return cabinet.coils.map(({ center, axis, sign }) => {
    const n = "xyz".indexOf(axis), u = (n + 1) % 3, w = (n + 2) % 3;
    const field = new Float32Array(3 * points.length);
    positions.forEach((position, i) => {
      const du = position[u] - center[u], dw = position[w] - center[w];
      const rho = Math.hypot(du, dw);
      const [axial, radial] = loopField(cabinet.radius, cabinet.turns, rho, position[n] - center[n], cabinet.halfHeight);
      field[3 * i + n] = sign * axial;
      if (rho) {
        field[3 * i + u] = sign * radial * du / rho;
        field[3 * i + w] = sign * radial * dw / rho;
      }
    });
    return field;
  });
}

// Closed single-wire Rodin winding around an elliptic torus, axis along cabinet x, centred on a floor coil.
export function torusPath({ poloidal, toroidal, outer, hole, height, wireOffset, top }, center, perTurn) {
  const middle = (outer + hole) / 4, a = (outer - hole) / 4 + wireOffset, b = height / 2;
  return Array.from({ length: poloidal * perTurn + 1 }, (_, i) => {
    const t = 2 * Math.PI * i / perTurn, around = toroidal / poloidal * t;
    const radius = middle + a * Math.cos(t);
    // The current runs so that the dipole points the same way as in the ring it replaces.
    return [top - b - (b + wireOffset) * Math.sin(t), center[1] + radius * Math.cos(around), center[2] + radius * Math.sin(around)];
  });
}

// Five-point rings around the winding, for drawing it as a thin tube.
export function torusRings(torus, center) {
  const path = torusPath(torus, center, 32).slice(0, -1);
  const middle = (torus.outer + torus.hole) / 4;
  const unit = v => v.map(x => x / Math.hypot(...v));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return path.map((point, i) => {
    const along = path[(i + 1) % path.length].map((v, k) => v - point[k]);
    const angle = Math.atan2(point[2] - center[2], point[1] - center[1]);
    const core = [torus.top - torus.height / 2, center[1] + middle * Math.cos(angle), center[2] + middle * Math.sin(angle)];
    const side = unit(cross(along, point.map((v, k) => v - core[k]))), out = unit(cross(side, along));
    return Array.from({ length: 5 }, (_, j) => {
      const [c, s] = [Math.cos(2 * Math.PI * j / 5), Math.sin(2 * Math.PI * j / 5)];
      return point.map((v, k) => v + 1.3 * (c * out[k] + s * side[k]));
    });
  });
}

// Field (mT per ampere) of a flat [x, y, z, ...] polyline from the exact finite-segment Biot–Savart formula.
export function pathField(path, px, py, pz) {
  let x1 = path[0] - px, y1 = path[1] - py, z1 = path[2] - pz;
  let n1 = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1), bx = 0, by = 0, bz = 0;
  for (let i = 3; i < path.length; i += 3) {
    const x2 = path[i] - px, y2 = path[i + 1] - py, z2 = path[i + 2] - pz;
    const n2 = Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2);
    const product = n1 * n2, factor = (n1 + n2) / (product * (product + x1 * x2 + y1 * y2 + z1 * z2));
    bx += factor * (y1 * z2 - z1 * y2);
    by += factor * (z1 * x2 - x1 * z2);
    bz += factor * (x1 * y2 - y1 * x2);
    x1 = x2; y1 = y2; z1 = z2; n1 = n2;
  }
  return [0.1 * bx, 0.1 * by, 0.1 * bz];
}

// Unit fields of the two tori that replace floor coils 1 and 2 in the "coils" placement.
export function torusFields(cabinet, points) {
  return cabinet.coils.slice(0, 2).map(({ center }) => {
    const [fine, coarse] = [48, 16].map(count => Float64Array.from(torusPath(cabinet.torus, center, count).flat()));
    const field = new Float32Array(3 * points.length);
    points.forEach((point, i) => {
      const position = catToCabinet("coils", point);
      // The coarse polyline is accurate away from the winding; only the closest points need the fine one.
      const near = position[0] - cabinet.torus.top < 30 && Math.hypot(position[1] - center[1], position[2] - center[2]) < cabinet.torus.outer / 2 + 30;
      field.set(pathField(near ? fine : coarse, ...position), 3 * i);
    });
    return field;
  });
}

// Amplitude norm sqrt(|Bx|^2 + |By|^2 + |Bz|^2) in mT for sinusoidal peak currents and phases.
export function combine(fields, coils) {
  const count = fields[0].length / 3;
  const real = new Float64Array(3 * count), imaginary = new Float64Array(3 * count);
  coils.forEach(({ on, current, phase }, k) => {
    if (!on || !current) return;
    const re = current * Math.cos(phase * Math.PI / 180), im = current * Math.sin(phase * Math.PI / 180);
    fields[k].forEach((value, i) => {
      real[i] += re * value;
      imaginary[i] += im * value;
    });
  });
  return Float64Array.from({ length: count }, (_, i) =>
    Math.hypot(real[3 * i], real[3 * i + 1], real[3 * i + 2], imaginary[3 * i], imaginary[3 * i + 1], imaginary[3 * i + 2]));
}

function inside(kind, parameters, point) {
  if (kind === "sphere") return Math.hypot(...point.map((v, i) => v - parameters[0][i])) <= parameters[1];
  const [axis, center, span, lower, upper] = kind === "cone" ? ["y", ...parameters] : parameters;
  const n = "xyz".indexOf(axis);
  const across = point.filter((_, i) => i !== n);
  if (kind === "spheroid") {
    const middle = center.filter((_, i) => i !== n);
    return ((point[n] - center[n]) / lower) ** 2 +
      ((across[0] - middle[0]) ** 2 + (across[1] - middle[1]) ** 2) / span ** 2 <= 1;
  }
  const t = (point[n] - span[0]) / (span[1] - span[0]);
  return t >= 0 && t <= 1 && Math.hypot(across[0] - center[0], across[1] - center[1]) <= lower + ((upper ?? lower) - lower) * t;
}

// Regular grid inside the parametric cat, each point assigned to a single body region.
export function bodyGrid(model, step = 4) {
  const points = [], regions = [];
  for (let x = -157; x <= 235; x += step) for (let y = -267; y <= -48; y += step) for (let z = -117; z <= 117; z += step) {
    const hits = new Set(model.parts.filter(([, kind, parameters]) => inside(kind, parameters, [x, y, z])).map(part => part[3]));
    const region = REGIONS.find(name => hits.has(name));
    if (region) {
      points.push([x, y, z]);
      regions.push(region);
    }
  }
  return { points, regions };
}

export function statistics(values, regions, region = "") {
  let sum = 0, max = 0, count = 0;
  values.forEach((value, i) => {
    if (region && regions[i] !== region) return;
    sum += value;
    max = Math.max(max, value);
    count++;
  });
  return { mean: count ? sum / count : 0, max, count };
}
