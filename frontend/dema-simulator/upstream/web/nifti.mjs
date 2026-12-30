const scalarTypes = new Map([
  [2, [1, "getUint8"]], [4, [2, "getInt16"]], [8, [4, "getInt32"]],
  [16, [4, "getFloat32"]], [256, [1, "getInt8"]], [512, [2, "getUint16"]], [768, [4, "getUint32"]],
  [64, [8, "getFloat64"]],
]);
const maxVoxels = 160_000_000;

function orientedAxes(header, little, shape, spacing, factor) {
  const float = offset => header.getFloat32(offset, little);
  let matrix;
  let origin;
  if (header.getInt16(254, little) > 0) {
    matrix = Array.from({ length: 3 }, (_, row) => Array.from({ length: 3 }, (_, col) => factor * float(280 + row * 16 + col * 4)));
    origin = [292, 308, 324].map(offset => factor * float(offset));
  } else if (header.getInt16(252, little) > 0) {
    let [b, c, d] = [256, 260, 264].map(float);
    const magnitude = Math.hypot(b, c, d);
    if (!Number.isFinite(magnitude)) return spatialAxes(shape, spacing);
    const a = Math.sqrt(Math.max(0, 1 - magnitude * magnitude));
    if (magnitude > 1) [b, c, d] = [b / magnitude, c / magnitude, d / magnitude];
    const widths = [spacing[0], spacing[1], spacing[2] * (float(76) < 0 ? -1 : 1)];
    matrix = [
      [a*a + b*b - c*c - d*d, 2*(b*c - a*d), 2*(b*d + a*c)],
      [2*(b*c + a*d), a*a + c*c - b*b - d*d, 2*(c*d - a*b)],
      [2*(b*d - a*c), 2*(c*d + a*b), a*a + d*d - b*b - c*c],
    ].map(row => row.map((value, index) => value * widths[index]));
    origin = [268, 272, 276].map(offset => factor * float(offset));
  }
  return spatialAxes(shape, spacing, matrix, origin);
}

export function spatialAxes(shape, spacing, matrix, origin) {
  const fallback = () => ({ anatomical: false, axes: spacing.map((size, index) => ({ index, sign: 1, size, origin: 0 })) });
  if (!matrix) return fallback();
  const axes = [];
  for (const [rowIndex, row] of matrix.entries()) {
    const index = row.reduce((largest, value, position) => Math.abs(value) > Math.abs(row[largest]) ? position : largest, 0);
    const step = row[index];
    const size = Math.abs(step);
    if (!Number.isFinite(size) || size < 1e-8 || !Number.isFinite(origin[rowIndex]) ||
        row.some((value, position) => position !== index && !(Math.abs(value) <= 1e-4 * size)) ||
        axes.some(axis => axis.index === index)) return fallback();
    axes.push({ index, size, sign: Math.sign(step), origin: origin[rowIndex] + (step < 0 ? step * (shape[index] - 1) : 0) });
  }
  return { anatomical: true, axes };
}

async function withVolumeReader(stream, format, decode) {
  const reader = stream.getReader();
  let chunk = new Uint8Array();
  let start = 0;
  async function read(target) {
    let filled = 0;
    while (filled < target.length) {
      if (start === chunk.length) {
        const next = await reader.read();
        if (next.done) throw Error(`${format} dosyası eksik veya kesilmiş.`);
        chunk = next.value;
        start = 0;
      }
      const length = Math.min(chunk.length - start, target.length - filled);
      target.set(chunk.subarray(start, start + length), filled);
      start += length;
      filled += length;
    }
  }
  async function end() {
    // Reaching EOF also checks the checksum of gzip streams.
    if (start !== chunk.length || !(await reader.read()).done) throw Error(`${format} boyutları dosya içeriğiyle uyuşmuyor.`);
  }
  try {
    return await decode(read, end);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function readNiftiLabels(stream) {
  return readNifti(stream, false);
}

export function readNiftiCT(stream) {
  return readNifti(stream, true);
}

function readNifti(stream, intensity) {
  return withVolumeReader(stream, "NIfTI", async (read, end) => {
    const bytes = new Uint8Array(352);
    await read(bytes);
    const header = new DataView(bytes.buffer);
    const little = header.getInt32(0, true) === 348;
    if (header.getInt32(0, little) !== 348 || bytes[344] !== 110 || bytes[345] !== 43 || bytes[346] !== 49) {
      throw Error("Tek dosyalı NIfTI-1 biçiminde bir .nii veya .nii.gz seçin.");
    }
    const shape = [42, 44, 46].map(offset => header.getInt16(offset, little));
    const count = shape.reduce((product, size) => product * size, 1);
    if (header.getInt16(40, little) !== 3 || shape.some(size => size < 1 || size > 2048) || count > maxVoxels) {
      throw Error("Bir 3B hacim seçin. En fazla 160 milyon voksel desteklenir.");
    }
    const units = bytes[123] & 7;
    const factor = [undefined, 1000, 1, 0.001][units];
    const spacing = [80, 84, 88].map(offset => factor * Math.abs(header.getFloat32(offset, little)));
    if (spacing.some(size => !Number.isFinite(size) || size <= 0)) throw Error("Fiziksel voksel aralığı dosyada bulunamadı.");
    const offset = header.getFloat32(108, little);
    const type = scalarTypes.get(header.getInt16(70, little));
    if (!type || header.getInt16(72, little) !== 8 * type[0]) throw Error("NIfTI veri türü desteklenmiyor.");
    const [width, getter] = type;
    const slope = header.getFloat32(112, little);
    const intercept = header.getFloat32(116, little);
    if (!intensity && slope !== 0 && (slope !== 1 || intercept !== 0)) throw Error("Ölçeklenmemiş bir doku etiket haritası seçin.");
    if (!Number.isInteger(offset) || offset < bytes.length || offset > 16 * 1024 * 1024) throw Error("NIfTI veri konumu geçersiz.");

    const block = new Uint8Array(65536 * width);
    for (let remaining = offset - bytes.length; remaining > 0;) {
      const skip = Math.min(remaining, block.length);
      await read(block.subarray(0, skip));
      remaining -= skip;
    }
    const geometry = { shape, spacing, ...orientedAxes(header, little, shape, spacing, factor) };
    if (intensity) {
      // Some NIfTI writers encode absent scaling as NaN instead of zero.
      const scaled = Number.isFinite(slope) && slope !== 0;
      if (scaled && !Number.isFinite(intercept)) throw Error("NIfTI yoğunluk ölçeği geçersiz.");
      return readIntensities(read, end, geometry, type, little, scaled ? slope : 1, scaled ? intercept : 0);
    }
    const view = new DataView(block.buffer);
    const volume = new Uint8Array(count);
    const counts = new Uint32Array(256);
    const lower = shape.slice();
    const upper = [-1, -1, -1];
    const row = shape[0];
    const plane = row * shape[1];
    for (let begin = 0; begin < count; begin += 65536) {
      const length = Math.min(count - begin, 65536);
      await read(block.subarray(0, length * width));
      for (let i = 0; i < length; i++) {
        const value = view[getter](i * width, little);
        if (value === 0) continue;
        if (!Number.isInteger(value) || value < 0 || value > 255) throw Error("Doku etiketleri 0–255 arasında tam sayı olmalıdır.");
        const index = begin + i;
        volume[index] = value;
        counts[value]++;
        const x = index % row;
        const y = Math.floor(index / row) % shape[1];
        const z = Math.floor(index / plane);
        if (x < lower[0]) lower[0] = x;
        if (y < lower[1]) lower[1] = y;
        if (z < lower[2]) lower[2] = z;
        if (x > upper[0]) upper[0] = x;
        if (y > upper[1]) upper[1] = y;
        if (z > upper[2]) upper[2] = z;
      }
    }
    await end();
    const labels = Array.from(counts.keys()).filter(id => counts[id] > 0).map(id => ({ id, count: counts[id] }));
    if (!labels.length) throw Error("Hacimde arka plan dışında doku etiketi bulunamadı.");
    for (const axis of geometry.axes) {
      const max = shape[axis.index] - 1;
      const minLabel = axis.sign > 0 ? lower[axis.index] : max - upper[axis.index];
      const maxLabel = axis.sign > 0 ? upper[axis.index] : max - lower[axis.index];
      const padding = Math.max(1, Math.ceil(0.5 / axis.size));
      axis.low = Math.max(0, minLabel - padding);
      axis.high = Math.min(max, maxLabel + padding);
    }
    return { ...geometry, volume, labels };
  });
}

const rawTypes = {
  getUint8: Uint8Array, getInt8: Int8Array, getInt16: Int16Array, getUint16: Uint16Array,
  getInt32: Int32Array, getUint32: Uint32Array, getFloat32: Float32Array, getFloat64: Float64Array,
};

async function readIntensities(read, end, geometry, [width, getter], little, slope = 1, intercept = 0) {
  const { axes, shape } = geometry;
  const count = shape.reduce((product, size) => product * size, 1);
  if (shape.length !== 3 || shape.some(size => !Number.isInteger(size) || size < 1 || size > 2048) ||
      count > maxVoxels || count * width > 352 * 1024 * 1024) {
    throw Error("BT hacmi çok büyük veya geçersiz. Daha küçük bir 3B hacim seçin.");
  }
  const bytes = new Uint8Array(65536 * width);
  const view = new DataView(bytes.buffer);
  const ArrayType = rawTypes[getter];
  const volume = new ArrayType(count);
  for (let begin = 0; begin < count; begin += 65536) {
    const length = Math.min(count - begin, 65536);
    await read(bytes.subarray(0, length * width));
    for (let i = 0; i < length; i++) volume[begin + i] = view[getter](i * width, little);
  }
  await end();

  const sample = [];
  const stride = Math.max(1, Math.floor(count / 16000));
  for (let i = Math.floor(stride / 2); i < count; i += stride) {
    const value = volume[i] * slope + intercept;
    if (Number.isFinite(value)) sample.push(value);
  }
  if (!sample.length) throw Error("BT hacminde görüntülenebilir yoğunluk değeri bulunamadı.");
  sample.sort((a, b) => a - b);
  let low = sample[Math.floor((sample.length - 1) * 0.02)];
  let high = sample[Math.ceil((sample.length - 1) * 0.995)];
  if (low === high) {
    low = sample[0];
    high = sample.at(-1);
  }
  const window = low < high ? [low, high] : [low - 0.5, high + 0.5];
  for (const axis of axes) {
    axis.low = 0;
    axis.high = shape[axis.index] - 1;
  }
  return { ...geometry, volume, window, slope, intercept };
}

const nrrdTypeNames = [
  [2, /^(uchar|unsigned char|uint8(?:_t)?)$/], [256, /^(char|signed char|int8(?:_t)?)$/],
  [4, /^(short(?: int)?|signed short(?: int)?|int16(?:_t)?)$/], [512, /^(ushort|unsigned short(?: int)?|uint16(?:_t)?)$/],
  [8, /^(int|signed(?: int)?|int32(?:_t)?)$/], [768, /^(uint|unsigned(?: int)?|uint32(?:_t)?)$/],
  [16, /^float$/], [64, /^double$/],
];

function nrrdGeometry(fields) {
  const shape = (fields.get("sizes") ?? "").split(/\s+/).map(Number);
  const units = fields.get("space units")?.match(/"[^"\n]*"/g)?.map(unit => unit.slice(1, -1)) ?? ["mm", "mm", "mm"];
  const unitFactors = new Map([["mm", 1], ["cm", 10], ["m", 1000], ["um", 0.001], ["µm", 0.001]]);
  const factors = units.map(unit => unitFactors.get(unit));
  const vector = text => text.slice(1, -1).split(",").map(Number);
  const directions = fields.get("space directions")?.match(/\([^()]+\)|none/gi)?.map(vector);
  if (factors.length !== 3 || factors.some(value => value === undefined) ||
      (directions && (directions.length !== 3 || directions.some(axis => axis.length !== 3)))) {
    throw Error("NRRD voksel aralığı veya birimi geçersiz.");
  }
  const spacing = directions ? directions.map(axis => Math.hypot(...axis.map((step, row) => step * factors[row]))) :
    (fields.get("spacings") ?? "").split(/\s+/).map((step, axis) => Number(step) * factors[axis]);
  if (spacing.length !== 3 || spacing.some(size => !Number.isFinite(size) || size <= 0)) throw Error("NRRD voksel aralığı geçersiz.");

  const space = fields.get("space")?.toLowerCase();
  const signs = ["left-posterior-superior", "lps"].includes(space) ? [-1, -1, 1] :
    ["right-anterior-superior", "ras"].includes(space) ? [1, 1, 1] : null;
  const originText = fields.get("space origin");
  const origin = originText ? vector(originText) : [0, 0, 0];
  if (directions && signs) {
    const scale = signs.map((sign, row) => sign * factors[row]);
    const matrix = scale.map((factor, row) => directions.map(axis => axis[row] * factor));
    return { shape, spacing, ...spatialAxes(shape, spacing, matrix, scale.map((factor, row) => origin[row] * factor)) };
  }
  return { shape, spacing, ...spatialAxes(shape, spacing) };
}

export async function readNrrdCT(file) {
  const firstBytes = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const separator = /\r?\n\r?\n/.exec(new TextDecoder("latin1").decode(firstBytes));
  if (!separator) throw Error("NRRD başlığı eksik veya desteklenmiyor.");
  const [magic, ...lines] = new TextDecoder().decode(firstBytes.subarray(0, separator.index)).split(/\r?\n/);
  if (!/^NRRD000[1-5]$/.test(magic)) throw Error("Geçerli bir NRRD dosyası seçin.");
  const fields = new Map();
  for (const line of lines) {
    const field = /^([^#:][^:]*):\s*(?![=])(.+)$/.exec(line);
    if (field && !line.includes(":=")) fields.set(field[1].trim().toLowerCase(), field[2].trim());
  }
  if (fields.get("dimension") !== "3" || fields.has("data file") || fields.has("datafile") ||
      Number(fields.get("line skip") ?? 0) !== 0 || Number(fields.get("byte skip") ?? 0) !== 0) {
    throw Error("Tek dosyalı, 3B bir NRRD hacmi seçin.");
  }
  const typeName = (fields.get("type") ?? "").toLowerCase().replace(/\s+/g, " ");
  const typeCode = nrrdTypeNames.find(([, name]) => name.test(typeName))?.[0];
  const type = scalarTypes.get(typeCode);
  const endian = fields.get("endian")?.toLowerCase();
  if (!type || (type[0] > 1 && !["little", "big"].includes(endian))) throw Error("NRRD veri türü veya bayt sırası desteklenmiyor.");

  const encoding = fields.get("encoding")?.toLowerCase();
  if (!["raw", "gz", "gzip"].includes(encoding)) throw Error("Ham veya gzip sıkıştırmalı bir NRRD dosyası seçin.");
  const geometry = nrrdGeometry(fields);
  const payload = file.slice(separator.index + separator[0].length).stream();
  const stream = encoding === "raw" ? payload : payload.pipeThrough(new DecompressionStream("gzip"));
  return withVolumeReader(stream, "NRRD", (read, end) => readIntensities(read, end, geometry, type, endian === "little"));
}

export const slicePlanes = [[0, 1, 2], [0, 2, 1], [1, 2, 0]];

export function voxelSlice(study, plane, position) {
  const { volume, shape, axes } = study;
  const [horizontal, vertical, depth] = slicePlanes[plane].map(axis => axes[axis]);
  if (!Number.isInteger(position) || position < depth.low || position > depth.high) throw Error("Kesit konumu geçersiz.");
  const strides = [1, shape[0], shape[0] * shape[1]];
  function offset(axis, index) {
    const voxel = axis.sign > 0 ? index : shape[axis.index] - 1 - index;
    return voxel * strides[axis.index];
  }
  const width = horizontal.high - horizontal.low + 1;
  const height = vertical.high - vertical.low + 1;
  const pixels = new volume.constructor(width * height);
  const depthOffset = offset(depth, position);
  const firstColumn = offset(horizontal, horizontal.low);
  const increment = strides[horizontal.index] * horizontal.sign;
  for (let y = 0; y < height; y++) {
    let index = depthOffset + offset(vertical, vertical.high - y) + firstColumn;
    for (let x = 0; x < width; x++, index += increment) pixels[y * width + x] = volume[index];
  }
  return { pixels, width, height, spacing: [horizontal.size, vertical.size], mm: depth.origin + position * depth.size };
}
