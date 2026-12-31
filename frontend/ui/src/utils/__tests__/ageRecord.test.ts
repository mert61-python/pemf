// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Y806: yaşı birimiyle ("2 yıl") yazılmış eski kayıt her ekranda «2 yaş» okunur; kayıt değişmez. Aynı tablo raporda da sınanır
 * (`test_INCE22_31_pdf_age_and_weight_stored_format.py`).
 */
import i18n from "i18next";
import { yasMetni } from "@/screens/PatientScreen";
import { animalDetails } from "@/utils/animalDetails";
import { ageYears } from "@/utils/ageRecord";
import { ageText } from "@/utils/ageWeightText";

const TABLE: [string, string, string][] = [
  ["2 yıl", "2 yaş", "2 years"],
  ["2 YIL", "2 yaş", "2 years"],
  ["2,5 yıl", "2,5 yaş", "2.5 years"],
  ["2yil", "2 yaş", "2 years"],
  ["1 yaş", "1 yaş", "1 year"],
  ["3 yaşında", "3 yaş", "3 years"],
  ["4 years old", "4 yaş", "4 years"],
  ["6 ay", "6 ay", "6 months"],
  ["18 ay", "1,5 yaş", "1.5 years"],
  ["1 yıl 6 ay", "1,5 yaş", "1.5 years"],
  ["yaklaşık 2 yıl", "yaklaşık 2 yaş", "yaklaşık 2 yaş"],
  ["2-3 yıl", "2-3 yaş", "2-3 yaş"],
  ["2 yıldır bizde", "2 yıldır bizde", "2 yıldır bizde"],
  ["yavru", "yavru", "yavru"],
  ["ay", "ay", "ay"],
  [",", ",", ","],
  ["-3", "-3", "-3"],
];

afterEach(() => i18n.changeLanguage("tr"));

it.each(TABLE)("KRİTİK: kayıtta «%s» → «%s» / «%s» (hasta kartı, seçili hayvan satırı, seans ekranı)", async (recorded, tr, en) => {
  for (const [language, expected] of [["tr", tr], ["en", en]] as const) {
    await i18n.changeLanguage(language);
    expect([yasMetni(recorded), ageText(recorded), animalDetails(i18n.t, { age: recorded })]).toEqual([expected, expected, expected]);
  }
});

it("yıl karşılığı: sayı aynen, birimli metin çevrilir, okunamayan ve boş kayıt yoktur", () => {
  expect(["0.33", "2,5", " 3 ", "4 ay", "1 yıl 3 ay"].map(ageYears)).toEqual([0.33, 2.5, 3, 0.33, 1.25]);
  expect([3, 0.33, 0].map(ageYears)).toEqual([3, 0.33, 0]);
  expect(["yavru", "-1", "", "  ", "yıl", null, undefined].map(ageYears)).toEqual(Array(7).fill(null));
});

it("KRİTİK: yaşı sayı olarak saklanmış kayıt da okunur, hasta listesi açılır", () => {
  const recorded = 3 as unknown as string;
  expect([yasMetni(recorded), ageText(recorded), animalDetails(i18n.t, { age: recorded })]).toEqual(["3 yaş", "3 yaş", "3 yaş"]);
});
