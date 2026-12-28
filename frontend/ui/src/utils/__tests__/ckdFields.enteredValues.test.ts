// Author: mertaygn, cglrgrkn
/**
 * BG57 (kalan) + H4-2.3 — böbrek kaydının ayrıntısında "Girilen değerler" satırı okunur (alan kodu yok, formdaki sıra), 0 ile %1 arasındaki
 * olasılık "%0" diye yazılmaz. PDF ile aynı söz: `ai.rapor.girilenDegerler`, `ai.rapor.yuzdeAlti`.
 */
import i18n from "i18next";

import { cleanDetail, detailRows, yuzdeMetni } from "@/utils/aiDetail";
import { ckdDegerleri, ckdEtiket } from "@/utils/ckdFields";

const satir = (o: Record<string, unknown>) => Object.fromEntries(detailRows(cleanDetail(o)).map((r) => [r.label, r.value]));
const GIRILEN = { htn: "yes", sc: 1.06, age: 7, wc: 9800, appet: "poor", pcc: "notpresent" };

afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK (BG57): girilen değerler alan adıyla, formun sırasıyla ve dilin ondalık işaretiyle görünür", async () => {
  expect(satir({ label: "ckd", entered_values: GIRILEN })["Girilen değerler"]).toBe(
    "Yaş: 7 · Kreatinin (mg/dL): 1,06 · Beyaz küre (/µL): 9800 · Pus hücre kümesi: Yok · Hipertansiyon: Evet · İştah: Kötü");
  await i18n.changeLanguage("en");
  expect(satir({ entered_values: GIRILEN })["Entered values"]).toMatch(/^Age: 7 · Creatinine \(mg\/dL\): 1\.06 · /);
});

it("bilinmeyen kod, boş ve bozuk değer satıra girmez; hiç değer yoksa satır yok", () => {
  expect(ckdDegerleri({ bilinmeyen: 3, sc: null, bu: undefined, al: 2 })).toBe("Albümin (0-5): 2");
  expect(ckdDegerleri({ htn: "belki" })).toBe("Hipertansiyon: belki"); // seçenek dışı yazı aynen
  for (const bozuk of [{}, { x: 1 }, null, "sc", [1]]) expect(satir({ entered_values: bozuk })).toEqual({});
});

it("KRİTİK (H4-2.3): 0 ile %1 arası olasılık '%0' değil; tam 0 ve %1 aynen", async () => {
  expect([0, 0.0001, 0.0099, 0.01, 0.014, 1].map(yuzdeMetni)).toEqual(["%0", "%1'in altında", "%1'in altında", "%1", "%1", "%100"]);
  expect(satir({ top_3_prob: 0.004 })["3. olasılık"] ?? Object.values(satir({ top_3_prob: 0.004 }))[0]).toBe("%1'in altında");
  await i18n.changeLanguage("en");
  expect(yuzdeMetni(0.004)).toBe("below 1%");
});

it("alan kodunun etiketi formdakiyle aynı; tanınmayan kod aynen yazılır", () => {
  expect([ckdEtiket("sc"), ckdEtiket("htn"), ckdEtiket("yeni_alan")]).toEqual(["Kreatinin (mg/dL)", "Hipertansiyon", "yeni_alan"]);
});
