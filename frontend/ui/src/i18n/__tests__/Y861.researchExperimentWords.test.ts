// Author: mertaygn, cglrgrkn
/**
 * Y861 (sahip 01-01) — araştırma profilinde ekranın adı «Deney» ve o ekran kendi işine «seans» demez (AI Pro sekmesi, seans kartı ve gözlem notu
 * dahil). Her `…Arastirma` metni, veterinerin gördüğü asıl metnin yanında durur; eşi eksikse ya da eşte «seans / session» kalmışsa KIRMIZI.
 */
import enAi from "@/i18n/en/ai.json";
import enControl from "@/i18n/en/control.json";
import enPatient from "@/i18n/en/patient.json";
import enSession from "@/i18n/en/session.json";
import trAi from "@/i18n/tr/ai.json";
import trControl from "@/i18n/tr/control.json";
import trPatient from "@/i18n/tr/patient.json";
import trSession from "@/i18n/tr/session.json";

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, path = ""): Record<string, string> =>
  Object.entries(tree).reduce((all, [key, value]) => ({ ...all, ...(typeof value === "string" ? { [path + key]: value } : flat(value, `${path}${key}.`)) }), {});
/** Deney ekranında görünen bölümler. */
const ON_SCREEN = /^(kontrol\.(baslatma|ekran|sablon|surus)|ai\.(pro|kopru)|seans\.(kart|yaridaKalan)|hasta\.gozlem)\./;
/** Araştırmanın başlığı örneği de yazar: boşlukları farklı. */
const OWN_TITLE = "ai.pro.onay.baslik";
/** Eşi bilerek olmayanlar: ACİL DURDUR cümleleri her profilde aynı; ötekiler yalnız hekimde ya da hayvan sahibinde çıkar. */
const SAME_FOR_ALL = [
  "ai.pro.kediSurusKapali", "ai.pro.onay.leadOtonom", "ai.pro.sonSeans.seans", "ai.pro.uyari.hastasizGovdeOtonom", "hasta.gozlem.baslik",
  "kontrol.baslatma.onceHastaHedef", "kontrol.baslatma.onceHayvanHedef", "kontrol.ekran.baslatmaYanitGecikti", "kontrol.ekran.hastaSecilmediGovde",
  "kontrol.ekran.onceKilidiAcin", "kontrol.sablon.adYer",
];
const twinOf = (key: string) => key.replace(/(_one|_other)?$/, "Arastirma$1");
const holes = (text: string) => String((text.match(/\{\{\w+\}\}|<\/?\w+>/g) ?? []).sort());

describe.each([
  ["tr", { ai: trAi, hasta: trPatient, kontrol: trControl, seans: trSession }, /seans/i],
  ["en", { ai: enAi, hasta: enPatient, kontrol: enControl, seans: enSession }, /session/i],
] as const)("%s", (_dil, catalogs, sessionWord) => {
  const all = flat(catalogs as unknown as Tree);
  const own = Object.keys(all).filter((key) => ON_SCREEN.test(key) && !key.includes("Arastirma") && sessionWord.test(all[key]));
  const pairs = own.filter((key) => all[twinOf(key)]);

  it("KRİTİK: Deney ekranının «seans» diyen her metninin araştırma eşi var (GD-6)", () => {
    expect(own.filter((key) => !all[twinOf(key)] && !SAME_FOR_ALL.includes(key))).toEqual([]);
  });

  it("KRİTİK: araştırma metni «seans» demez, asıl metnin aynı boşluklarını doldurur", () => {
    expect(pairs.length).toBeGreaterThanOrEqual(50);
    expect(Object.keys(all).filter((key) => ON_SCREEN.test(key) && key.includes("Arastirma") && sessionWord.test(all[key]))).toEqual([]);
    expect(pairs.filter((key) => key !== OWN_TITLE && holes(all[key]) !== holes(all[twinOf(key)]))).toEqual([]);
  });
});
