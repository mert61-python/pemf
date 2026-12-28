/**
 * R4-D.4 (istem 120 R2 · 2.4.1 R4 mercek D): arayüz geçmişi / seans detayı — AI Pro petri seans modu EN'de "AI Pro · Well Plate · Kuyu D3"
 * kalıyordu (`/^(.+) (\d+)$/` yalnız rakamlı numara). SÖZLEŞME (sunucu `seans_durum.mod_etiketi` ile aynı): "<Kuyu|Tümör> <[A-Z]?rakam>"
 * istek dilinde; TR çıktı ham değerle aynı; desene uymayan parça AYNEN. Pytest eşi `backend/server/tests/test_R4D4_EN_harfli_KUYU_adi_cevrilir.py`.
 */
import type { TFunction } from "i18next";
import i18n from "i18next";
import { modEtiketi } from "@/utils/seansDegerEtiketi";

const t = ((k: string, o?: object) => i18n.t(k, o as never)) as unknown as TFunction;

afterEach(async () => {
  await i18n.changeLanguage("tr");
});

it.each([
  ["AI Pro · Petri Kuyu · Kuyu D3", "D3"],
  ["AI Pro · Petri Kuyu · Kuyu C6", "C6"],
  ["AI Pro · Petri Kuyu · Kuyu 3", "3"],
  ["AI Pro · Fantom Tümör · Tümör T1", "T1"],
])("KRİTİK EN: %s → hedef parçası çevrilir", async (mod, no) => {
  await i18n.changeLanguage("en");
  const cikti = modEtiketi(t, mod);
  const tur = mod.includes("Kuyu") ? t("ai.pro.profil.petri.hedefEtiketi") : t("ai.pro.profil.fantom.hedefEtiketi");
  expect(cikti.endsWith(` · ${tur} ${no}`)).toBe(true);
  expect(cikti).not.toMatch(/Kuyu|Tümör/);
});

it.each(["AI Pro · Petri Kuyu · Kuyu D3", "AI Pro · Fantom Tümör · Tümör T1"])("KARŞIT TR: %s AYNEN", (mod) => {
  expect(modEtiketi(t, mod)).toBe(mod);
});

it.each(["Kuyu d3", "Kuyu DD3", "Kuyu D", "Kuyu 3a"])("KARŞIT: desene uymayan '%s' AYNEN", async (parca) => {
  await i18n.changeLanguage("en");
  expect(modEtiketi(t, `AI Pro · Petri Kuyu · ${parca}`).endsWith(` · ${parca}`)).toBe(true);
});
