// Author: mertaygn, cglrgrkn
/**
 * Erişim sözlüğü üç yerde durur: arayüz (`moduleCatalog.ts`), sunucu kapısı (`access_catalog.py`), veri tabanı (`module_rights.sql`). Kodlar aynı
 * olmazsa kilit yanlış öğeyi kapatır ya da hiç görünmez; adlar aynı olmazsa sitedeki yönetim sayfası ile uygulama aynı şeye iki ad verir.
 */
import fs from "fs";
import path from "path";
import i18n from "i18next";
import {
  MODULE_IDS, MODULE_OF_AI_PRO, MODULE_OF_PART, moduleName, PART_OF_AI_PRO, partName, PERMISSION_IDS, ROLE_IDS, roleName,
} from "@/config/moduleCatalog";

const ROOT = path.resolve(__dirname, "../../../../..");
const SECURITY = path.join(ROOT, "backend/server/src/pemf_backend/security");
const CATALOG = path.join(SECURITY, "access_catalog.py");
const read = (file: string): string => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
/** Python'daki `AD = (…)` / `AD = {…}` gövdesi. */
const block = (source: string, name: string): string => new RegExp(`^${name} = [({]\\n([\\s\\S]*?)^[)}]`, "m").exec(source)![1];
const pairs = (text: string): Record<string, string | null> =>
  Object.fromEntries([...text.matchAll(/^\s+"([^"]+)": (?:"([^"]+)"|None),/gm)].map(([, key, value]) => [key, value ?? null]));

it("KRİTİK: modül, parça, izin ve AI Pro hedefleri sunucu kapısınınkiyle aynı", () => {
  if (!fs.existsSync(CATALOG)) {
    // Sözlük henüz bu dalda değilse kapı da onu okumuyordur; dosya taşınır ya da adı değişirse burası kırmızı olur, eşlik sessizce atlanmaz.
    expect(read(path.join(SECURITY, "module_gate.py"))).not.toContain("access_catalog");
    return;
  }
  const source = read(CATALOG);
  expect([...block(source, "MODULES").matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...MODULE_IDS]);
  expect(pairs(block(source, "PARTS"))).toEqual({ ...MODULE_OF_PART });
  expect(Object.keys(pairs(block(source, "PERMISSIONS")))).toEqual([...PERMISSION_IDS]);
  const targets = [...block(source, "AI_PRO_TARGETS").matchAll(/"([^"]+)": \("([^"]+)", (?:"([^"]+)"|None)\)/g)].map(([, model, module, part]) => [model, module, part ?? null]);
  expect(targets).toEqual((["kedi", "petri", "fantom"] as const).map((model) => [model, MODULE_OF_AI_PRO[model], PART_OF_AI_PRO[model]]));
});

/** SQL'in başlangıç satırları: `('kod', …, 'TR ad', 'EN ad', sıra…)`. */
function rows(sql: string, table: string): Record<string, [string, string]> {
  const start = sql.indexOf(`insert into public.${table} (`);
  if (start < 0) return {};
  const found = [...sql.slice(start, sql.indexOf(";", start)).matchAll(/\('([\w.-]+)',\s*(?:'[\w-]+',\s*)??'([^']+)',\s*'([^']+)',\s*\d+/g)];
  return Object.fromEntries(found.map(([, code, tr, en]) => [code, [tr, en]]));
}

it("KRİTİK: modül, analiz ve rol adları iki dilde sitedeki yönetim sayfasınınkiyle (veri tabanı) aynı", async () => {
  const sql = read(path.join(ROOT, "infra/supabase/module_rights.sql"));
  const parts = rows(sql, "module_parts");
  if (!Object.keys(parts).length) return void expect(fs.existsSync(CATALOG)).toBe(false); // eski SQL yalnız sözlükten önceki dalda olabilir
  const names = () => ({
    modules: MODULE_IDS.map((code) => [code, moduleName(i18n.t, code)]),
    parts: Object.keys(MODULE_OF_PART).map((code) => [code, partName(i18n.t, code)]),
    roles: ROLE_IDS.map((code) => [code, roleName(i18n.t, code)]),
  });
  const tr = names();
  await i18n.changeLanguage("en");
  const en = names();
  await i18n.changeLanguage("tr");
  const inSql = { modules: rows(sql, "modules"), parts, roles: rows(sql, "roles") };
  for (const kind of ["modules", "parts", "roles"] as const) {
    expect(Object.fromEntries(tr[kind].map(([code, name], i) => [code, [name, en[kind][i][1]]]))).toEqual(inSql[kind]);
  }
});
