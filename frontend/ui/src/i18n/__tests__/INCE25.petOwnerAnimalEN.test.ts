// Author: mertaygn, cglrgrkn
/**
 * INC-E-25 (10) (Y647, erken inceleme `E-G5-H.md` E-G5H-X3) — EN arayüzde ev sahibi menüdeki "My animals"a dokunur, açılan ekranda
 * "My Pets" çipi, "Add Pet" düğmesi, "Search pets" araması ve "2 pets" sayacı vardı (TR tutarlı: Hayvanlarım / Hayvan Ekle / Hayvan ara /
 * N hayvan). KALICI KAPI: hasta kataloğunda ev sahibinin TR metni "hayvan" diyorsa EN'si "pet" DEMEZ ("animal"); TR'si "evcil" diyen
 * (ör. "Evcil Hayvanım" → "My Pet") istisna.
 */
import tr from "@/i18n/tr/patient.json";
import en from "@/i18n/en/patient.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}
const SAHIP = (k: string) => k.startsWith("sozluk.sahip.") || (k.startsWith("liste.") && /Sahip/.test(k)) || k.startsWith("form.sahip.");

it("KRİTİK INC-E-25 (10): TR 'hayvan' diyen ev sahibi metni EN'de 'pet' demez — menüdeki 'My animals' ile aynı sözcük", () => {
  const t = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
  const e = Object.fromEntries(duzlestir(en as Record<string, unknown>));
  const adaylar = Object.keys(t).filter((k) => SAHIP(k) && /hayvan/i.test(t[k]) && !/evcil/i.test(t[k]));
  expect(adaylar.length).toBeGreaterThanOrEqual(10); // ARA DOĞRULAMA: süzgeç sözlüğü buldu
  expect(adaylar.filter((k) => /\bpets?\b/i.test(e[k] ?? ""))).toEqual([]);
  expect(adaylar.filter((k) => !/animal/i.test(e[k] ?? ""))).toEqual([]);
});

it("KARŞIT: TR 'Evcil Hayvanım' → EN 'My Pet' KALIR (TR de 'evcil' der); profil adı 'Pet owner' bu katalogda değil", () => {
  expect((tr as { sozluk: { sahip: { tekil: string } } }).sozluk.sahip.tekil).toBe("Evcil Hayvanım");
  expect((en as { sozluk: { sahip: { tekil: string } } }).sozluk.sahip.tekil).toBe("My Pet");
});
