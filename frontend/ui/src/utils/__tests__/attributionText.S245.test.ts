// Author: mertaygn, cglrgrkn
/** 2.4.5 #18 — etkenin yönü okla değil sözle: 39,5 °C ölçülen hayvanda "Ateş ↓" ateşi düştü diye okunuyordu. */
import i18n, { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { attributionText } from "@/utils/attributionText";

const write = (...items: [string, number][]): string => attributionText(i18n.t, items.map(([name, attribution]) => ({ name, attribution })));

it("KRİTİK: karara karşı etken sözle ayrılır; ok yok, sıra korunur", () => {
  expect(write(["Öksürük", 0.6], ["Ateş", -0.4], ["Süre", 0.2], ["Nabız", -0.1])).toBe("Öksürük, Süre · Karşı yönde: Ateş, Nabız");
  expect(write(["Öksürük", 0.6], ["Süre", 0])).toBe("Öksürük, Süre");
  expect(write(["Ateş", -0.4])).toBe("Karşı yönde: Ateş");
});

it("İngilizce", async () => {
  __bayrakTestiAyarla(true);
  await dilSec("en", { setItem: async () => undefined });
  expect(write(["Cough", 0.6], ["Temperature", -0.4])).toBe("Cough · Pointing the other way: Temperature");
  await dilSec("tr", { setItem: async () => undefined });
  __bayrakTestiAyarla(null);
});
