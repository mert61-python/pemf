// Author: mertaygn, cglrgrkn
/** Modül sözlüğü: ekrandaki her analiz ve her AI Pro modeli tam bir modüle bağlı; adlar iki dilde dolu ve ayrı. */
import fs from "fs";
import path from "path";
import i18n from "i18next";
import { MODULE_IDS, MODULE_OF_AI_PRO, MODULE_OF_ANALYSIS, moduleName } from "@/config/moduleCatalog";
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
