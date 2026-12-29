// Author: mertaygn, cglrgrkn
/**
 * UX-041 (R243 E:G5-H; patient.json kolu — ai.json kolu B'nin `UX041.researchTerms.test.ts`): araştırma profilinde aynı şeye dört ad
 * (örnek · hasta · numune · denek; "sahipsiz örnek"). Karar: tek sözcük "örnek"; "sahipsiz" → "örneğe bağlanmamış". KALICI KAPI: hasta
 * kataloğunun araştırma sözlüğü (`sozluk.arastirma.*`) ve araştırma sayaçları (`liste.*Arastirma*`) "numune" / "denek" / "sahipsiz" /
 * "hasta" içermez; İngilizcesi "subject" / "unowned" / "patient" içermez. Gözlem notunun araştırma metinleri (`gozlem.*Numune`) de süzgeçte (DA-42).
 * Kapsam dışı yeni araştırma anahtarı bu dillerden birini taşırsa burada KIRMIZI.
 */
import * as fs from "fs";
import * as path from "path";
import tr from "@/i18n/tr/patient.json";
import en from "@/i18n/en/patient.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

// INC-E-24 (Y647): araştırma FORMU da (`form.arastirma.*` + yalnız araştırmada çizilen `form.ornek*` / `hucreHatti*` / `grup*`) süzgece girer.
const ARASTIRMA = (k: string) =>
  k.startsWith("sozluk.arastirma.") || (k.startsWith("liste.") && /Arastirma/.test(k)) ||
  k.startsWith("form.arastirma.") || /^form\.(ornek|hucreHatti|grup)/.test(k) || /^gozlem\..*Numune$/.test(k);
/** INC-E-24: formun profile göre değişen metinleri — her birinin araştırma ve ev sahibi eşi OLMALI (klinik metni öteki profile sızmaz). */
const PROFIL_FORM = ["ekleBaslik", "duzenleBaslik", "doldurun", "kaydedildi", "guncellendi"] as const;

describe("UX-041 — hasta kataloğunda araştırma terimi tek sözcük: 'örnek'", () => {
  it("KRİTİK: araştırma sözlüğü (TR) 'numune' / 'denek' / 'sahipsiz' / 'hasta' içermez", () => {
    const anahtarlar = duzlestir(tr as Record<string, unknown>).filter(([k]) => ARASTIRMA(k));
    expect(anahtarlar.length).toBeGreaterThan(20); // ARA DOĞRULAMA: süzgeç gerçekten sözlüğü buldu
    expect(anahtarlar.filter(([, v]) => /numune|denek|sahipsiz|\bhasta/i.test(v))).toEqual([]);
  });

  it("KRİTİK: araştırma sözlüğü (EN) 'subject' / 'unowned' / 'patient' içermez", () => {
    const anahtarlar = duzlestir(en as Record<string, unknown>).filter(([k]) => ARASTIRMA(k));
    expect(anahtarlar.length).toBeGreaterThan(20);
    expect(anahtarlar.filter(([, v]) => /subject|unowned|patient/i.test(v))).toEqual([]);
  });

  it("KRİTİK INC-E-24: form başlığı / doldurun / kaydedildi / güncellendi'nin araştırma + ev sahibi eşleri VAR; 'hasta' / 'patient' demez", () => {
    for (const [dil, katalog, yasak] of [["tr", tr, /\bhasta/i], ["en", en, /patient/i]] as const) {
      const d = Object.fromEntries(duzlestir(katalog as Record<string, unknown>));
      const eksik = PROFIL_FORM.flatMap((k) => [`form.arastirma.${k}`, `form.sahip.${k}`]).filter((k) => !d[k]);
      expect([dil, eksik]).toEqual([dil, []]);
      const sizan = Object.entries(d).filter(([k, v]) => (k.startsWith("form.arastirma.") || k.startsWith("form.sahip.")) && yasak.test(v));
      expect([dil, sizan]).toEqual([dil, []]);
      // ev sahibinin kalıcı ad etiketi / yer tutucusu (UX-115 ile hep ekranda)
      expect([dil, Boolean(d["form.sahip.adEtiketi"] && d["form.sahip.adYer"])]).toEqual([dil, true]);
    }
  });

  it("GK6 YENİ-B10: seçim kartı seans ekranında da çizilir → araştırma ve klinik metni 'analiz' demez (hayvan sahibininki yalnız analizde)", () => {
    expect([tr.sozluk.arastirma.uyari, tr.sozluk.klinik.uyari].filter((v) => !/^İşlem için önce /.test(v))).toEqual([]);
    expect([en.sozluk.arastirma.uyari, en.sozluk.klinik.uyari].filter((v) => !/ first for the action — /.test(v))).toEqual([]);
    expect([tr.sozluk.sahip.uyari, en.sozluk.sahip.uyari]).toEqual([
      "Analiz için önce hayvanınızı seçin — sonuç onun geçmişine işlenecek.",
      "Select your animal first for the analysis — the result will be saved to its history.",
    ]);
  });

  it("DA-42 (INC-A-53): İngilizcede tek yazım — 'canceled' (hiçbir katalogda 'cancelled' yok)", () => {
    const d = path.resolve(__dirname, "../en");
    const dosyalar = fs.readdirSync(d);
    expect(dosyalar.length).toBeGreaterThan(15);
    const kalan = dosyalar.flatMap((f) => duzlestir(JSON.parse(fs.readFileSync(path.join(d, f), "utf-8"))).filter(([, v]) => /cancelled/i.test(v)));
    expect(kalan).toEqual([]);
  });

  it("karar metinleri: 'Örnek' · 'Örneğe bağlanmamış' (EN 'Sample' · 'Not linked to a sample'); çizilmeyen 'veritabani' başlığı katalogda yok (DS-09)", () => {
    const t = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
    const e = Object.fromEntries(duzlestir(en as Record<string, unknown>));
    expect([t["sozluk.arastirma.tekil"], t["sozluk.arastirma.sahipsizKayit"]]).toEqual([
      "Örnek", "Örneğe bağlanmamış",
    ]);
    expect([e["sozluk.arastirma.tekil"], e["sozluk.arastirma.sahipsizKayit"]]).toEqual([
      "Sample", "Not linked to a sample",
    ]);
    // KARŞIT: klinik sözlüğü AYNEN (yalnız araştırma terimi değişti)
    expect(t["sozluk.klinik.tekil"]).toBe("Hasta");
    // DS-09 (TD-3): hiçbir ekranın çizmediği başlık iki sözlükte ve iki dilde de kalmadı.
    for (const k of [t, e]) expect(Object.keys(k).filter((a) => /^sozluk\..*\.veritabani$/.test(a))).toEqual([]);
  });
});
