/**
 * KATALOG KAYNAKLARI — `src/i18n/{tr,en}/<ad-alanı>.json` dosyalarının PAKETE gömülü birleşimi (statik içe aktarma; ağdan yükleme YOK).
 *
 * Kural (RULES.md §Adlandırma): dosya adı = anahtarın ilk parçası (`settings.json` → `t("ayarlar.dil.baslik")`).
 * Yeni ad alanı: `tools/i18n/catalog.py adalani-ekle <yuzey> <ad>` iki dilin dosyasını açar ve BU dosyayı günceller (elle de olur;
 * K-1 kapısı her `tr/*.json` için burada iki içe aktarma bekler).
 * `enKaynak` `typeof trKaynak` ile türlenir → İngilizcede EKSİK ad alanı / anahtar `npm run typecheck`te kırmızı.
 */
import trAyarlar from "./tr/settings.json";
import trOrtak from "./tr/common.json";
import enAyarlar from "./en/settings.json";
import enOrtak from "./en/common.json";
import trGuvenlik from "./tr/safety.json";
import enGuvenlik from "./en/safety.json";
import trGiris from "./tr/login.json";
import enGiris from "./en/login.json";
import trKabuk from "./tr/shell.json";
import enKabuk from "./en/shell.json";
import trHesap from "./tr/account.json";
import enHesap from "./en/account.json";
import trAuthSayfa from "./tr/authPage.json";
import enAuthSayfa from "./en/authPage.json";
import trBant from "./tr/band.json";
import enBant from "./en/band.json";
import trGuncelleme from "./tr/update.json";
import enGuncelleme from "./en/update.json";
import trHasta from "./tr/patient.json";
import enHasta from "./en/patient.json";
import trKontrol from "./tr/control.json";
import enKontrol from "./en/control.json";
import trSeans from "./tr/session.json";
import enSeans from "./en/session.json";
import trAna from "./tr/home.json";
import enAna from "./en/home.json";
import trDema from "./tr/dema.json";
import enDema from "./en/dema.json";
import trSensor from "./tr/sensor.json";
import enSensor from "./en/sensor.json";
import trAi from "./tr/ai.json";
import enAi from "./en/ai.json";
import trBildirim from "./tr/notice.json";
import enBildirim from "./en/notice.json";
import trOgretici from "./tr/tutorial.json";
import enOgretici from "./en/tutorial.json";
import trOgreticiVeteriner from "./tr/tutorialVet.json";
import enOgreticiVeteriner from "./en/tutorialVet.json";
import trOgreticiArastirma from "./tr/tutorialResearch.json";
import enOgreticiArastirma from "./en/tutorialResearch.json";
import trOgreticiEvSahibi from "./tr/tutorialPetOwner.json";
import enOgreticiEvSahibi from "./en/tutorialPetOwner.json";
import trModule from "./tr/module.json";
import enModule from "./en/module.json";

export const trKaynak = {
  ayarlar: trAyarlar,
  ortak: trOrtak,
  guvenlik: trGuvenlik,
  giris: trGiris,
  kabuk: trKabuk,
  hesap: trHesap,
  authSayfa: trAuthSayfa,
  bant: trBant,
  guncelleme: trGuncelleme,
  hasta: trHasta,
  kontrol: trKontrol,
  seans: trSeans,
  ana: trAna,
  dema: trDema,
  sensor: trSensor,
  ai: trAi,
  bildirim: trBildirim,
  ogretici: trOgretici,
  ogreticiVeteriner: trOgreticiVeteriner,
  ogreticiArastirma: trOgreticiArastirma,
  ogreticiEvSahibi: trOgreticiEvSahibi,
  module: trModule,
};

export const enKaynak: typeof trKaynak = {
  ayarlar: enAyarlar,
  ortak: enOrtak,
  guvenlik: enGuvenlik,
  giris: enGiris,
  kabuk: enKabuk,
  hesap: enHesap,
  authSayfa: enAuthSayfa,
  bant: enBant,
  guncelleme: enGuncelleme,
  hasta: enHasta,
  kontrol: enKontrol,
  seans: enSeans,
  ana: enAna,
  dema: enDema,
  sensor: enSensor,
  ai: enAi,
  bildirim: enBildirim,
  ogretici: enOgretici,
  ogreticiVeteriner: enOgreticiVeteriner,
  ogreticiArastirma: enOgreticiArastirma,
  ogreticiEvSahibi: enOgreticiEvSahibi,
  module: enModule,
};

export const kaynaklar = {
  tr: { translation: trKaynak },
  en: { translation: enKaynak },
} as const;
