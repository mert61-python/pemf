// Author: mertaygn, cglrgrkn
/** Tür kayıtta seçildiği dilde durur; ekranda etkin dilde yazılır (tasarım s. 171: "Cat · Tabby"). Bilinmeyen tür olduğu gibi kalır. */
import i18n from "i18next";
import "@/i18n";
import { speciesKey, speciesLabel, speciesNames } from "@/utils/species";

afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK: 'Kedi' kaydı İngilizcede 'Cat', 'Dog' kaydı Türkçede 'Köpek'; harf ve boşluk fark etmez", async () => {
  expect([speciesLabel(i18n.t, "Kedi"), speciesLabel(i18n.t, " kedi "), speciesLabel(i18n.t, "Dog")]).toEqual(["Kedi", "Kedi", "Köpek"]);
  await i18n.changeLanguage("en");
  expect([speciesLabel(i18n.t, "Kedi"), speciesLabel(i18n.t, "KÖPEK"), speciesLabel(i18n.t, "cat")]).toEqual(["Cat", "Dog", "Cat"]);
});

it("araştırma türleri de tanınır; her türün iki dildeki adı aynı türe çözülür", () => {
  for (const key of ["cat", "dog", "phantom", "petri", "tissue"] as const) expect(speciesNames(key).map(speciesKey)).toEqual([key, key]);
});

it("KARŞIT: bilinmeyen tür çevrilmez, boş tür boş kalır", async () => {
  await i18n.changeLanguage("en");
  expect([speciesLabel(i18n.t, " Tavşan "), speciesLabel(i18n.t, ""), speciesLabel(i18n.t, null), speciesLabel(i18n.t, undefined)]).toEqual(["Tavşan", "", "", ""]);
  expect([speciesKey("Tavşan"), speciesKey(""), speciesKey(undefined)]).toEqual([null, null, null]);
});
