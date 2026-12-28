// Author: mertaygn, cglrgrkn
/**
 * AP-24 (ev denemesi 14 Kasım) — veteriner AI Pro açıklaması "kedi organ lokalizasyonu → em_kedi doz ÖNERİSİ" diyordu; ODK5'ten (12-13
 * Kasım) beri kedi ÖNERİSİ, AP-17'den (14 Kasım) beri kedi SÜRÜŞÜ hocanın em_kedi modelinden DEĞİL alan hesabından (ODAK · CST alan
 * tablosu). Dört not (web / mobil × öneri / seans) iki dilde: model adı YOK. Onaylı tasarımın (s. 27) cümlesi hesabı anlatmaz; hesabın kaynağı
 * her önerinin "Ayrıntılar"ında yazar (panel çizimi: I18N.P1).
 */
import { act } from "@testing-library/react-native";
import i18n from "i18next";

import { EN, TR } from "@/i18n/__tests__/kaynakMetni";

const NOTLAR = ["kediWebOneri", "kediWebSeans", "kediMobilOneri", "kediMobilSeans"].map((k) => `ai.pro.not.${k}`);

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK: dört kedi notu TR + EN'de em_kedi DEMEZ ve model adı vermez; plan önerildiğini söyler", () => {
  for (const k of NOTLAR) {
    for (const [dil, s] of [["tr", TR[k]], ["en", EN[k]]] as const) {
      expect(s).toBeTruthy();
      expect([dil, k, s]).toEqual([dil, k, expect.not.stringMatching(/em_|ODAK|CST/)]);
      expect([dil, k, s]).toEqual([dil, k, expect.stringMatching(dil === "tr" ? /organı bulur ve bir plan önerir/ : /finds the organ and recommends a plan/)]);
    }
    expect(EN[k]).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  }
});

it("KRİTİK: hesabın kaynağı önerinin kendisinde yazar (Ayrıntılar): ODAK + fizik denetimi, em_kedi değil", () => {
  for (const k of ["kaynak", "kaynakEnYuksek"].map((a) => `ai.pro.onay.odak.${a}`)) {
    expect([k, TR[k]]).toEqual([k, expect.stringMatching(/fizikle denetlendi/)]);
    expect([k, EN[k]]).toEqual([k, expect.stringMatching(/physics/)]);
    expect([k, TR[k], EN[k]].join(" ")).not.toMatch(/em_kedi/);
  }
  expect(TR["ai.pro.onay.odak.kaynak"]).toMatch(/ODAK modeli/);
});

it("KARŞIT: öneri / seans ayrımı korunur (sürüş kapalı notu bunu söyler; seans notu onaysız bobin çalışmaz der)", () => {
  for (const k of ["kediWebOneri", "kediMobilOneri"].map((a) => `ai.pro.not.${a}`)) {
    expect(TR[k]).toMatch(/sürüş kapalı, bobin çalışmaz/);
    expect(EN[k]).toMatch(/driving is off on this device, no coil runs/);
  }
  for (const k of ["kediWebSeans", "kediMobilSeans"].map((a) => `ai.pro.not.${a}`)) {
    expect(TR[k]).toMatch(/siz onaylamadan bobin çalışmaz/);
    expect(TR[k]).not.toMatch(/sürüş kapalı/);
    expect(EN[k]).toMatch(/no coil runs until you approve/);
    expect(EN[k]).not.toMatch(/driving is off/);
  }
  expect(i18n.t("ai.pro.not.kediWebOneri")).toBe(TR["ai.pro.not.kediWebOneri"]);
});
