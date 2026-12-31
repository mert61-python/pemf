/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GY-B1 (Y337 · istem 61 5b) — "Yazdır": baskı penceresi yalnız kod + talimatı basar (sayfanın geri kalanı baskıda GİZLİ) ve eklenen
 * düğümler baskıdan HEMEN sonra kaldırılır (kod DOM'da kalmaz) — baskı düşse bile.
 */
import { kurtarmaKodunuYazdir } from "@/utils/recoveryPrint";

afterEach(() => { document.body.innerHTML = ""; });

it("KRİTİK: baskı anında yalnız kod sayfası görünür, sonra DOM'dan silinir", () => {
  const gorulen: { metin: string; stil: string }[] = [];
  window.print = jest.fn(() => {
    const kutu = document.getElementById("pemf-kurtarma-baski");
    gorulen.push({ metin: kutu?.textContent ?? "", stil: document.body.querySelector("style")?.textContent ?? "" });
  });
  expect(kurtarmaKodunuYazdir("ABCDE-FGHIJ", "Kurtarma kodu", "Kasada saklayın")).toBe(true);
  expect(window.print).toHaveBeenCalledTimes(1);
  expect(gorulen[0].metin).toBe("Kurtarma koduABCDE-FGHIJKasada saklayın");
  expect(gorulen[0].stil).toContain("@media print { body > *:not(#pemf-kurtarma-baski) { display: none !important; }");
  expect(document.getElementById("pemf-kurtarma-baski")).toBeNull();
  expect(document.body.querySelector("style")).toBeNull();
});

it("baskı DÜŞSE de kod DOM'da kalmaz", () => {
  window.print = jest.fn(() => { throw new Error("yazıcı yok"); });
  expect(() => kurtarmaKodunuYazdir("ABCDE", "b", "t")).toThrow("yazıcı yok");
  expect(document.getElementById("pemf-kurtarma-baski")).toBeNull();
});

it("baskı işlevi olmayan ortamda hiçbir şey yapmaz", () => {
  const eski = window.print;
  // @ts-expect-error — baskısız kabuk benzetimi
  window.print = undefined;
  expect(kurtarmaKodunuYazdir("ABCDE", "b", "t")).toBe(false);
  expect(document.body.children.length).toBe(0);
  window.print = eski;
});
