// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #49 — programda şifre kutusunda iki göz vardı: bizim düğmemiz ve pencerenin (Edge / WebView2) kendi gözü. Kutunun kendi düğmesi
 * varken tarayıcınınki çizilmez; düğmesiz kutuda (hesap silme, PIN) tarayıcınınki kalır.
 */
import fs from "fs";
import os from "os";
import path from "path";

let dir: string;
let cwd: string;
beforeEach(() => {
  cwd = process.cwd();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "s49-postexport-"));
  process.chdir(dir);
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  fs.mkdirSync("dist");
  fs.writeFileSync(path.join("dist", "index.html"), '<!DOCTYPE html><html lang="en"><head><title>x</title></head><body></body></html>');
});
afterEach(() => {
  process.chdir(cwd);
  fs.rmSync(dir, { recursive: true, force: true });
  jest.restoreAllMocks();
});
const run = () => {
  jest.isolateModules(() => { require("../postexport-web.js"); });
  return fs.readFileSync(path.join("dist", "index.html"), "utf8");
};

it("KRİTİK: yanında bizim düğmemiz olan kutuda tarayıcının gözü gizli; kural başlıkta ve bir kez", () => {
  run();
  const html = run();
  expect(html.split("input:not(:last-child)::-ms-reveal { display: none; }")).toHaveLength(2);
  expect(html.indexOf("::-ms-reveal")).toBeLessThan(html.indexOf("</head>"));
});

it("KRİTİK (göz PC 7): kamera önizlemesi aynalanmaz; kural başlıkta ve bir kez", () => {
  run();
  const html = run();
  expect(html.split("video { transform: none !important; }")).toHaveLength(2);
  expect(html.indexOf("video { transform")).toBeLessThan(html.indexOf("</head>"));
});
