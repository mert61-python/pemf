// Author: mertaygn, cglrgrkn
/**
 * VETERİNER BÖLÜMLERİ (senaryo §3 / §4) — yalnız VERİ. Bilgisayar V1–V7, telefon VT1–VT4. Ad alanı `ogreticiVeteriner`.
 *
 * - Hedefler ekrandaki GERÇEK öğeler: testID, yoksa ürünle AYNI anahtardan okunan erişilebilir ad. Kapı `bolumler.G82.hedefler` her adımı
 *   gerçek ekranda dolaşır (TR + EN) → düğme kalkarsa / adı değişirse KIRMIZI.
 * - ACİL DURDUR yalnız GÖSTERİLİR (basılması istenmez) ve seans sürerken, Durdur'dan ÖNCE anlatılır; kilit ve teyitsiz durdurma «ÖRNEK» kartla (Y709).
 * - Yapay zekâ sonucu da «ÖRNEK» kartla: kullanıcının seçeceği gerçek fotoğrafa uydurma sonuç verilmez (istek tanıtımda gönderilmez).
 */
import { Platform } from "react-native";
import i18n from "@/i18n";
import { bolumKaydet } from "@/tutorial/registry";
import type { Adim, Bolum, Hedef } from "@/tutorial/engine";
import { ORNEK_GECMIS_KIMLIGI, ORNEK_HASTA_KIMLIGI, tanitimDeposu, type TanitimDurumu } from "@/tutorial/tourCard";
import { GECMIS_MENUDE } from "@/tutorial/sections/historyMenu";
import { CONTROL_STOP, HOME_STOP } from "@/tutorial/sections/stopTargets";
import { backendBuMakinede } from "@/services/backendPlace";
import { expoBildirimModulu } from "@/services/noticeBridge";

const ornekHastaAdi = () => tanitimDeposu.durum().hastalar.find((h) => h.id === ORNEK_HASTA_KIMLIGI)?.name;
const seansSuruyor = (d: TanitimDurumu) => d.seans !== null;
const seansBitti = (d: TanitimDurumu) => d.seans === null;

const HASTA_SEC: Hedef = { ad: () => i18n.t("hasta.sozluk.klinik.secKisa") };
const ORNEK_HASTA_SATIRI: Hedef = { ad: () => i18n.t("hasta.kapi.secEtiketi", { name: ornekHastaAdi() }), kap: "hasta-secici-liste" };
const SEANS_SATIRI: Hedef = `gecmis-ac-${ORNEK_GECMIS_KIMLIGI}`; // satırın adı seansın içeriğini de okur → adla aranmaz
const KAPAT: Hedef = { ad: () => i18n.t("ortak.kapat") };
/** Seans ayrıntısı penceresinin kartı (süre, bobinler, ölçümler). */
const SEANS_AYRINTISI: Hedef = { kapsayan: [KAPAT, "seans-ozet-tarih"] };
const SEANS_PDF: Hedef = { ad: () => i18n.t("seans.gecmis.pdfEtiketi") };
const durdur = (kap: string): Hedef => ({ ad: () => i18n.t("seans.kart.durdurEtiketi"), kap });

const hastaSecimi = (id: string, acan: string, metin: () => string): Adim => ({
  id, ekran: "control", acan, hedef: ORNEK_HASTA_SATIRI, metin, beklenen: "hedef", yap: (a) => a.hastaSec(),
});
/** DA-07: Hazır ayar'da hedef seçili gelmez → dozu dokunulan hedef getirir, Başlat o zaman açılır. */
const hedefSecimi = (id: string, metin: () => string): Adim => ({ id, ekran: "control", hedef: "kontrol-hedef-0", metin, beklenen: "hedef" });
/** Başlat'tan önce bakılması istenen değerler: frekans, süre, bobinler (Otomatik sekmesinin tamamı). */
const OTOMATIK_AYAR: Hedef = { kapsayan: [{ ad: () => i18n.t("kontrol.panel.frekansHz") }, "kontrol-otomatik-baslat"] };
const baslatma = (id: string, acan: string, metin: () => string): Adim => ({
  id, ekran: "control", acan, hedef: "kontrol-otomatik-baslat", goster: [OTOMATIK_AYAR], metin, beklenen: "hedef", tamam: seansSuruyor, yap: (a) => a.seansBaslat(),
});
const durdurma = (id: string, ekran: Adim["ekran"], kap: string, metin: () => string): Adim => ({
  id, ekran, hedef: durdur(kap), metin, beklenen: "hedef", tamam: seansBitti, yap: (a) => a.seansBitir(),
});

const V1: Bolum = {
  id: "v1",
  baslik: () => i18n.t("ogreticiVeteriner.v1.baslik"),
  ekranlar: ["dashboard", "control"],
  adimlar: [
    { id: "v1.a1", ekran: "dashboard", hedef: "ana-yeni-seans", metin: () => i18n.t("ogreticiVeteriner.v1.a1"), beklenen: "hedef" },
    { id: "v1.a2", ekran: "control", hedef: HASTA_SEC, metin: () => i18n.t("ogreticiVeteriner.v1.a2"), beklenen: "hedef" },
    hastaSecimi("v1.a3", "v1.a2", () => i18n.t("ogreticiVeteriner.v1.a3")),
    hedefSecimi("v1.a3h", () => i18n.t("ogreticiVeteriner.v1.a3h")),
    baslatma("v1.a4", "v1.a3h", () => i18n.t("ogreticiVeteriner.v1.a4")),
    { id: "v1.a5", ekran: "control", hedef: "kontrol-seans-karti", metin: () => i18n.t("ogreticiVeteriner.v1.a5"), beklenen: "ileri" },
    { id: "v1.a6", ekran: "control", hedef: CONTROL_STOP, metin: () => i18n.t("ogreticiVeteriner.v1.a6"), beklenen: "anladim" },
    durdurma("v1.a7", "control", "kontrol-seans-karti", () => i18n.t("ogreticiVeteriner.v1.a7")),
    { id: "v1.a8", ekran: "control", acan: "v1.a7", hedef: "kontrol-gozlem-satiri", metin: () => i18n.t("ogreticiVeteriner.v1.a8"), beklenen: "ileri" },
    { id: "v1.a9", ekran: null, hedef: GECMIS_MENUDE, metin: () => i18n.t("ogreticiVeteriner.v1.a9"), beklenen: "ileri" },
  ],
};

const V2: Bolum = {
  id: "v2",
  baslik: () => i18n.t("ogreticiVeteriner.v2.baslik"),
  ekranlar: ["patients"],
  adimlar: [
    {
      id: "v2.a1", ekran: "patients", hedef: { ad: () => i18n.t("hasta.sozluk.klinikEkran.yeniKayit") }, metin: () => i18n.t("ogreticiVeteriner.v2.a1"),
      beklenen: "hedef",
    },
    {
      id: "v2.a2", ekran: "patients", acan: "v2.a1", hedef: { ad: () => i18n.t("hasta.form.adEtiketi") },
      metin: () => i18n.t("ogreticiVeteriner.v2.a2"), beklenen: "ileri",
      yaz: () => i18n.t("ogreticiVeteriner.v2.ornekAd"),
    },
    { id: "v2.a3", ekran: "patients", acan: "v2.a1", hedef: "hasta-tur-kedi", metin: () => i18n.t("ogreticiVeteriner.v2.a3"), beklenen: "hedef" },
    {
      id: "v2.a4", ekran: "patients", acan: "v2.a1", hedef: { kapsayan: [{ ad: () => i18n.t("hasta.form.yasEtiketi") }, "hasta-yas-birimi-ay"] },
      metin: () => i18n.t("ogreticiVeteriner.v2.a4"), beklenen: "ileri",
    },
    {
      id: "v2.a5", ekran: "patients", acan: "v2.a1", hedef: { ad: () => i18n.t("ayarlar.kaydet") },
      metin: () => i18n.t("ogreticiVeteriner.v2.a5"), beklenen: "hedef",
      tamam: (d) => d.hastalar.length > 1, yap: (a) => a.hastaEkle(i18n.t("ogreticiVeteriner.v2.ornekAd"), i18n.t("hasta.form.turKedi")),
    },
    {
      id: "v2.a6", ekran: "patients", metin: () => i18n.t("ogreticiVeteriner.v2.a6"), beklenen: "ileri",
      hedef: { ad: () => i18n.t("hasta.sayfa.acEtiketi", { name: tanitimDeposu.durum().hastalar[0]?.name }) },
    },
  ],
};

const V3: Bolum = {
  id: "v3",
  baslik: () => i18n.t("ogreticiVeteriner.v3.baslik"),
  ekranlar: ["control"],
  adimlar: [
    { id: "v3.a1", ekran: "control", hedef: CONTROL_STOP, metin: () => i18n.t("ogreticiVeteriner.v3.a1"), beklenen: "ileri" },
    { id: "v3.a2", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v3.a2"), beklenen: "ileri", ornek: "mandal" },
    { id: "v3.a3", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v3.a3"), beklenen: "ileri", ornek: "teyitsiz" },
    { id: "v3.a4", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v3.a4"), beklenen: "ileri", ornek: "mandal" },
    { id: "v3.a5", ekran: "control", hedef: { kapsayan: ["kontrol-hedef-0", "kontrol-otomatik-baslat"] }, metin: () => i18n.t("ogreticiVeteriner.v3.a5"), beklenen: "ileri" },
  ],
};

const V4: Bolum = {
  id: "v4",
  baslik: () => i18n.t("ogreticiVeteriner.v4.baslik"),
  ekranlar: ["gecmis"],
  hazirla: (a) => a.gecmisEkle(),
  adimlar: [
    {
      id: "v4.a1", ekran: "gecmis", hedef: { ad: () => i18n.t("seans.gecmis.araPlaceholder") },
      metin: () => i18n.t("ogreticiVeteriner.v4.a1"), beklenen: "ileri",
    },
    { id: "v4.a2", ekran: "gecmis", hedef: SEANS_SATIRI, metin: () => i18n.t("ogreticiVeteriner.v4.a2"), beklenen: "hedef" },
    {
      id: "v4.a3", ekran: "gecmis", acan: "v4.a2", hedef: "gecmis-ozet-ayrinti", goster: ["gecmis-ozet-paneli"],
      metin: () => i18n.t("ogreticiVeteriner.v4.a3"), beklenen: "hedef",
    },
    // Dar pencerede özet yok, satır doğrudan bu pencereyi açar → [İleri] ile buraya gelinir.
    { id: "v4.a3k", ekran: "gecmis", acan: "v4.a3", hedef: KAPAT, goster: [SEANS_AYRINTISI], metin: () => i18n.t("ogreticiVeteriner.v4.a3k"), beklenen: "hedef" },
    { id: "v4.a4", ekran: "gecmis", hedef: SEANS_PDF, metin: () => i18n.t("ogreticiVeteriner.v4.a4"), beklenen: "ileri" },
    { id: "v4.a5", ekran: "gecmis", hedef: "gecmis-sekme-yapayZeka", metin: () => i18n.t("ogreticiVeteriner.v4.a5"), beklenen: "hedef" },
  ],
};

const V5: Bolum = {
  id: "v5",
  baslik: () => i18n.t("ogreticiVeteriner.v5.baslik"),
  ekranlar: ["ai"],
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    { id: "v5.a1", ekran: "ai", hedef: { ad: () => i18n.t("ai.modul.yuzAgrisi.ad") }, metin: () => i18n.t("ogreticiVeteriner.v5.a1"), beklenen: "hedef" },
    {
      id: "v5.a2", ekran: "ai", metin: () => i18n.t("ogreticiVeteriner.v5.a2"), beklenen: "ileri",
      hedef: { ad: () => i18n.t("hasta.kapi.degistirEtiketi", { tekil: i18n.t("hasta.sozluk.klinik.tekil"), name: ornekHastaAdi() }) },
    },
    {
      id: "v5.a3", ekran: "ai", acan: "v5.a1", hedef: { ad: () => i18n.t("ai.ortak.dosyaSec") },
      metin: () => i18n.t("ogreticiVeteriner.v5.a3"), beklenen: "ileri",
    },
    { id: "v5.a4", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v5.a4"), beklenen: "ileri", ornek: "agriYok" },
    { id: "v5.a5", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v5.a5"), beklenen: "ileri" },
    { id: "v5.a6", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v5.a6"), beklenen: "ileri", ornek: "yuzYok" },
  ],
};

/** Eşleştirme kodu ve bağlı telefonlar yalnız cihazın KENDİ ekranında (Ayarlar'daki `cihazEkrani` ile aynı koşul). */
const V6: Bolum = {
  id: "v6",
  baslik: () => i18n.t("ogreticiVeteriner.v6.baslik"),
  ekranlar: ["settings"],
  kosul: () => Platform.OS === "web" && backendBuMakinede(),
  adimlar: [
    { id: "v6.a1", ekran: "settings", hedef: "ayar-bolum-baglanti", metin: () => i18n.t("ogreticiVeteriner.v6.a1"), beklenen: "hedef" },
    {
      id: "v6.a2", ekran: "settings", acan: "v6.a1", hedef: { kapsayan: ["eslestirme-kodu-tek-kullanimlik"] },
      metin: () => i18n.t("ogreticiVeteriner.v6.a2"), beklenen: "ileri",
    },
    { id: "v6.a3", ekran: "settings", acan: "v6.a1", hedef: null, metin: () => i18n.t("ogreticiVeteriner.v6.a3"), beklenen: "ileri" },
  ],
};

const V7: Bolum = {
  id: "v7",
  baslik: () => i18n.t("ogreticiVeteriner.v7.baslik"),
  ekranlar: ["control"],
  adimlar: [
    { id: "v7.a1", ekran: "control", hedef: "kontrol-sekme-sablon", metin: () => i18n.t("ogreticiVeteriner.v7.a1"), beklenen: "hedef" },
    {
      id: "v7.a2", ekran: "control", acan: "v7.a1", hedef: "sablon-ad", goster: ["sablon-kaydet-karti"],
      metin: () => i18n.t("ogreticiVeteriner.v7.a2"), beklenen: "ileri",
      yaz: () => i18n.t("ogreticiVeteriner.v7.ornekAd"),
    },
    {
      id: "v7.a3", ekran: "control", acan: "v7.a2", hedef: "sablon-kaydet", metin: () => i18n.t("ogreticiVeteriner.v7.a3"), beklenen: "hedef",
      tamam: (d) => d.ayarlar.length > 0, yap: (a) => a.ayarKaydet(i18n.t("ogreticiVeteriner.v7.ornekAd")),
    },
    {
      id: "v7.a4", ekran: "control", acan: "v7.a1", metin: () => i18n.t("ogreticiVeteriner.v7.a4"), beklenen: "ileri",
      hedef: { ad: () => i18n.t("kontrol.sablon.yukleEtiketi", { ad: tanitimDeposu.durum().ayarlar[0]?.ad }), kap: "kontrol-sablon" },
    },
  ],
};

const VT1: Bolum = {
  id: "vt1",
  baslik: () => i18n.t("ogreticiVeteriner.vt1.baslik"),
  ekranlar: ["dashboard"],
  hazirla: (a) => a.seansBaslat(),
  adimlar: [
    { id: "vt1.a1", ekran: "dashboard", hedef: "ana-seans-karti", metin: () => i18n.t("ogreticiVeteriner.vt1.a1"), beklenen: "ileri" },
    { id: "vt1.a2", ekran: "dashboard", hedef: HOME_STOP, metin: () => i18n.t("ogreticiVeteriner.vt1.a2"), beklenen: "anladim" },
    durdurma("vt1.a3", "dashboard", "ana-seans-karti", () => i18n.t("ogreticiVeteriner.vt1.a3")),
    { id: "vt1.a4", ekran: "dashboard", hedef: "menu-control", metin: () => i18n.t("ogreticiVeteriner.vt1.a4"), beklenen: "ileri" },
  ],
};

const VT2: Bolum = {
  id: "vt2",
  baslik: () => i18n.t("ogreticiVeteriner.vt2.baslik"),
  ekranlar: ["control"],
  adimlar: [
    { id: "vt2.a1", ekran: "control", hedef: HASTA_SEC, metin: () => i18n.t("ogreticiVeteriner.vt2.a1"), beklenen: "hedef" },
    hastaSecimi("vt2.a2", "vt2.a1", () => i18n.t("ogreticiVeteriner.vt2.a2")),
    hedefSecimi("vt2.a2h", () => i18n.t("ogreticiVeteriner.vt2.a2h")),
    baslatma("vt2.a3", "vt2.a2h", () => i18n.t("ogreticiVeteriner.vt2.a3")),
    { id: "vt2.a4", ekran: "control", hedef: "kontrol-seans-karti", metin: () => i18n.t("ogreticiVeteriner.vt2.a4"), beklenen: "ileri" },
  ],
};

/** Ayarlar › Bildirimler yalnız bildirim gösterebilen Android uygulamasında var. */
const VT3: Bolum = {
  id: "vt3",
  baslik: () => i18n.t("ogreticiVeteriner.vt3.baslik"),
  ekranlar: ["settings"],
  kosul: () => expoBildirimModulu() !== null,
  adimlar: [
    { id: "vt3.a1", ekran: "settings", hedef: "ayar-bolum-bildirimler", metin: () => i18n.t("ogreticiVeteriner.vt3.a1"), beklenen: "hedef" },
    { id: "vt3.a2", ekran: "settings", acan: "vt3.a1", hedef: "bildirim-tercih-seans", metin: () => i18n.t("ogreticiVeteriner.vt3.a2"), beklenen: "ileri" },
  ],
};

const VT4: Bolum = {
  id: "vt4",
  baslik: () => i18n.t("ogreticiVeteriner.vt4.baslik"),
  ekranlar: ["gecmis"],
  hazirla: (a) => a.gecmisEkle(),
  adimlar: [
    { id: "vt4.a1", ekran: "dashboard", hedef: "menu-daha-fazla", metin: () => i18n.t("ogreticiVeteriner.vt4.a1"), beklenen: "hedef" },
    // Olduğu yerde: uygulamada menü balonu örter, kullanıcı Geçmiş'e dokunup [İleri]'ye basınca Ana Ekran'a geri götürülmez.
    { id: "vt4.a1g", ekran: null, acan: "vt4.a1", hedef: "menu-gecmis", metin: () => i18n.t("ogreticiVeteriner.vt4.a1g"), beklenen: "hedef" },
    { id: "vt4.a2", ekran: "gecmis", hedef: SEANS_SATIRI, metin: () => i18n.t("ogreticiVeteriner.vt4.a2"), beklenen: "hedef" },
    {
      id: "vt4.a3", ekran: "gecmis", acan: "vt4.a2", hedef: KAPAT, goster: [SEANS_AYRINTISI],
      metin: () => i18n.t("ogreticiVeteriner.vt4.a3"), beklenen: "hedef",
    },
    { id: "vt4.a4", ekran: "gecmis", hedef: `gecmis-diger-${ORNEK_GECMIS_KIMLIGI}`, metin: () => i18n.t("ogreticiVeteriner.vt4.a4"), beklenen: "ileri" },
  ],
};

export const VETERINER_BILGISAYAR: readonly Bolum[] = [V1, V2, V3, V4, V5, V6, V7];
export const VETERINER_TELEFON: readonly Bolum[] = [VT1, VT2, VT3, VT4];

export function kaydetVeteriner(): void {
  VETERINER_BILGISAYAR.forEach((b) => bolumKaydet("veterinarian", "masaustu", b));
  VETERINER_TELEFON.forEach((b) => bolumKaydet("veterinarian", "telefon", b));
}
