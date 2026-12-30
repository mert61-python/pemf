// Author: mertaygn, cglrgrkn
// Alan dosyasının denetimi: `node --test unit-fields.test.mjs` (Python süitinden `frontend/ui/tests/test_unit_fields_suite.py`).
// Beklenen değerler dosyanın üreticisinden değil fizikten gelir: Biot–Savart, Faraday, akım korunumu, simetri.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { decodeUnitFields } from "./unit-fields.mjs";

const FILE = path.join(import.meta.dirname, "unit-fields.bin");
const bytes = readFileSync(FILE);
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const file = await decodeUnitFields(buffer(bytes));
const { header } = file;
const headerEnd = 12 + bytes.readUInt32LE(8);
const PLACEMENTS = ["frame", "coils"];
const toCabinet = { coils: ([x, y, z]) => [y + 115, -x, z], frame: ([x, y, z]) => [x - 30, y, z] };
const toCat = { coils: ([x, y, z]) => [-y, x, z], frame: (v) => v };
const norm = (v) => Math.hypot(...v);
const at = (field, i) => [...field.subarray(3 * i, 3 * i + 3)];
const only = (k, extra = {}) => Array.from({ length: 7 }, (_, i) => ({ on: i === k, current: 1, phase: 0, ...extra }));

/** Hacim noktaları dosyanın ızgara başlığı + maskesinden (çözücü modülden bağımsız). */
const raw = gunzipSync(bytes.subarray(headerEnd));
const volume = [];
{
  const { low, shape: [nx, ny, nz], step } = header.grid;
  for (let i = 0; i < nx * ny * nz; i++) {
    if (raw[i >> 3] & (128 >> (i & 7))) volume.push([low[0] + step * Math.floor(i / (ny * nz)), low[1] + step * (Math.floor(i / nz) % ny), low[2] + step * (i % nz)]);
  }
}
const place = new Map(volume.map((p, i) => [p.join(), i]));

test("dosya küçük, özeti başlıktakiyle aynı, bobin tablosu hocanın kabini", (t) => {
  assert.ok(statSync(FILE).size <= 3e6, `${statSync(FILE).size} bayt`);
  assert.equal(createHash("sha256").update(raw).digest("hex"), header.sha256);
  assert.deepEqual([header.version, header.cage, header.conductivity, header.coils.length], [1, false, 0.3, 7]);
  assert.deepEqual(header.points, { surface: 5424, volume: 74807 });
  assert.equal(volume.length, 74807);
  assert.deepEqual(header.coils.map((c) => c.number), [1, 2, 3, 4, 5, 6, 7]);
  const model = path.join(import.meta.dirname, "../upstream/model");
  if (!existsSync(model)) return t.diagnostic("upstream/model yok: kabin karşılaştırması atlandı");
  const cabinet = JSON.parse(readFileSync(path.join(model, "cabinet.json"), "utf8"));
  assert.deepEqual(header.coils.map(({ axis, sign, center }) => ({ axis, sign, center })), cabinet.coils.map(({ axis, sign, center }) => ({ axis, sign, center })));
  assert.deepEqual(header.winding, { radius: cabinet.radius, halfHeight: cabinet.halfHeight, turns: cabinet.turns });
  for (const [name, sum] of Object.entries(header.source.sha256)) {
    assert.equal(createHash("sha256").update(readFileSync(path.join(model, name))).digest("hex"), sum, `${name} değişmiş: alan dosyası yeniden üretilmeli`);
  }
});

test("B = telin Biot–Savart toplamı; yönü akım yönüyle aynı", () => {
  const { radius, turns } = header.winding, N = 3000;
  for (const placement of PLACEMENTS) {
    const { re, im } = file.fields(placement, "B", "volume", 100);
    assert.equal(im, null);
    header.coils.forEach(({ axis, sign, center, moment }, k) => {
      const n = "xyz".indexOf(axis), u = (n + 1) % 3, w = (n + 2) % 3;
      for (const i of [1234, 30000, 61000]) {
        const p = toCabinet[placement](volume[i]), sum = [0, 0, 0];
        for (let j = 0; j < N; j++) {
          const a = (2 * Math.PI * (j + 0.5)) / N, ds = (2 * Math.PI * radius) / N, r = p.map((v, c) => v - center[c]), d = [0, 0, 0];
          [r[u], r[w], d[u], d[w]] = [r[u] - radius * Math.cos(a), r[w] - radius * Math.sin(a), -ds * Math.sin(a), ds * Math.cos(a)];
          const c = (0.1 * sign * turns) / norm(r) ** 3; // μ0/4π, mm → mT
          sum[0] += c * (d[1] * r[2] - d[2] * r[1]);
          sum[1] += c * (d[2] * r[0] - d[0] * r[2]);
          sum[2] += c * (d[0] * r[1] - d[1] * r[0]);
        }
        const expected = toCat[placement](sum), found = at(re[k], i);
        assert.ok(norm(expected.map((v, c) => v - found[c])) < 1e-4 * norm(expected), `${placement} bobin ${k + 1}: ${found} ↔ ${expected}`);
      }
      const far = toCat[placement]([0, 1, 2].map((c) => (c === n ? sign : 0)));
      assert.deepEqual(far.map((v) => v + 0), moment[placement]);
    });
  }
});

test("sarımın içindeki noktada alan ıraksamaz: merkeze doğru sıfıra iner", () => {
  // Konum 1'de kuyruk ucu birinci bobinin sarımına değer (hocanın sahnesi). Sınır: aynı akımı taşıyan düz kalın telin kenarındaki alan.
  const { radius, halfHeight, turns } = header.winding, edge = (0.2 * turns) / halfHeight, B = file.fields("frame", "B", "volume", 100).re[0];
  const { axis, center } = header.coils[0], n = "xyz".indexOf(axis);
  let inside = 0;
  volume.forEach((p, i) => {
    const q = toCabinet.frame(p).map((v, c) => v - center[c]), away = Math.hypot(Math.hypot(...q.filter((_, c) => c !== n)) - radius, q[n]);
    if (away >= halfHeight) return;
    inside++;
    const expected = (edge * away) / halfHeight, found = norm(at(B, i));
    assert.ok(Math.abs(found - expected) < 0.15 * edge, `telden ${away} mm: ${found} ↔ ${expected}`);
  });
  assert.ok(inside > 10, `sarımın içinde ${inside} nokta`);
});

test("Faraday: E'nin kapalı yol toplamı, yoldan geçen akı değişimine eşit", () => {
  // e = E / (2πf) olduğundan ∮e·dl = ∫B·dS; yol gövdenin içinde 32 mm'lik kare, üç düzlem.
  const M = 8, step = header.grid.step, middle = [51, -143, -1];
  for (const placement of PLACEMENTS) {
    const E = file.fields(placement, "E", "volume", 1).re, B = file.fields(placement, "B", "volume", 1).re;
    header.coils.forEach((_, k) => {
      const loop = [], flux = [];
      for (const n of [0, 1, 2]) {
        const u = (n + 1) % 3, w = (n + 2) % 3;
        const id = (a, b) => {
          const p = [...middle];
          p[u] += step * (a - M / 2);
          p[w] += step * (b - M / 2);
          const i = place.get(p.join());
          assert.notEqual(i, undefined, `${p} gövdenin dışında`);
          return i;
        };
        let around = 0, through = 0;
        for (let j = 0; j <= M; j++) {
          const end = j === 0 || j === M ? 0.5 : 1;
          around += end * (E[k][3 * id(j, 0) + u] + E[k][3 * id(M, j) + w] - E[k][3 * id(j, M) + u] - E[k][3 * id(0, j) + w]);
          for (let i = 0; i <= M; i++) through += end * (i === 0 || i === M ? 0.5 : 1) * B[k][3 * id(i, j) + n];
        }
        loop.push((around * step) / 1e6 / (2 * Math.PI)); // mV/m · mm → V, /Hz → Wb
        flux.push((through * step * step) / 1e9); // mT · mm² → Wb
      }
      assert.ok(norm(loop.map((v, c) => v - flux[c])) < 0.02 * norm(flux), `${placement} bobin ${k + 1}: ${loop} ↔ ${flux}`);
    });
  }
});

test("kedinin kesitinden geçen net akım sıfır (akım deriden çıkmaz)", () => {
  for (const placement of PLACEMENTS) {
    const E = file.fields(placement, "E", "volume", 1).re;
    header.coils.forEach((_, k) => {
      for (const [c, plane] of [[0, 51], [0, -1], [1, -143], [2, -1]]) {
        let net = 0, all = 0;
        volume.forEach((p, i) => {
          if (p[c] !== plane) return;
          net += E[k][3 * i + c];
          all += norm(at(E[k], i));
        });
        assert.ok(all > 0 && Math.abs(net) < 0.03 * all, `${placement} bobin ${k + 1} ${"xyz"[c]}=${plane}: net ${net}, toplam ${all}`);
      }
    });
  }
});

test("sıfır akım sıfır alan; alan akımla, E frekansla doğru orantılı; zıt fazlar birbirini götürür", () => {
  for (const placement of PLACEMENTS) for (const quantity of ["B", "E"]) for (const where of ["surface", "volume"]) {
    const get = (coils, frequency = 100) => file.magnitude({ placement, quantity, where, frequency, coils });
    assert.equal(get(only(-1)).length, header.points[where]);
    assert.ok(get(only(-1)).every((v) => v === 0) && get(only(2, { current: 0 })).every((v) => v === 0));
    const one = get(only(2)), three = get(only(2, { current: 3, phase: 40 })), fast = get(only(2), 250), field = file.fields(placement, quantity, where, 100).re[2];
    for (let i = 0; i < one.length; i += 997) {
      assert.ok(one[i] > 0 && Math.abs(one[i] - norm(at(field, i))) < 1e-6 * one[i]);
      assert.ok(Math.abs(three[i] - 3 * one[i]) < 1e-9 * three[i]);
      assert.ok(Math.abs(fast[i] - (quantity === "E" ? 2.5 : 1) * one[i]) < 1e-9 * fast[i]);
    }
  }
  const pair = (phase) => file.magnitude({ placement: "coils", quantity: "E", where: "volume", frequency: 100, coils: only(-1).map((c, i) => ({ ...c, on: i < 2, phase: i ? phase : 0 })) });
  const [a, b] = [0, 1].map((k) => file.fields("coils", "E", "volume", 100).re[k]), [together, against, quarter] = [0, 180, 90].map(pair);
  for (let i = 0; i < volume.length; i += 997) {
    const [p, q] = [at(a, i), at(b, i)];
    assert.ok(Math.abs(together[i] - norm(p.map((v, c) => v + q[c]))) < 1e-5 * (norm(p) + norm(q)));
    assert.ok(Math.abs(against[i] - norm(p.map((v, c) => v - q[c]))) < 1e-5 * (norm(p) + norm(q)));
    assert.ok(Math.abs(quarter[i] - Math.hypot(norm(p), norm(q))) < 1e-5 * (norm(p) + norm(q)));
  }
});

test("noktalar tanınır; değişen sahne ve bozuk dosya reddedilir", async () => {
  const moved = volume.map((p, i) => (i === 40000 ? [p[0], p[1] + 0.1, p[2]] : p));
  const skin = readSurface();
  assert.equal(file.matches(skin, volume), true);
  assert.equal(file.matches(skin, moved), false);
  assert.equal(file.matches(skin.slice(1), volume), false);
  assert.equal(file.matches(skin.map(([x, y, z]) => [x, y, z + 0.05]), volume), false);
  const broken = (edit) => {
    const copy = Buffer.from(bytes);
    edit(copy);
    return decodeUnitFields(buffer(copy));
  };
  await assert.rejects(broken((b) => b.write("X", 0)), /tanınmayan dosya/);
  await assert.rejects(broken((b) => b.write('"version":2', 13)), /sürüm 2/);
  const claim = (key, count) => broken((b) => b.write(`"${key}":${count}`, b.indexOf(`"${key}":${header.points[key]}`)));
  await assert.rejects(claim("surface", 5425), /gövde kısa/);
  await assert.rejects(claim("surface", 5423), /gövde uzun/);
  await assert.rejects(claim("volume", 74806), /nokta sayısı/);
  await assert.rejects(broken((b) => (b[headerEnd + 5000] ^= 0xff)));
  await assert.rejects(decodeUnitFields(buffer(bytes.subarray(0, bytes.length - 1000))));
});

/** Yüzey noktaları gövdede maskeden sonra: üç eksen, 24'lü halka farkları (bağımsız okuma). */
function readSurface() {
  const count = header.points.surface, start = Math.ceil(header.grid.shape.reduce((a, b) => a * b) / 8);
  const axes = [0, 1, 2].map((c) => {
    const q = new Array(count);
    for (let i = 0; i < count; i++) {
      const folded = raw[start + 2 * c * count + i] + 256 * raw[start + (2 * c + 1) * count + i];
      const value = (folded % 2 ? -(folded + 1) / 2 : folded / 2) + (q[i - 1] ?? 0) + (q[i - 24] ?? 0) - (q[i - 25] ?? 0);
      q[i] = (value << 16) >> 16;
    }
    return q;
  });
  return Array.from({ length: count }, (_, i) => axes.map((q) => q[i] / 100));
}
