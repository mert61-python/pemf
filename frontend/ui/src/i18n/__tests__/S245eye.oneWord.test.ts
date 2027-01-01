// Author: mertaygn, cglrgrkn
/** 2.4.5 göz PC 12–15, 27 · TEL 17, 20 · Y8, Y10: aynı şey ekranda tek sözle anılır. */
import fs from "fs";
import path from "path";

const DIR = path.join(__dirname, "..", "tr");
const texts: [string, string][] = [];
const walk = (o: object, at: string): void => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") texts.push([`${at}.${k}`, v]);
    else walk(v as object, `${at}.${k}`);
  }
};
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith(".json"))) walk(JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")), f.replace(".json", ""));
const saying = (re: RegExp) => texts.filter(([, v]) => re.test(v)).map(([k]) => k);
const text = (key: string) => texts.find(([k]) => k === key)![1];

it("«AI» yalnız AI Pro'nun adında; kalanlar bilerek", () => {
  expect(texts.length).toBeGreaterThan(3000);
  expect(saying(/\bAI\b(?! Pro)/).sort()).toEqual([
    "control.yogunluk.duty", "control.yogunluk.dutyBuyuk", // AI Pro planının değeri, dar sütun başlığı
    "settings.saklama.anonimBekleyen_one", "settings.saklama.anonimBekleyen_other", // kişisel veri uyarısı: sahibin onaylı metni
    "settings.saklamaArastirma.anonimBekleyen_one", "settings.saklamaArastirma.anonimBekleyen_other",
  ]);
});

it("süzgece filtre, ön değerlendirmeye «ön-değerlendirme / teşhis», hâle «hal» denmez", () => {
  expect(saying(/filtre/i)).toEqual([]);
  expect(saying(/ön-değerlendirme|kesin teşhis/)).toEqual([]);
  expect(saying(/ruh hal/)).toEqual([]);
});

it("örnek yazı seçeneklerden birini yinelemez; yarım cümle ve adsız yüzde yok", () => {
  expect(text("patient.form.grupYer")).not.toContain(text("patient.form.grupDeney"));
  expect(text("account.operator.pasifKayitliYok")).toBe('Önce "Bu cihaza kaydol"a basın.');
  for (const key of ["session.detay.bobinAyarAraligi", "control.ekran.uygulandiGovde_one", "control.ekran.uygulandiGovde_other"]) expect(text(key)).toContain("Duty %{{duty}}");
  expect(text("settings.hesap.veterinerTelefonuOrnek")).toContain(`«${text("ai.hayvanSahibi.klinigiAra")}»`);
});
