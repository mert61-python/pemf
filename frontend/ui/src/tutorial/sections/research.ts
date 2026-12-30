// Author: mertaygn, cglrgrkn
/**
 * ARAŞTIRMA BÖLÜMLERİ (senaryo §5 / §6, E:G8.3) — yalnız VERİ. Bilgisayar A1–A4, telefon AT1. Ad alanı `ogreticiArastirma`.
 *
 * - Hedefler ekrandaki GERÇEK öğeler; kapı `bolumler.G83.hedefler` her adımı gerçek ekranda dolaşır (TR + EN).
 * - AI Pro'nun hazırlığı, önerisi ve onayı ANLATILIR, canlandırılmaz: tanıtımda sunucuya hazırlık isteği gitmez, uydurma öneri gösterilmez.
 *   Ana düğmenin KABI vurgulanır (fantom kalınlığı girilmemiş cihazda düğme soluktur; soluk düğme hedef olmaz).
 * - Petri dozu teslimde KAPALI, yalnız doğrulanmış cihazda açık (`PEMF_ARASTIRMA_AIPRO`) → A2 kartın rozetini gösterir, sonrasını koşula bağlar.
 * - Görüntü kutusu geniş ekranda model seçilince çizilir → kart kamera kutusundan ÖNCE anlatılır. Telefon genişliğindeki tarayıcıda kutu
 *   hazırlık başlayınca çıkar; adım orada vurgusuz okunur ([İleri] ile geçilir).
 * - AI Pro deneyi uygulamada (telefon VE tablet) başlatılamaz: kabin kamerası bilgisayara bağlı, `AiProPanel` ana düğmesi orada hep soluk →
 *   A1 / A2 yalnız web'de listelenir; deneyin bilgisayarda başlatıldığını AT1 (telefon + tablet) ve A3 söyler (INC-E-41 (2)).
 * - AT1 tablet uygulamasında İLK bölümdür (K-e68): başkasının bilgisayarda başlattığı deneyi izleme ve durdurma. Bilgisayarda listelenmez.
 */
import { Platform } from "react-native";

import i18n from "@/i18n";
import { bolumKaydet } from "@/tutorial/registry";
import type { Bolum, Hedef } from "@/tutorial/engine";
import { GECMIS_MENUDE } from "@/tutorial/sections/historyMenu";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu } from "@/tutorial/tourCard";

/**
 * AI Pro panelindeki "Örnek seçin" — araştırmada örnek YALNIZ burada sorulur (DA-11; üstteki seçim kartı çizilmez). testID ile: aynı yazı başka
 * yerde de çıkarsa ders yanlış düğmeyi göstermesin (DA-45). Sabit ana düğmenin arkasında kalırsa katman onu görünür yere kaydırır (INC-A-67).
 */
const ORNEK_SEC: Hedef = "aipro-ornek-sec";
const ORNEK_SATIRI: Hedef = {
  ad: () => i18n.t("hasta.kapi.secEtiketi", { name: tanitimDeposu.durum().hastalar.find((h) => h.id === ORNEK_HASTA_KIMLIGI)?.name }),
  kap: "hasta-secici-liste",
};
/** AI Pro model kartının okunan adı: "<model>: <açıklama>". */
const FANTOM_KARTI: Hedef = { ad: () => `${i18n.t("ai.modul.fantomTumor.ad")}: ${i18n.t("ai.pro.profil.fantom.aciklama")}` };
const PETRI_KARTI: Hedef = { ad: () => `${i18n.t("ai.modul.petriKuyu.ad")}: ${i18n.t("ai.pro.profil.petri.aciklama")}` };
const HAZIRLIK_DUGMESI: Hedef = "ai-pro-ana-dugme-kabi";
const KAMERA_KUTUSU: Hedef = "ai-pro-kamera-kutusu";

const aiProBaslatilabilir = () => Platform.OS === "web";

const A1: Bolum = {
  id: "a1",
  baslik: () => i18n.t("ogreticiArastirma.a1.baslik"),
  ekranlar: ["dashboard", "control"],
  kosul: aiProBaslatilabilir,
  adimlar: [
    { id: "a1.a1", ekran: "dashboard", hedef: "ana-yeni-deney", metin: () => i18n.t("ogreticiArastirma.a1.a1"), beklenen: "hedef" },
    { id: "a1.a2", ekran: "control", acan: "a1.a1", hedef: ORNEK_SEC, metin: () => i18n.t("ogreticiArastirma.a1.a2"), beklenen: "hedef" },
    { id: "a1.a3", ekran: "control", acan: "a1.a2", hedef: ORNEK_SATIRI, metin: () => i18n.t("ogreticiArastirma.a1.a3"), beklenen: "hedef", yap: (a) => a.hastaSec() },
    { id: "a1.a4", ekran: "control", acan: "a1.a1", hedef: FANTOM_KARTI, metin: () => i18n.t("ogreticiArastirma.a1.a4"), beklenen: "hedef" },
    { id: "a1.a5", ekran: "control", acan: "a1.a4", hedef: KAMERA_KUTUSU, metin: () => i18n.t("ogreticiArastirma.a1.a5"), beklenen: "ileri" },
    { id: "a1.a6", ekran: "control", acan: "a1.a1", hedef: "kabin-kalibrasyonu", metin: () => i18n.t("ogreticiArastirma.a1.a6"), beklenen: "ileri" },
    { id: "a1.a7", ekran: "control", acan: "a1.a1", hedef: HAZIRLIK_DUGMESI, metin: () => i18n.t("ogreticiArastirma.a1.a7"), beklenen: "ileri" },
    { id: "a1.a8", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiArastirma.a1.a8"), beklenen: "ileri" },
    { id: "a1.a9", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiArastirma.a1.a9"), beklenen: "ileri" },
    { id: "a1.a10", ekran: null, hedef: GECMIS_MENUDE, metin: () => i18n.t("ogreticiArastirma.a1.a10"), beklenen: "ileri" },
  ],
};

const A2: Bolum = {
  id: "a2",
  baslik: () => i18n.t("ogreticiArastirma.a2.baslik"),
  ekranlar: ["control"],
  kosul: aiProBaslatilabilir,
  hazirla: (a) => a.hastaSec(),
  adimlar: [
    { id: "a2.a1", ekran: "control", hedef: "kontrol-sekme-aipro", metin: () => i18n.t("ogreticiArastirma.a2.a1"), beklenen: "hedef" },
    { id: "a2.a2", ekran: "control", acan: "a2.a1", hedef: PETRI_KARTI, metin: () => i18n.t("ogreticiArastirma.a2.a2"), beklenen: "hedef" },
    {
      id: "a2.a3", ekran: "control", acan: "a2.a1", hedef: PETRI_KARTI, metin: () => i18n.t("ogreticiArastirma.a2.a3", { rozet: i18n.t("ai.pro.model.deneysel") }),
      beklenen: "ileri",
    },
    { id: "a2.a4", ekran: "control", acan: "a2.a2", hedef: KAMERA_KUTUSU, metin: () => i18n.t("ogreticiArastirma.a2.a4"), beklenen: "ileri" },
    { id: "a2.a5", ekran: "control", acan: "a2.a1", hedef: HAZIRLIK_DUGMESI, metin: () => i18n.t("ogreticiArastirma.a2.a5"), beklenen: "ileri" },
    { id: "a2.a6", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiArastirma.a2.a6"), beklenen: "ileri" },
    { id: "a2.a7", ekran: "control", hedef: null, metin: () => i18n.t("ogreticiArastirma.a2.a7"), beklenen: "ileri" },
  ],
};

/** Sonuç kartının dışa aktarma düğmeleri uygulamada başka adla çizilir (`AiHubScreen` › SonucDisaAktar) → balon o platformun adını söyler. */
const copyButton = () => (Platform.OS === "web" ? i18n.t("ai.disaAktar.kopyala") : i18n.t("ai.disaAktar.paylas"));

const A3: Bolum = {
  id: "a3",
  baslik: () => i18n.t("ogreticiArastirma.a3.baslik"),
  ekranlar: ["ai", "gecmis"],
  hazirla: (a) => {
    a.hastaSec();
    a.gecmisEkle();
  },
  adimlar: [
    { id: "a3.a1", ekran: "ai", hedef: { ad: () => i18n.t("ai.modul.fantomTumor.ad") }, metin: () => i18n.t("ogreticiArastirma.a3.a1"), beklenen: "hedef" },
    { id: "a3.a2", ekran: "ai", acan: "a3.a1", hedef: { ad: () => i18n.t("ai.ortak.dosyaSec") }, metin: () => i18n.t("ogreticiArastirma.a3.a2"), beklenen: "ileri" },
    { id: "a3.a3", ekran: "ai", acan: "a3.a1", hedef: { ad: () => i18n.t("ai.fantom.boy") }, metin: () => i18n.t("ogreticiArastirma.a3.a3"), beklenen: "ileri" },
    { id: "a3.a4", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiArastirma.a3.a4"), beklenen: "ileri" },
    {
      id: "a3.a5", ekran: "ai", hedef: null, beklenen: "ileri",
      metin: () => i18n.t("ogreticiArastirma.a3.a5", { csv: i18n.t("ai.disaAktar.csvIndir"), kopyala: copyButton() }),
    },
    { id: "a3.a6", ekran: "ai", hedef: null, metin: () => i18n.t("ogreticiArastirma.a3.a6"), beklenen: "ileri" },
    { id: "a3.a7", ekran: "gecmis", hedef: "gecmis-disa-aktar", metin: () => i18n.t("ogreticiArastirma.a3.a7"), beklenen: "ileri" },
  ],
};

const A4: Bolum = {
  id: "a4",
  baslik: () => i18n.t("ogreticiArastirma.a4.baslik"),
  ekranlar: ["patients"],
  adimlar: [
    {
      id: "a4.a1", ekran: "patients", hedef: { ad: () => i18n.t("hasta.sozluk.arastirma.yeniKayit") }, metin: () => i18n.t("ogreticiArastirma.a4.a1"),
      beklenen: "hedef",
    },
    {
      id: "a4.a2", ekran: "patients", acan: "a4.a1", hedef: { ad: () => i18n.t("hasta.form.ornekAdEtiketi") }, metin: () => i18n.t("ogreticiArastirma.a4.a2"),
      beklenen: "ileri", yaz: () => i18n.t("ogreticiArastirma.a4.ornekAd"),
    },
    { id: "a4.a3", ekran: "patients", acan: "a4.a1", hedef: "hasta-tur-fantom", metin: () => i18n.t("ogreticiArastirma.a4.a3"), beklenen: "hedef" },
    { id: "a4.a4", ekran: "patients", acan: "a4.a1", hedef: "hasta-grup-deney", metin: () => i18n.t("ogreticiArastirma.a4.a4"), beklenen: "hedef" },
    {
      id: "a4.a5", ekran: "patients", acan: "a4.a1", hedef: { ad: () => i18n.t("ayarlar.kaydet") }, metin: () => i18n.t("ogreticiArastirma.a4.a5"), beklenen: "hedef",
      tamam: (d) => d.hastalar.length > 1, yap: (a) => a.hastaEkle(i18n.t("ogreticiArastirma.a4.ornekAd"), i18n.t("hasta.form.turFantom")),
    },
    {
      id: "a4.a6", ekran: "patients", metin: () => i18n.t("ogreticiArastirma.a4.a6"), beklenen: "ileri",
      hedef: { ad: () => i18n.t("hasta.sayfa.acEtiketi", { name: tanitimDeposu.durum().hastalar[0]?.name }) },
    },
  ],
};

const AT1: Bolum = {
  id: "at1",
  baslik: () => i18n.t("ogreticiArastirma.at1.baslik"),
  ekranlar: ["dashboard"],
  hazirla: (a) => a.seansBaslat(),
  adimlar: [
    { id: "at1.a1", ekran: "dashboard", hedef: "ana-seans-karti", metin: () => i18n.t("ogreticiArastirma.at1.a1"), beklenen: "ileri" },
    { id: "at1.a2", ekran: "dashboard", hedef: "ana-acil-durdur", metin: () => i18n.t("ogreticiArastirma.at1.a2"), beklenen: "anladim" },
    {
      id: "at1.a3", ekran: "dashboard", hedef: { ad: () => i18n.t("seans.kart.durdurEtiketi"), kap: "ana-seans-karti" },
      metin: () => i18n.t("ogreticiArastirma.at1.a3"), beklenen: "hedef", tamam: (d) => d.seans === null, yap: (a) => a.seansBitir(),
    },
    { id: "at1.a4", ekran: "dashboard", hedef: GECMIS_MENUDE, metin: () => i18n.t("ogreticiArastirma.at1.a4"), beklenen: "ileri" },
  ],
};

/** Tablet uygulaması (geniş native ekran) bilgisayar düzenindedir; bilgisayarın kendisinde bu bölüm gereksiz. */
const TABLET_AT1: Bolum = { ...AT1, kosul: () => Platform.OS !== "web" };

export const ARASTIRMA_BILGISAYAR: readonly Bolum[] = [A1, A2, A3, A4];
export const ARASTIRMA_TABLET: readonly Bolum[] = [TABLET_AT1];
export const ARASTIRMA_TELEFON: readonly Bolum[] = [AT1];

export function kaydetArastirma(): void {
  ARASTIRMA_TABLET.forEach((b) => bolumKaydet("researcher", "masaustu", b));
  ARASTIRMA_BILGISAYAR.forEach((b) => bolumKaydet("researcher", "masaustu", b));
  ARASTIRMA_TELEFON.forEach((b) => bolumKaydet("researcher", "telefon", b));
}
