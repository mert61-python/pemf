// Author: mertaygn, cglrgrkn
/**
 * INC-E-34 (3) (Y679, erken inceleme E-G5b-5 G5b5-D1 · PUI-5 · BK-2) — B5 (E:G5b-5) Ayarlar'ı BÖLÜMLERE ayırdı: ekran "Hesap ve klinik"te
 * açılır ve yalnız SEÇİLİ bölümü çizer. Ayarlar'a yol tarif eden metinler ise bölüm adını söylemiyordu ("Ayarlar → Eşleşmiş cihazlar" —
 * kart "Telefonlar" bölümünde; "Ayarlar › Hesap" — bölüm "Hesap ve klinik"). INC-E-30 / INC-E-23'ün eşi sınıf; bu kapı yolu KATALOGDAN okur:
 * "Ayarlar → X" / "Settings › X"te X GERÇEK bir bölüm adıyla (`ayarlar.bolum.*`) başlamalı; ardından bir ok daha varsa sıradaki ad Ayarlar
 * kataloğundaki bir kart başlığı (`ayarlar.*.baslik`) olmalı. Bölüm yeniden adlandırılırsa ya da yeni metin bölümsüz yol söylerse KIRMIZI.
 * Taranan: arayüz katalogları (tr / en, hepsi) + sunucu kataloğu (tr / en). Sahibi başka şerit olup raporda [KOORDİNATÖR]'e verilen anahtarlar
 * BEKLEYEN'de (yalnız onlar — yenisi kırmızı).
 */
import fs from "fs";
import path from "path";

const KOK = path.resolve(__dirname, "../../../../..");
type Dil = "tr" | "en";
const YOL_BASI: Record<Dil, string> = { tr: "Ayarlar", en: "Settings" };
const OK = /^\s(→|›)\s/;
/** "Ayarlar"dan hemen önce gelirse yol İŞLETİM SİSTEMİNİN Ayarlar'ıdır (taranmaz). */
const ISLETIM_SISTEMI = ["Windows ", "Telefonun ", "phone's ", "Android "];

// [KOORDİNATÖR] (E-G5b-5 G5b5-D1 / PUI-5): sahibi D / A-B şeridi — önerilen metin YAYIN-243-SERIT-E.md G5b-5b bölümünde.
const BEKLEYEN = new Set(["sunucu:bildirim.yeniEslesme", "kontrol.modul.hata.gizli"]);

const okuJson = (p: string): Record<string, unknown> => JSON.parse(fs.readFileSync(p, "utf-8"));
function duzle(o: unknown, yol: string, cikti: [string, string][]): [string, string][] {
  if (typeof o === "string") cikti.push([yol, o]);
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) duzle(v, yol ? `${yol}.${k}` : k, cikti);
  return cikti;
}

/** Bir dilin bütün katalog değerleri: arayüz `<ad alanı>.<anahtar>`, sunucu `sunucu:<anahtar>`. */
function degerler(dil: Dil): [string, string][] {
  const cikti: [string, string][] = [];
  const ui = path.join(KOK, "apps/ui/src/i18n", dil);
  for (const f of fs.readdirSync(ui).filter((x) => x.endsWith(".json")).sort()) duzle(okuJson(path.join(ui, f)), f.replace(/\.json$/, ""), cikti);
  for (const [k, v] of duzle(okuJson(path.join(KOK, "apps/backend/i18n", `${dil}.json`)), "", [])) cikti.push([`sunucu:${k}`, v]);
  return cikti;
}

function ayarlarAdlari(dil: Dil): { bolumler: string[]; kartlar: string[] } {
  const a = okuJson(path.join(KOK, "apps/ui/src/i18n", dil, "ayarlar.json"));
  const bolumler = Object.values(a.bolum as Record<string, string>).sort((x, y) => y.length - x.length); // en uzun önce
  const kartlar = duzle(a, "", []).filter(([k]) => k.endsWith(".baslik")).map(([, v]) => v);
  return { bolumler, kartlar };
}

/** Metindeki her "<Ayarlar> → …" yolunun hatası (boş dizi = hepsi gerçek). `{{bolum}}` çalışma anında bölüm etiketinden doldurulur. */
export function yolHatalari(metin: string, dil: Dil): string[] {
  const { bolumler, kartlar } = ayarlarAdlari(dil);
  const duz = metin.replace(/<\/?[a-z]+>/gi, "");
  const hatalar: string[] = [];
  const bas = YOL_BASI[dil];
  for (let i = duz.indexOf(bas); i >= 0; i = duz.indexOf(bas, i + 1)) {
    const ok = OK.exec(duz.slice(i + bas.length));
    // işletim sisteminin Ayarlar uygulaması (Windows kamera / mikrofon izni, telefonun bildirim izni — D:G6a) — bizim ekran değil
    if (!ok || ISLETIM_SISTEMI.some((o) => duz.slice(0, i).endsWith(o))) continue;
    const kalan = duz.slice(i + bas.length + ok[0].length);
    const bolum = kalan.startsWith("{{bolum}}") ? "{{bolum}}" : bolumler.find((b) => kalan.startsWith(b));
    if (!bolum) {
      hatalar.push(`bölüm adı değil: "${kalan.slice(0, 40)}"`);
      continue;
    }
    const ok2 = OK.exec(kalan.slice(bolum.length));
    if (ok2) {
      const kart = kalan.slice(bolum.length + ok2[0].length);
      if (!kartlar.some((k) => kart.startsWith(k))) hatalar.push(`"${bolum}" altında kart adı değil: "${kart.slice(0, 40)}"`);
    }
  }
  return hatalar;
}

describe.each(["tr", "en"] as const)("INC-E-34 (3) (%s): Ayarlar'a yol tarif eden her katalog metni GERÇEK bölüm adını söyler", (dil) => {
  it("KRİTİK: bölümsüz / yanlış bölümlü yol YOK (BEKLEYEN dışında)", () => {
    const bulunan: string[] = [];
    for (const [anahtar, v] of degerler(dil)) {
      if (BEKLEYEN.has(anahtar)) continue;
      for (const h of yolHatalari(v, dil)) bulunan.push(`${anahtar}: ${h}`);
    }
    expect(bulunan).toEqual([]);
  });

  it("kapı körleşmesin: eşleşmiş cihaz / eşleştirme kodu yolları taranıyor ve doğru yol kabul, bölümsüz yol ret", () => {
    const tumu = degerler(dil);
    const yolu = (k: string) => (tumu.find(([a]) => a === k) ?? ["", ""])[1];
    for (const k of ["sunucu:kimlik.hata.eslesmeKaydiDolu", "sunucu:kimlik.hata.kaldirJson", "ayarlar.eslestirmeRehberi.ekranAciklama"]) {
      expect([k, yolu(k).includes(`${YOL_BASI[dil]} `)]).toEqual([k, true]);
    }
    const { bolumler } = ayarlarAdlari(dil);
    const telefonlar = dil === "tr" ? "Telefonlar" : "Phones";
    expect(bolumler).toContain(telefonlar);
    const kart = dil === "tr" ? "Eşleşmiş cihazlar" : "Paired devices";
    expect(yolHatalari(`${YOL_BASI[dil]} → ${telefonlar} → ${kart}`, dil)).toEqual([]);
    expect(yolHatalari(`${YOL_BASI[dil]} → ${kart}`, dil)).toHaveLength(1);
    expect(yolHatalari(`${YOL_BASI[dil]} › ${telefonlar} › Yok Böyle Kart`, dil)).toHaveLength(1);
    expect(yolHatalari(`${YOL_BASI[dil]} › {{bolum}}`, dil)).toEqual([]);
    expect(yolHatalari(`Windows ${YOL_BASI[dil]} › Gizlilik`, dil)).toEqual([]); // işletim sistemi Ayarlar'ı sayılmaz
    expect(yolHatalari(`${dil === "tr" ? "Telefonun" : "the phone's"} ${YOL_BASI[dil]} › Uygulamalar`, dil)).toEqual([]);
    expect(yolHatalari(`${YOL_BASI[dil]} › Gizlilik`, dil)).toHaveLength(1);
  });
});
