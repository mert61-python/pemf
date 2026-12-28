// Author: mertaygn, cglrgrkn
/**
 * DA-58 (sahip Y771 (4)): eşleştirme kodunun karekodu — cihaz ekranında çizilir, telefon kamerayla okur. Elle kod girme KALIR.
 *
 * Yeni bağımlılık yok: içerik sabit ve kısa ("PEMFVET:" + kod ≤ 16 karakter) → tek boy yeter: sürüm 1 (21 × 21), alfasayısal, hata düzeltme M
 * (20 karakter), maske hep 0 (standardın ceza puanıyla seçmek okunmayı artırmadı — ikişer bin kodla OpenCV'de ölçüldü). Öncek: telefon başka bir
 * karekodu (Wi-Fi'ninki, bir ilaç kutusu) eşleştirme kodu sanmaz. Karekod koddan fazlasını TAŞIMAZ (adres, kimlik yok) — ekranda zaten yazan
 * kodun kendisidir.
 */
export const QR_SIZE = 21;
const PREFIX = "PEMFVET:";
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
const CODE = /^[0-9A-Z]{4,8}$/;
const DATA_BYTES = 16;
const EC_BYTES = 10;

/** Okunan karekod metni → eşleştirme kodu; PEMF Vet karekodu değilse `null`. */
export function readPairingQr(text: string): string | null {
  const value = text.trim().toUpperCase();
  const code = value.slice(PREFIX.length);
  return value.startsWith(PREFIX) && CODE.test(code) ? code : null;
}

/** Alfasayısal kip: ikişer karakter 11 bit, tek kalan 6 bit; sonlandırıcı + dolgu baytları. */
function dataBytes(text: string): number[] {
  let bits = "0010" + text.length.toString(2).padStart(9, "0");
  for (let i = 0; i < text.length; i += 2) {
    const first = ALPHABET.indexOf(text[i]);
    bits += i + 1 < text.length
      ? (first * 45 + ALPHABET.indexOf(text[i + 1])).toString(2).padStart(11, "0")
      : first.toString(2).padStart(6, "0");
  }
  bits += "0000";
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const bytes = (bits.match(/.{8}/g) as string[]).map((b) => parseInt(b, 2));
  for (let pad = 0xec; bytes.length < DATA_BYTES; pad ^= 0xec ^ 0x11) bytes.push(pad);
  return bytes;
}

/** GF(256), indirgeyici 0x11D. */
function multiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((y >>> i) & 1) * x);
  return z;
}

/** Reed–Solomon kalanı (hata düzeltme baytları). */
function errorBytes(data: number[]): number[] {
  const divisor = [...Array(EC_BYTES - 1).fill(0), 1] as number[];
  for (let i = 0, root = 1; i < EC_BYTES; i++, root = multiply(root, 2)) {
    for (let j = 0; j < EC_BYTES; j++) divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  const rest = Array(EC_BYTES).fill(0) as number[];
  for (const b of data) {
    const factor = b ^ (rest.shift() as number);
    rest.push(0);
    divisor.forEach((d, i) => { rest[i] ^= multiply(d, factor); });
  }
  return rest;
}

/** Kod → `matrix[satır][sütun]` (true = koyu). Karekoda sığmayan / tanınmayan kodda `null` (ekranda yalnız yazı kalır). */
export function pairingQrMatrix(rawCode: string): boolean[][] | null {
  const code = rawCode.trim().toUpperCase();
  if (!CODE.test(code)) return null;
  const data = dataBytes(PREFIX + code);
  const stream = [...data, ...errorBytes(data)];
  const last = QR_SIZE - 1;
  const m: boolean[][] = Array.from({ length: QR_SIZE }, () => Array(QR_SIZE).fill(false));

  // Köşe gözleri + zamanlama çizgileri.
  for (let r = 0; r < QR_SIZE; r++) {
    for (let c = 0; c < QR_SIZE; c++) {
      const eye = [[3, 3], [3, last - 3], [last - 3, 3]].map(([y, x]) => Math.max(Math.abs(r - y), Math.abs(c - x))).find((d) => d <= 4);
      if (eye !== undefined) m[r][c] = eye <= 3 && eye !== 2;
      else if (r === 6 || c === 6) m[r][c] = (r + c) % 2 === 0;
    }
  }

  // Biçim bilgisi (hata düzeltme M + maske 0) iki kez; sabit koyu modül.
  const format = 0x5412;
  const bit = (i: number) => ((format >>> i) & 1) === 1;
  for (let i = 0; i < 15; i++) {
    if (i < 8) {
      m[i < 6 ? i : i + 1][8] = bit(i);
      m[8][last - i] = bit(i);
    } else {
      m[8][i === 8 ? 7 : 14 - i] = bit(i);
      m[QR_SIZE - 15 + i][8] = bit(i);
    }
  }
  m[QR_SIZE - 8][8] = true;

  // Veri: sağdan sola ikişer sütun, bir yukarı bir aşağı; zamanlama sütunu (6) atlanır.
  let n = 0;
  for (let right = last; right > 0; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < QR_SIZE; step++) {
      const r = upward ? last - step : step;
      for (const c of [right, right - 1]) {
        const reserved = r === 6 || (r < 9 && (c < 9 || c > last - 8)) || (r > last - 8 && c < 9);
        if (reserved) continue;
        const dark = ((stream[n >>> 3] >>> (7 - (n & 7))) & 1) === 1;
        m[r][c] = dark !== ((r + c) % 2 === 0);
        n += 1;
      }
    }
  }
  return m;
}
