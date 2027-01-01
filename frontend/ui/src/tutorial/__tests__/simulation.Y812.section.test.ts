// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — öğreticinin Simülasyon bölümü: veteriner ve araştırma profilinde, bilgisayarda ve telefonda listelenir; ev sahibinde yok
 * (sekmeye erişemez). Balonlar TR + EN dolu, farklı, ≤ 20 sözcük; andığı sekme sayfada O ADLA vardır; cihaza komut gitmediğini ve
 * değerlerin hesaplandığını söyler.
 */
import * as fs from "fs";
import * as path from "path";
import i18n from "@/i18n";
import { canAccess } from "@/config/access";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { bolumler, defteriBosalt } from "@/tutorial/registry";
import { bolumleriKaydet } from "@/tutorial/sections";
import { SIMULATION } from "@/tutorial/sections/simulation";

const page = (lang: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../../dema-simulator/src/i18n/${lang}.json`), "utf8"));
const text = (id: string) => SIMULATION.adimlar.find((a) => a.id === id)!.metin();

beforeAll(() => {
  __bayrakTestiAyarla(true);
  defteriBosalt();
  bolumleriKaydet();
});
afterAll(async () => {
  await i18n.changeLanguage("tr");
  __bayrakTestiAyarla(null);
});

it("sekmeye erişen iki profilde ve iki cihazda son bölüm olarak listelenir; ev sahibinde yok", () => {
  for (const profile of ["veterinarian", "researcher", "pet_owner"] as const) {
    for (const device of ["masaustu", "telefon"] as const) {
      const ids = bolumler(profile, device).map((b) => b.id);
      expect([profile, device, ids.includes("sim"), canAccess(profile, "simulator")]).toEqual([profile, device, profile !== "pet_owner", profile !== "pet_owner"]);
      if (profile !== "pet_owner") expect(ids[ids.length - 1]).toBe("sim");
    }
  }
});

it("başlık ve balonlar iki dilde dolu, farklı ve kısa", async () => {
  const problems: string[] = [];
  for (const f of [SIMULATION.baslik, ...SIMULATION.adimlar.map((a) => a.metin)]) {
    await i18n.changeLanguage("tr");
    const tr = f();
    await i18n.changeLanguage("en");
    const en = f();
    if (!tr.trim() || !en.trim() || tr === en || /\{\{|ogretici\./.test(tr + en)) problems.push(`${tr} ↔ ${en}`);
    for (const m of [tr, en]) if (m.split(/\s+/).length > 20) problems.push(m);
  }
  expect(problems).toEqual([]);
});

it.each(["tr", "en"])("balonlar ürünün kendi adlarını söyler: menüdeki yer, sayfadaki sekme, sayfadaki uyarı (%s)", async (lang) => {
  await i18n.changeLanguage(lang);
  expect(text("sim.a1")).toContain(`"${i18n.t("kabuk.menu.dahaFazla")}"`);
  expect(text("sim.a1")).toContain(`"${i18n.t("kabuk.menu.simulasyon")}"`);
  expect(text("sim.a4")).toContain(`"${page(lang).nav.live}"`); // sekmenin ve sayfanın adı
  expect(text("sim.a3")).toContain(`"${page(lang).cabin.title}"`);
  expect(text("sim.a6")).toContain(`"${page(lang).nav.measure}"`);
  expect(text("sim.a3")).toMatch(lang === "tr" ? /Cihaza komut gitmez/ : /No command goes to the device/);
  // Sayfa «Başlangıç»la açılır: 3B sahne orada yok → balon önce onu açan kartı söyler. Kart bilgisayarda da telefonda da vardır (sekme çubuğu yoktur).
  expect(text("sim.a2")).toContain(`"${page(lang).home.try}"`);
  expect(text("sim.a2").indexOf(page(lang).home.try)).toBeLessThan(text("sim.a2").search(lang === "tr" ? /sürükleyince/ : /Drag/));
  // Küçük telefonda kart balonun altında kalır (360 × 740): kaydırması da söylenir.
  expect(text("sim.a2")).toMatch(lang === "tr" ? /kaydırın/ : /scroll/);
  // İlk balon sayfa zaten açıkken de okunur: «açılır» diye söz vermez.
  expect(text("sim.a1")).not.toMatch(/açılır|opens/i);
  expect(text("sim.a5")).toMatch(lang === "tr" ? /cihaz ölçümü değildir/ : /not device measurements/);
});
