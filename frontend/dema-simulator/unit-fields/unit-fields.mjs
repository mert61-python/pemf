// Author: mertaygn, cglrgrkn
// Yedi bobinin birim alanı (1 A tepe) standart sfenks kedisinin noktalarında. `unit-fields.bin`in biçimini yalnız bu modül bilir; üretici
// `tools/dev/unit_fields/make_unit_fields.py`, yöntem ve doğrulama `README.md`.
//   B: havada ince halkanın kapalı biçim alanı (hocanın `coil-field.mjs` formülü). Doku B'yi değiştirmez.
//   E: kedinin İÇİNDEKİ indüklenen alan, sonlu elemanla hesaplandı ve dosyada saklı; frekansla doğru orantılı.

const MAGIC = "PEMFUF1\n";
const SIDES = 24;

const toCabinet = { coils: ([x, y, z]) => [y + 115, -x, z], frame: ([x, y, z]) => [x - 30, y, z] };
const toCat = { coils: ([x, y, z]) => [-y, x, z], frame: (v) => v };

/** Bir amper, `turns` sarım: [eksen boyunca, eksenden dışa] mT; uzunluklar mm. */
function loopField(radius, turns, rho, z, halfHeight) {
  const distance = Math.hypot(rho - radius, z);
  if (distance < halfHeight) {
    // Sarımın içinde ince tel ıraksar: kenardaki alan merkeze doğru sıfıra iner.
    if (distance < 1e-9) return [0, 0];
    const grow = halfHeight / distance;
    return loopField(radius, turns, radius + (rho - radius) * grow, z * grow, 0).map((value) => value / grow);
  }
  const outer = (radius + rho) ** 2 + z * z, inner = (radius - rho) ** 2 + z * z;
  let a = 1, b = Math.sqrt(inner / outer), power = 1, sum = (1 - inner / outer) / 2;
  for (let i = 0; i < 12 && Math.abs(a - b) > 1e-14; i++) {
    const c = (a - b) / 2;
    [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    sum += power * c * c;
    power *= 2;
  }
  const K = Math.PI / (2 * a), E = K * (1 - sum), scale = (0.2 * turns) / Math.sqrt(outer);
  return [
    scale * (K + ((radius * radius - rho * rho - z * z) / inner) * E),
    rho < 1e-6 ? 0 : ((scale * z) / rho) * (-K + ((radius * radius + rho * rho + z * z) / inner) * E),
  ];
}

function coilB({ radius, halfHeight, turns }, { axis, sign, center }, placement, points) {
  const n = "xyz".indexOf(axis), u = (n + 1) % 3, w = (n + 2) % 3;
  const field = new Float32Array(3 * points.length);
  points.forEach((point, i) => {
    const p = toCabinet[placement](point).map((v, k) => v - center[k]);
    const rho = Math.hypot(p[u], p[w]);
    const [axial, radial] = loopField(radius, turns, rho, p[n], halfHeight);
    const v = [0, 0, 0];
    v[n] = sign * axial;
    if (rho) [v[u], v[w]] = [(sign * radial * p[u]) / rho, (sign * radial * p[w]) / rho];
    field.set(toCat[placement](v), 3 * i);
  });
  return field;
}

/** Gövde: sırayla okunan bayt düzlemleri. */
class Body {
  #at = 0;
  constructor(bytes) {
    this.bytes = bytes;
  }
  take(count) {
    if (this.#at + count > this.bytes.length) throw new Error("unit-fields: gövde kısa");
    return this.bytes.subarray(this.#at, (this.#at += count));
  }
  /** Üreticinin `planes`inin tersi: işaretli 16 bit farklar. */
  residual(count) {
    const low = this.take(count), high = this.take(count);
    return Int16Array.from(low, (v, i) => {
      const folded = v | (high[i] << 8);
      return folded & 1 ? -(folded + 1) / 2 : folded / 2;
    });
  }
  end() {
    if (this.#at !== this.bytes.length) throw new Error("unit-fields: gövde uzun");
  }
}

/** q[i] = fark + q[i−1] + q[i−24] − q[i−25] (16 bitte sarılır). */
function unrollSurface(residual) {
  const q = new Int16Array(residual.length + SIDES + 1);
  residual.forEach((v, i) => {
    const at = i + SIDES + 1;
    q[at] = v + q[at - 1] + q[at - SIDES] - q[at - SIDES - 1];
  });
  return q.subarray(SIDES + 1);
}

/** Hacim noktalarının ızgarası: noktalar + her noktanın kestirimde kullandığı komşular (−1 = yok). */
function lattice({ low, shape: [nx, ny, nz], step }, mask) {
  const order = new Int32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(-1); // önünde bir sıra boş komşu
  const at = (x, y, z) => ((x + 1) * (ny + 1) + y + 1) * (nz + 1) + z + 1;
  const points = [], near = [];
  for (let x = 0, cell = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++, cell++) {
    if (!(mask[cell >> 3] & (128 >> (cell & 7)))) continue;
    order[at(x, y, z)] = points.length;
    points.push([low[0] + step * x, low[1] + step * y, low[2] + step * z]);
    for (let s = 1; s < 8; s++) near.push(order[at(x - (s >> 2), y - ((s >> 1) & 1), z - (s & 1))]);
  }
  return { points, near: Int32Array.from(near) };
}

const SIGNS = [1, 1, -1, 1, -1, -1, 1]; // komşu s = 1…7 (bit: x y z); tek sayıda adım +, çift −

function unrollVolume(residual, near) {
  const q = new Int16Array(residual.length);
  for (let i = 0; i < q.length; i++) {
    const n = 7 * i;
    let guess = 0, whole = true;
    for (let s = 0; s < 7; s++) {
      if (near[n + s] < 0) whole = false;
      else guess += SIGNS[s] * q[near[n + s]];
    }
    if (!whole) {
      const one = [near[n], near[n + 1], near[n + 3]].find((j) => j >= 0); // z, y, x komşusu
      guess = one === undefined ? 0 : q[one];
    }
    q[i] = residual[i] + guess;
  }
  return q;
}

const interleave = (axes, scale) => {
  const out = new Float32Array(3 * axes[0].length);
  axes.forEach((axis, c) => axis.forEach((v, i) => (out[3 * i + c] = v * scale)));
  return out;
};

export async function decodeUnitFields(buffer) {
  const file = new Uint8Array(buffer);
  if (new TextDecoder().decode(file.subarray(0, 8)) !== MAGIC) throw new Error("unit-fields: tanınmayan dosya");
  const start = 12 + new DataView(buffer).getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(file.subarray(12, start)));
  if (header.version !== 1) throw new Error(`unit-fields: tanınmayan sürüm ${header.version}`);
  const stream = new Blob([file.subarray(start)]).stream().pipeThrough(new DecompressionStream("gzip")); // CRC'yi de denetler
  const body = new Body(new Uint8Array(await new Response(stream).arrayBuffer()));

  const { surface: ns, volume: nv } = header.points, [nx, ny, nz] = header.grid.shape;
  const grid = lattice(header.grid, body.take(Math.ceil((nx * ny * nz) / 8)));
  if (grid.points.length !== nv) throw new Error("unit-fields: nokta sayısı uymuyor");
  const skin = interleave([0, 1, 2].map(() => unrollSurface(body.residual(ns))), 0.01);
  const points = { surface: Array.from({ length: ns }, (_, i) => [...skin.subarray(3 * i, 3 * i + 3)]), volume: grid.points };
  const electric = {}; // [yerleşim] → bobin → {surface, volume}: mV/m / (A·Hz)
  header.placements.forEach((placement, p) => {
    electric[placement] = header.coils.map((_, k) => {
      const step = header.steps[p][k];
      return {
        surface: interleave([0, 1, 2].map(() => unrollSurface(body.residual(ns))), step),
        volume: interleave([0, 1, 2].map(() => unrollVolume(body.residual(nv), grid.near)), step),
      };
    });
  });
  body.end();

  const magnetic = new Map();
  const unit = (placement, quantity, where) => {
    if (quantity === "E") return electric[placement].map((coil) => coil[where]);
    const key = `${placement} ${where}`;
    if (!magnetic.has(key)) magnetic.set(key, header.coils.map((coil) => coilB(header.winding, coil, placement, points[where])));
    return magnetic.get(key);
  };
  const same = (a, b, slack) => a.length === b.length && a.every((p, i) => p.every((v, k) => Math.abs(v - b[i][k]) <= slack));

  return {
    header,
    /** Sahnenin noktaları dosyanınkilerle aynı mı. */
    matches: (surface, volume) => same(points.surface, surface, 0.02) && same(points.volume, volume, 1e-6),
    /** 1 A başına, kedi koordinatı: B mT, E mV/m (frekans çarpılmış). E'nin bütün bobinlerde ortak −90° fazı yazılmaz; `im` yok = sıfır. */
    fields: (placement, quantity, where, frequency) => {
      const list = unit(placement, quantity, where);
      return { re: quantity === "E" ? list.map((field) => field.map((v) => v * frequency)) : list, im: null };
    },
    /** Hocanın `combine()` tanımı: tepe genlik normu √(|Fx|² + |Fy|² + |Fz|²); B mT, E mV/m. */
    magnitude: ({ placement, quantity, where, frequency, coils }) => {
      const count = 3 * points[where].length, re = new Float64Array(count), im = new Float64Array(count);
      const fields = unit(placement, quantity, where), factor = quantity === "E" ? frequency : 1;
      coils.forEach(({ on, current, phase }, k) => {
        if (!on || !current) return;
        const angle = (phase * Math.PI) / 180, c = factor * current * Math.cos(angle), s = factor * current * Math.sin(angle), field = fields[k];
        for (let i = 0; i < count; i++) {
          re[i] += c * field[i];
          im[i] += s * field[i];
        }
      });
      return Float64Array.from({ length: count / 3 }, (_, i) =>
        Math.hypot(re[3 * i], re[3 * i + 1], re[3 * i + 2], im[3 * i], im[3 * i + 1], im[3 * i + 2]));
    },
  };
}
