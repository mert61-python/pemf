// Author: mertaygn, cglrgrkn
/** GK6 YENİ-A7: bölge alanı ve konumu dilin ondalığıyla; virgüllü sayılar virgülle ayrılmaz ("(1,2, 3,4)" okunmuyor). */
import i18n from "i18next";
import "@/i18n";
import { alanMetni, konumMetni } from "@/components/domain/EmDoseRow";

afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK: Türkçede virgül, İngilizcede nokta", async () => {
  await i18n.changeLanguage("tr");
  expect(alanMetni({ area_mm2: 12.34 })).toBe("12,3 mm²");
  expect(konumMetni([1.25, 30, 4.06], "mm")).toBe("(1,3 / 30,0 / 4,1) mm");
  await i18n.changeLanguage("en");
  expect(alanMetni({ area_mm2: 12.34 })).toBe("12.3 mm²");
  expect(konumMetni([1.25, 30, 4.06], "mm")).toBe("(1.3 / 30.0 / 4.1) mm");
});
