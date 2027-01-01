// Author: mertaygn, cglrgrkn
/**
 * Y861 (sahip 01-01) — araştırma profilinde ekranın adı «Deney» ve o ekran kendi işine «seans» demez. Her `…Arastirma` metni, veterinerin gördüğü
 * asıl metnin yanında durur; asıl metin yoksa ya da araştırma metninde «seans / session» kalmışsa KIRMIZI.
 */
import en from "@/i18n/en/control.json";
import tr from "@/i18n/tr/control.json";

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, path = ""): Record<string, string> =>
  Object.entries(tree).reduce((all, [key, value]) => ({ ...all, ...(typeof value === "string" ? { [path + key]: value } : flat(value, `${path}${key}.`)) }), {});
/** Araştırmada da görünen ama eşi bilerek olmayanlar: ACİL DURDUR cümleleri her profilde aynı; ötekiler yalnız hekim ya da hayvan sahibinde çıkar. */
const SAME_FOR_ALL = ["baslatma.onceHastaHedef", "baslatma.onceHayvanHedef", "ekran.baslatmaYanitGecikti", "ekran.hastaSecilmediGovde", "ekran.onceKilidiAcin", "sablon.adYer"];
const holes = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();

describe.each([["tr", tr, /seans/i], ["en", en, /session/i]] as const)("%s", (_dil, catalog, sessionWord) => {
  const all = flat(catalog as unknown as Tree);
  const research = Object.keys(all).filter((key) => key.endsWith("Arastirma") && all[key.replace(/Arastirma$/, "")] && sessionWord.test(all[key.replace(/Arastirma$/, "")]));

  it("KRİTİK: araştırma metni «seans» demez, asıl metnin aynı boşluklarını doldurur", () => {
    expect(research.length).toBeGreaterThanOrEqual(25);
    expect(research.filter((key) => sessionWord.test(all[key]))).toEqual([]);
    expect(research.filter((key) => String(holes(all[key])) !== String(holes(all[key.replace(/Arastirma$/, "")])))).toEqual([]);
  });

  it("KRİTİK: Deney ekranının «seans» diyen her metninin araştırma eşi var (GD-6)", () => {
    const screen = Object.keys(all).filter((key) => /^(baslatma|ekran|sablon|surus)\./.test(key) && !key.includes("Arastirma") && sessionWord.test(all[key]));
    const twin = (key: string) => all[key.replace(/(_one|_other)?$/, "Arastirma$1")];
    expect(screen.filter((key) => !twin(key) && !SAME_FOR_ALL.includes(key))).toEqual([]);
  });
});
