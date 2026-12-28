// Author: mertaygn, cglrgrkn
/** BG79 (Y777): "Boncuk'un seansı yarıda kaldı" — ekin ünlü uyumu ve ek kurulamayan adlar. */
import { _etkinDiliAyarla } from "@/i18n/durum";
import { genitive } from "@/utils/genitive";

afterEach(() => {
  _etkinDiliAyarla("tr");
});

it.each([
  ["Boncuk", "Boncuk'un"], ["Pamuk", "Pamuk'un"], ["Duman", "Duman'ın"], ["Tekir", "Tekir'in"], ["Sütlü", "Sütlü'nün"], ["Kedi", "Kedi'nin"],
  ["Paşa", "Paşa'nın"], ["Limon", "Limon'un"], ["Gölge", "Gölge'nin"], ["Köpük", "Köpük'ün"], ["Arzu", "Arzu'nun"], ["ISIRGAN", "ISIRGAN'ın"],
  ["FISTIK", "FISTIK'ın"], ["PATİ", "PATİ'nin"], ["Hâle", "Hâle'nin"], ["Rûhî", "Rûhî'nin"],
])("%s → %s", (ad, beklenen) => {
  expect(genitive(ad)).toBe(beklenen);
});

it.each(["Örnek 12", "TRT", "A-1", "", "(adsız)"])("ek kurulamaz: '%s' → null", (ad) => {
  expect(genitive(ad)).toBeNull();
});

it("İngilizce arayüzde 's; harfle bitmeyen adda yine null", () => {
  _etkinDiliAyarla("en");
  expect(genitive("Boncuk")).toBe("Boncuk's");
  expect(genitive("TRT")).toBe("TRT's");
  expect(genitive("Örnek 12")).toBeNull();
});
