// Author: mertaygn, cglrgrkn
import i18n from "i18next";
import { ageText, animalDetails } from "@/utils/animalDetails";

const t = i18n.t;
afterEach(async () => { await i18n.changeLanguage("tr"); });

it("62 (Y806) yaş: ay, yaş, ondalık; sayı olmayan eski kayıt yazıldığı gibi, boş kayıt boş", () => {
  expect(ageText(t, "0.33")).toBe("4 ay");
  expect(ageText(t, "0.01")).toBe("1 ay");
  expect(ageText(t, "2.5")).toBe("2,5 yaş");
  expect(ageText(t, "2,5")).toBe("2,5 yaş");
  expect(ageText(t, "0")).toBe("0 yaş");
  expect(ageText(t, "yavru")).toBe("yavru");
  expect(ageText(t, "-1")).toBe("-1");
  expect(ageText(t, null)).toBe("");
});

it("tür · kilo · yaş; yazılmamış alan atlanır, sayı olmayan kilo yazıldığı gibi", () => {
  expect(animalDetails(t, { species: "Kedi", weight: "5.1", age: "9" })).toBe("Kedi · 5,1 kg · 9 yaş");
  expect(animalDetails(t, { species: "Tavşan", weight: "~2", age: "" })).toBe("Tavşan · ~2 kg");
  expect(animalDetails(t, { species: "Kedi", breed: " Tekir ", weight: "5.1", age: "9" })).toBe("Kedi · Tekir · 5,1 kg · 9 yaş");
  expect(animalDetails(t, { species: "Kedi", breed: null })).toBe("Kedi");
  expect(animalDetails(t, {})).toBe("");
});

it("İngilizcede tür çevrilir, ondalık nokta", async () => {
  await i18n.changeLanguage("en");
  expect(animalDetails(t, { species: "Kedi", weight: "5,1", age: "1" })).toBe("Cat · 5.1 kg · 1 year");
});
