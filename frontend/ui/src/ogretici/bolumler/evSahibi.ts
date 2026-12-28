// Author: mertaygn, cglrgrkn
/**
 * EV SAHİBİ BÖLÜMLERİ (senaryo §7 / §8, E:G8.3) — yalnız VERİ. Telefon ST1–ST4 (asıl cihaz), bilgisayar SP1. Ad alanı `ogreticiEvSahibi`.
 *
 * - Hedefler ekrandaki GERÇEK öğeler; kapı `bolumler.G83.hedefler` her adımı gerçek ekranda dolaşır (TR + EN).
 * - Fotoğraf, ses ve paylaşma ANLATILIR: tanıtımda kamera / mikrofon açtırılmaz, uydurma sonuç gösterilmez. Sonuç satırı ve düğme adı
 *   ürünün KENDİ metninden okunur (`{{ornek}}` / `{{dugme}}`) → ürün metni değişince balon da değişir.
 * - Örnek sonuç satırı ürünün bugünkü modelle GERÇEKTEN yazdığı nötr cümledir: nokta görünürlüğü doğrulanamadığından koşulsuz "ağrı işareti
 *   yok" güvencesi üründe hiç çıkmaz (INC-B-34 / 37) → derste de beklenen cevap diye öğretilmez (INC-E-41 (1)).
 * - PDF'in yeri cihaza bağlı (uygulamada paylaşma penceresi, cihazın bilgisayarında Raporlar, başka tarayıcıda indirme) → metin yer söylemez.
 */
import i18n from "@/i18n";
import { bolumKaydet } from "@/ogretici/kayit";
import { raporDugmesiEtiketi } from "@/services/raporKlasoru";
import type { Bolum } from "@/ogretici/motor";

/** Balonda simgesiz (alıntının içinde "ℹ️" okunmaz). */
const ornekSonuc = () => i18n.t("ai.fgs.agriYokDogrulanmadi").replace("ℹ️ ", "");
/** Ürünün "sonuç yok" satırının ilk yarısı ("Yüz net görünmüyor — karşıdan çekin"). */
const noResultLine = () => i18n.t("ai.hayvanSahibi.ozet.tespitYok").split(" — ")[0];

const ST1: Bolum = {
  id: "st1",
  baslik: () => i18n.t("ogreticiEvSahibi.st1.baslik"),
  ekranlar: ["patients"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    {
      id: "st1.a1", ekran: "patients", hedef: { ad: () => i18n.t("hasta.sozluk.sahip.ekle") }, metin: () => i18n.t("ogreticiEvSahibi.st1.a1"),
      beklenen: "hedef",
    },
    {
      id: "st1.a2", ekran: "patients", acan: "st1.a1", hedef: { ad: () => i18n.t("hasta.form.sahip.adEtiketi") }, metin: () => i18n.t("ogreticiEvSahibi.st1.a2"),
      beklenen: "ileri", yaz: () => i18n.t("ogreticiEvSahibi.st1.ornekAd"),
    },
    { id: "st1.a3", ekran: "patients", acan: "st1.a1", hedef: "hasta-tur-kedi", metin: () => i18n.t("ogreticiEvSahibi.st1.a3"), beklenen: "hedef" },
    {
      id: "st1.a4", ekran: "patients", acan: "st1.a1", hedef: { ad: () => i18n.t("ayarlar.kaydet") }, metin: () => i18n.t("ogreticiEvSahibi.st1.a4"), beklenen: "hedef",
      tamam: (d) => d.hastalar.length > 1, yap: (a) => a.hastaEkle(i18n.t("ogreticiEvSahibi.st1.ornekAd"), i18n.t("hasta.form.turKedi")),
    },
    // Vurgu yok: satırın okunan adı seçili hayvana göre değişir (kaydedince yeni hayvan, [Benim yerime yap]'ta örnek) → karartma da olmasın.
    {
      id: "st1.a5", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st1.a5", { satir: i18n.t("hasta.sozluk.sahip.tekil") }), beklenen: "ileri",
    },
  ],
};

const ST2: Bolum = {
  id: "st2",
  baslik: () => i18n.t("ogreticiEvSahibi.st2.baslik"),
  ekranlar: ["ai"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    { id: "st2.a1", ekran: "ai", hedef: "pet-secim", metin: () => i18n.t("ogreticiEvSahibi.st2.a1"), beklenen: "ileri" },
    { id: "st2.a2", ekran: "ai", hedef: "pet-galeri", metin: () => i18n.t("ogreticiEvSahibi.st2.a2"), beklenen: "ileri" },
    { id: "st2.a3", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st2.a3", { ornek: ornekSonuc() }), beklenen: "ileri" },
    { id: "st2.a4", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st2.a4"), beklenen: "ileri" },
    { id: "st2.a5", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st2.a5", { satir: noResultLine() }), beklenen: "ileri" },
  ],
};

const ST3: Bolum = {
  id: "st3",
  baslik: () => i18n.t("ogreticiEvSahibi.st3.baslik"),
  ekranlar: ["gecmis"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    { id: "st3.a1", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st3.a1", { dugme: raporDugmesiEtiketi() }), beklenen: "ileri" },
    { id: "st3.a2", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st3.a2"), beklenen: "ileri" },
    { id: "st3.a3", ekran: "ai", hedef: "menu-gecmis", metin: () => i18n.t("ogreticiEvSahibi.st3.a3"), beklenen: "hedef" },
    { id: "st3.a4", ekran: "gecmis", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.st3.a4"), beklenen: "ileri" },
  ],
};

const ST4: Bolum = {
  id: "st4",
  baslik: () => i18n.t("ogreticiEvSahibi.st4.baslik"),
  ekranlar: ["ai"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    // Ev sahibinin üç sorusundan yalnız SEÇİLİ olan çizilir → kayıt düğmesinden ve belirtilerden önce kendi sorusuna dokunulur.
    { id: "st4.ses", ekran: "ai", hedef: "pet-ses-baslik", metin: () => i18n.t("ogreticiEvSahibi.st4.ses", { soru: i18n.t("ai.hayvanSahibi.kisa.ses") }), beklenen: "hedef" },
    { id: "st4.a1", ekran: "ai", acan: "st4.ses", hedef: { ad: () => i18n.t("ai.ses.kaydet") }, metin: () => i18n.t("ogreticiEvSahibi.st4.a1"), beklenen: "ileri" },
    {
      id: "st4.a2", ekran: "ai", hedef: null, beklenen: "ileri",
      metin: () => i18n.t("ogreticiEvSahibi.st4.a2", { durdur: i18n.t("ai.ses.durdur"), degerlendir: i18n.t("ai.ses.sesiAnalizEt") }),
    },
    {
      id: "st4.belirti", ekran: "ai", hedef: "pet-belirti-baslik", beklenen: "hedef",
      metin: () => i18n.t("ogreticiEvSahibi.st4.belirti", { soru: i18n.t("ai.hayvanSahibi.kisa.belirti") }),
    },
    {
      id: "st4.a3", ekran: "ai", acan: "st4.belirti", hedef: { ad: () => i18n.t("ai.hastalik.semptom.istahKaybi") }, beklenen: "hedef",
      metin: () => i18n.t("ogreticiEvSahibi.st4.a3", { belirti: i18n.t("ai.hastalik.semptom.istahKaybi") }),
    },
    {
      id: "st4.a4", ekran: "ai", acan: "st4.belirti", hedef: { ad: () => i18n.t("ai.hastalik.teshisiBaslat") },
      metin: () => i18n.t("ogreticiEvSahibi.st4.a4", { dugme: i18n.t("ai.hastalik.teshisiBaslat") }), beklenen: "ileri",
    },
  ],
};

const SP1: Bolum = {
  id: "sp1",
  baslik: () => i18n.t("ogreticiEvSahibi.sp1.baslik"),
  ekranlar: ["ai", "gecmis"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    { id: "sp1.a1", ekran: "ai", hedef: "pet-galeri", metin: () => i18n.t("ogreticiEvSahibi.sp1.a1"), beklenen: "ileri" },
    { id: "sp1.a2", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.sp1.a2", { ornek: ornekSonuc() }), beklenen: "ileri" },
    { id: "sp1.a3", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.sp1.a3", { dugme: raporDugmesiEtiketi() }), beklenen: "ileri" },
    { id: "sp1.a4", ekran: "ai", hedef: "menu-gecmis", metin: () => i18n.t("ogreticiEvSahibi.sp1.a4"), beklenen: "ileri" },
  ],
};

export const EV_SAHIBI_TELEFON: readonly Bolum[] = [ST1, ST2, ST3, ST4];
export const EV_SAHIBI_BILGISAYAR: readonly Bolum[] = [SP1];

export function kaydetEvSahibi(): void {
  EV_SAHIBI_TELEFON.forEach((b) => bolumKaydet("pet_owner", "telefon", b));
  EV_SAHIBI_BILGISAYAR.forEach((b) => bolumKaydet("pet_owner", "masaustu", b));
}
