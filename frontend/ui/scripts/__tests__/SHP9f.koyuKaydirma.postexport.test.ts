/**
 * SHP-9 (f) — açık renkli kaydırma çubuğu koyu temada sırıtıyordu → bütün web arayüzü `color-scheme: dark` (tarayıcı kaydırma çubuğunu ve
 * yerli denetimleri koyu çizer). Dışa aktarılan `dist/index.html`e `<meta name="color-scheme" content="dark">` + `:root { color-scheme: dark }`
 * (ilk karede, betik yüklenmeden); varsa İKİNCİ kez eklenmez. Çalışma anı kolu (`app/_layout.tsx`) ayrı testte.
 * GERÇEK: betiğin kendisi + dosya sistemi (geçici dizin). SAHTE: process.exit / console.
 */
import fs from "fs";
import os from "os";
import path from "path";

let dizin: string;
let ilkCwd: string;

beforeEach(() => {
  ilkCwd = process.cwd();
  dizin = fs.mkdtempSync(path.join(os.tmpdir(), "shp9f-postexport-"));
  process.chdir(dizin);
  jest.spyOn(process, "exit").mockImplementation(((k?: number) => { throw new Error(`exit:${k}`); }) as never);
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  process.chdir(ilkCwd);
  fs.rmSync(dizin, { recursive: true, force: true });
  jest.restoreAllMocks();
});

const kos = () => jest.isolateModules(() => { require("../postexport-web.js"); });
const yaz = (html: string) => {
  fs.mkdirSync("dist", { recursive: true });
  fs.writeFileSync(path.join("dist", "index.html"), html);
};
const oku = () => fs.readFileSync(path.join("dist", "index.html"), "utf8");

it("KRITIK SHP-9 f: dışa aktarılan sayfa koyu renk şemasını İLK karede bildirir (meta + :root stili)", () => {
  yaz('<!DOCTYPE html><html lang="en"><head><title>x</title></head><body></body></html>');
  kos();
  const h = oku();
  expect(h).toContain('<meta name="color-scheme" content="dark">');
  expect(h).toMatch(/<style[^>]*>\s*:root\s*\{\s*color-scheme:\s*dark;?\s*\}\s*<\/style>/);
  expect(h.indexOf('name="color-scheme"')).toBeLessThan(h.indexOf("</head>"));
});

it("SHP-9 f: zaten varsa İKİNCİ kez eklenmez", () => {
  yaz('<!DOCTYPE html><html lang="en"><head><title>x</title></head><body></body></html>');
  kos();
  kos();
  const h = oku();
  expect(h.split('name="color-scheme"').length - 1).toBe(1);
  expect(h.split("color-scheme: dark").length - 1).toBe(1);
  expect(h.split("svg { flex-shrink: 0; }").length - 1).toBe(1);
});

it("çizgi simge uzun yazının yanında ezilmez: tarayıcı svg'yi küçültür, telefon küçültmez → sayfanın ortak kuralı", () => {
  // 320 px'te ölçüldü: kilit simgesi 17 yerine 4, ACİL DURDUR simgesi 20 yerine 17 px çiziliyordu
  yaz('<!DOCTYPE html><html lang="en"><head><title>x</title></head><body></body></html>');
  kos();
  expect(oku()).toMatch(/<style>svg \{ flex-shrink: 0; \}<\/style>[\s\S]*<\/head>/);
});
