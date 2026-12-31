// Author: mertaygn, cglrgrkn
/** Modül sözlüğü: ekrandaki her analiz ve her AI Pro modeli tam bir modüle bağlı; adlar iki dilde dolu ve ayrı. */
import fs from "fs";
import path from "path";
import i18n from "i18next";
import { MODULE_IDS, MODULE_OF_AI_PRO, MODULE_OF_ANALYSIS, MODULE_OF_PART, moduleName, partName, ROLE_IDS, roleName } from "@/config/moduleCatalog";
import { MODELLER_PROFILE_GORE } from "@/components/domain/aiProProfiles";

/** `AiHubScreen.tsx` modül tablosunun kimlikleri (dışa açık değil, kaynaktan okunur). */
function screenIds(): string[] {
  const source = fs.readFileSync(path.join(__dirname, "../../screens/AiHubScreen.tsx"), "utf8");
  return [...source.matchAll(/\{ id: "(\w+)", label: t\("ai\.modul\./g)].map((m) => m[1]);
}

it("Yapay Zekâ sayfasındaki her analiz sözlükte, sözlükte fazlası yok", () => {
  expect(screenIds()).toHaveLength(14);
  expect(Object.keys(MODULE_OF_ANALYSIS).sort()).toEqual(screenIds().sort());
});

it("profillerin sunduğu her AI Pro modeli sözlükte", () => {
  expect(Object.keys(MODULE_OF_AI_PRO).sort()).toEqual(Object.values(MODELLER_PROFILE_GORE).flat().sort());
});

it("her modülün bir işi var; `seans` ve `simulasyon` kendi ekranlarıdır", () => {
  const used = new Set([...Object.values(MODULE_OF_ANALYSIS), ...Object.values(MODULE_OF_AI_PRO), "seans", "simulasyon"]);
  expect([...used].sort()).toEqual([...MODULE_IDS].sort());
});

it.each(["tr", "en"])("adlar %s dilinde dolu ve birbirinden ayrı", (lang) => {
  const names = MODULE_IDS.map((id) => moduleName(i18n.getFixedT(lang), id));
  expect(names.every((n) => n && !n.startsWith("module."))).toBe(true);
  expect(new Set(names).size).toBe(MODULE_IDS.length);
  expect(names[1]).toBe(lang === "tr" ? "AI Pro (kedi)" : "AI Pro (cat)");
});

it("parçalar: her analiz ve AI Pro parçası bir modülde; ad Yapay Zekâ sayfasındaki kartın adı", () => {
  expect(Object.keys(MODULE_OF_PART).sort()).toEqual([...screenIds(), "aipro_petri", "aipro_fantom"].sort());
  const source = fs.readFileSync(path.join(__dirname, "../../screens/AiHubScreen.tsx"), "utf8");
  const keys = Object.fromEntries([...source.matchAll(/\{ id: "(\w+)", label: t\("(ai\.modul\.\w+\.ad)"\)/g)].map((m) => [m[1], m[2]]));
  for (const lang of ["tr", "en"]) {
    const t = i18n.getFixedT(lang);
    for (const [id, key] of Object.entries(keys)) expect([id, partName(t, id)]).toEqual([id, t(key as never)]);
    expect([partName(t, "aipro_petri"), partName(t, "aipro_fantom")]).toEqual(lang === "tr" ? ["AI Pro (petri)", "AI Pro (fantom)"] : ["AI Pro (well plate)", "AI Pro (phantom)"]);
  }
  expect([partName(i18n.t, "yeni"), partName(i18n.t, "toString")]).toEqual([null, null]);
});

it("roller: adlar iki dilde ayrı; tanınmayan rol koduyla görünür", () => {
  expect(ROLE_IDS.map((r) => roleName(i18n.getFixedT("tr"), r))).toEqual(["Klinik yöneticisi", "Veteriner", "Teknisyen", "Araştırmacı"]);
  expect(ROLE_IDS.map((r) => roleName(i18n.getFixedT("en"), r))).toEqual(["Clinic administrator", "Veterinarian", "Technician", "Researcher"]);
  expect([roleName(i18n.t, "intern"), roleName(i18n.t, "toString")]).toEqual(["intern", "toString"]);
});
