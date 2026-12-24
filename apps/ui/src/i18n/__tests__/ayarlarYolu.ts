// Author: mertaygn, cglrgrkn
/**
 * INC-E-34 (3) + INC-E-37 (7) — Ayarlar yol kapılarının ORTAK yardımcısı (test değil; `INCE34.ayarlarYolu.test.ts` katalog kapısı +
 * `INCE34.ayarlarYolu.profil.web.test.tsx` görünürlük kapısı). Katalogdaki her "Ayarlar → Bölüm → Kart" / "Settings › …" yolunu ayrıştırır.
 * Taranan: arayüz (tr / en, hepsi) + sunucu (`sunucu:`) + site (`web:`, INC-E-37 (7) — KVKK metni Ayarlar'a yol tarif eder).
 */
import fs from "fs";
import path from "path";

export const KOK = path.resolve(__dirname, "../../../../..");
export type Dil = "tr" | "en";
export const YOL_BASI: Record<Dil, string> = { tr: "Ayarlar", en: "Settings" };
const OK = /^\s(→|›)\s/;
/** "Ayarlar"dan hemen önce gelirse yol İŞLETİM SİSTEMİNİN Ayarlar'ıdır (taranmaz). */
const ISLETIM_SISTEMI = ["Windows ", "Telefonun ", "phone's ", "Android "];

/**
 * Sahibi başka şerit / sahip olan, raporda [KOORDİNATÖR] / [SAHİBE]'ye verilen anahtarlar (yalnız onlar — yenisi kırmızı). Düzeltilen
 * anahtar burada KALIRSA katalog kapısı kırmızı (bayat istisna — INC-E-37 (7)).
 * - sunucu:bildirim.yeniEslesme (D) · kontrol.modul.hata.gizli (A / B) — E-G5b-5 G5b5-D1 / PUI-5, önerilen metin YAYIN-243-SERIT-E.md G5b-5b.
 * - web:yasal.kvkk.39 / .41 — site KVKK metni "Ayarlar → Veri Saklama Süresi" (bölüm "Yedek ve veri saklama"); yasal metin hukuki onay
 *   altında (f69b529e) → [SAHİBE] (E-G5b-5b M4), önerilen metin YAYIN-243-SERIT-E.md G5b-5c.
 */
export const BEKLEYEN = new Set(["sunucu:bildirim.yeniEslesme", "kontrol.modul.hata.gizli", "web:yasal.kvkk.39", "web:yasal.kvkk.41"]);

const okuJson = (p: string): Record<string, unknown> => JSON.parse(fs.readFileSync(p, "utf-8"));
export function duzle(o: unknown, yol: string, cikti: [string, string][]): [string, string][] {
  if (typeof o === "string") cikti.push([yol, o]);
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) duzle(v, yol ? `${yol}.${k}` : k, cikti);
  return cikti;
}

function dizinKatalogu(dizin: string, onek: string, cikti: [string, string][]): void {
  for (const f of fs.readdirSync(dizin).filter((x) => x.endsWith(".json")).sort()) {
    duzle(okuJson(path.join(dizin, f)), `${onek}${f.replace(/\.json$/, "")}`, cikti);
  }
}

/**
 * INC-E-38 (4) (Y686, R4a-13 TD-2): Ayarlar'a yol tarif eden DESTEK / KURULUM belgeleri (yalnız Türkçe) — B5'ten sonra "Ayarlar → Veri
 * Saklama" / "Ayarlar → Geliştirici modülleri" diyorlardı. Liste bilinçli dar: plan / tarihî belgeler (eski ekran adlarını alıntılar) DIŞI.
 */
export const BELGELER = ["docs/RUNBOOK.md", "moduller/README.md"];

/**
 * Bir dilin bütün katalog değerleri: arayüz `<ad alanı>.<anahtar>`, sunucu `sunucu:<anahtar>`, site `web:<ad alanı>.<anahtar>`; TR'de ayrıca
 * belge satırları `belge:<yol>:<satır>`.
 */
export function degerler(dil: Dil): [string, string][] {
  const cikti: [string, string][] = [];
  dizinKatalogu(path.join(KOK, "apps/ui/src/i18n", dil), "", cikti);
  for (const [k, v] of duzle(okuJson(path.join(KOK, "apps/backend/i18n", `${dil}.json`)), "", [])) cikti.push([`sunucu:${k}`, v]);
  dizinKatalogu(path.join(KOK, "apps/web/src/i18n", dil), "web:", cikti);
  if (dil === "tr") {
    for (const b of BELGELER) {
      fs.readFileSync(path.join(KOK, b), "utf-8").split(/\r?\n/).forEach((satir, i) => cikti.push([`belge:${b}:${i + 1}`, satir]));
    }
  }
  return cikti;
}

/** Ayarlar kataloğunun bölüm adları (`ayarlar.bolum.*`) ve kart başlıkları (`ayarlar.*.baslik`) — anahtar → değer, en uzun değer önce. */
export function ayarlarAdlari(dil: Dil): { bolumler: [string, string][]; kartlar: [string, string][] } {
  const a = okuJson(path.join(KOK, "apps/ui/src/i18n", dil, "ayarlar.json"));
  const uzunOnce = (x: [string, string], y: [string, string]) => y[1].length - x[1].length;
  const bolumler = Object.entries(a.bolum as Record<string, string>).map(([k, v]): [string, string] => [`bolum.${k}`, v]).sort(uzunOnce);
  const kartlar = duzle(a, "", []).filter(([k]) => k.endsWith(".baslik")).sort(uzunOnce);
  return { bolumler, kartlar };
}

/** Bir yolun ayrıştırılmış hâli: bölüm (anahtarı + adı; `{{bolum}}` çalışma anında dolar) ve varsa kart (anahtarı + adı) ya da hata. */
export interface Yol {
  bolumAnahtari: string | null;
  bolum: string;
  kartAnahtari: string | null;
  kart: string | null;
  hata: string | null;
}

/** Metindeki her "<Ayarlar> → …" yolu (işletim sisteminin Ayarlar'ı hariç). */
export function yollar(metin: string, dil: Dil): Yol[] {
  const { bolumler, kartlar } = ayarlarAdlari(dil);
  const duz = metin.replace(/<\/?[a-z]+>/gi, "");
  const sonuc: Yol[] = [];
  const bas = YOL_BASI[dil];
  for (let i = duz.indexOf(bas); i >= 0; i = duz.indexOf(bas, i + 1)) {
    const ok = OK.exec(duz.slice(i + bas.length));
    // işletim sisteminin Ayarlar uygulaması (Windows kamera / mikrofon izni, telefonun bildirim izni — D:G6a) — bizim ekran değil
    if (!ok || ISLETIM_SISTEMI.some((o) => duz.slice(0, i).endsWith(o))) continue;
    const kalan = duz.slice(i + bas.length + ok[0].length);
    const bolum = kalan.startsWith("{{bolum}}") ? (["", "{{bolum}}"] as [string, string]) : bolumler.find(([, b]) => kalan.startsWith(b));
    if (!bolum) {
      sonuc.push({ bolumAnahtari: null, bolum: "", kartAnahtari: null, kart: null, hata: `bölüm adı değil: "${kalan.slice(0, 40)}"` });
      continue;
    }
    const yol: Yol = { bolumAnahtari: bolum[0] || null, bolum: bolum[1], kartAnahtari: null, kart: null, hata: null };
    const ok2 = OK.exec(kalan.slice(bolum[1].length));
    if (ok2) {
      const kartMetni = kalan.slice(bolum[1].length + ok2[0].length);
      const kart = kartlar.find(([, k]) => kartMetni.startsWith(k));
      if (kart) [yol.kartAnahtari, yol.kart] = kart;
      else yol.hata = `"${bolum[1]}" altında kart adı değil: "${kartMetni.slice(0, 40)}"`;
    }
    sonuc.push(yol);
  }
  return sonuc;
}

/** Metindeki her yolun KATALOG hatası (boş dizi = hepsi gerçek bölüm / kart adı). */
export function yolHatalari(metin: string, dil: Dil): string[] {
  return yollar(metin, dil).flatMap((y) => (y.hata ? [y.hata] : []));
}
