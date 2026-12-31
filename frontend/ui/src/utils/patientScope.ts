import i18n from "i18next";

import { activeProfile, inResearchProfile } from "@/services/activeProfile";
// Author: mertaygn, cglrgrkn
/**
 * HASTA KAPSAMI (KVKK kapısı) — 2026-08-08
 *
 * Hasta veritabanı aynı makinede ÜÇ PROFİL ARASINDA PAYLAŞILIR. "Hastalar" ekranı bu tarihte
 * ev sahibi (pet_owner) profiline de açıldı (AI analizi hasta seçimi zorunlu kıldığı için) →
 * ev sahibi "Tüm Klinik" sekmesine basıp kliniğin tüm hasta listesini (sahip adı, iletişim =
 * kişisel veri) görebilecekti. Bu modül kapsamı TEK YERDEN belirler; ekran yalnız onu uygular.
 *
 * KURAL: ev sahibi HER ZAMAN "mine" — sekme gizlenmiş olsa bile mantık burada kilitli. Kayıtlı operatörlü cihazda ev sahibi
 * "sahibi"dir (Y115: sahipsiz HARİÇ).
 */
export type PatientScope = "mine" | "all" | "sahibi";

/**
 * Sekme gizli olsa da geçerli kapsam: klinik profilleri seçebilir, ev sahibi seçemez.
 *
 * ⚠️ Y115 (S-B2.7, sahip kararı — 2-C): kayıtlı operatörlü (çok kullanıcılı) cihazda EV SAHİBİNİN kapsamı "sahibi"dir — yalnız
 * kendi kaydı, SAHİPSİZ kayıtlar HARİÇ. Eskiden "mine" (kendi VEYA sahipsiz) idi: ev sahibi, operatörler kurulmadan önce ortak
 * girişle yazılmış klinik hastalarını kendi hayvanı gibi görüp seçiyor, onlara AI analizi yazdırabiliyordu (2-B incelemesi
 * S-A3.2). Operatörsüz cihazda bugünkü gibi "mine" (sahipsiz kayıtlar o tek kullanıcınındır). Hekimin "Benim"i sahipsizleri
 * görmeye devam eder (Y104). Kapı: screens/__tests__/petOwnerScope.Y115.web.test.tsx.
 */
export function effectiveScope(
  istenen: PatientScope,
  { isExpert, isResearcher, operatorKayitli = false }: { isExpert: boolean; isResearcher: boolean; operatorKayitli?: boolean },
): PatientScope {
  if (isExpert || isResearcher) return istenen;
  return operatorKayitli ? "sahibi" : "mine";
}

/** Kapsam sekmesi gösterilsin mi (oturum yoksa sahiplik bilinmez → gösterilmez). */
export function canChooseScope(
  myEmail: string,
  roles: { isExpert: boolean; isResearcher: boolean },
): boolean {
  return Boolean(myEmail) && (roles.isExpert || roles.isResearcher);
}

/** Kayıtların kimin adına yazıldığını anlatan söz: klinikte hekim, araştırmada araştırmacı, evde kişi (2.4.5 #47; "operatör" denmez). */
export const personTerm = (): { title: string; one: string; select: string } => {
  const profile = activeProfile();
  if (profile === "researcher") return { title: i18n.t("hesap.terim.arastirmaci.baslik"), one: i18n.t("hesap.terim.arastirmaci.tekil"), select: i18n.t("hesap.terim.arastirmaci.secin") };
  if (profile === "pet_owner") return { title: i18n.t("hesap.terim.kisi.baslik"), one: i18n.t("hesap.terim.kisi.tekil"), select: i18n.t("hesap.terim.kisi.secin") };
  return { title: i18n.t("hesap.terim.hekim.baslik"), one: i18n.t("hesap.terim.hekim.tekil"), select: i18n.t("hesap.terim.hekim.secin") };
};

/**
 * KİMLİK İSTEMİ (D2.70 · Y103) — kimliksizken (cihazda kayıtlı operatör var, kimse seçili değil ya da kilit sonrası)
 * Hastalar, Seans Geçmişi ve AI Geçmişi kayıt göstermez, bunu söyler. TEK KAYNAK: ekranlar metni buradan alır.
 */
export const kimlikIstemiMetni = (): string => i18n.t("hasta.kimlik.istem", { kisi: personTerm().one });

/** A-61: hasta eklemek KİMLİK ister — kimliksiz eklenen hasta sahipsiz yazılır ve herkesin "Benim" listesine düşerdi. */
export const eklemeKimlikIstemiMetni = (): string =>
  inResearchProfile() ? i18n.t("hasta.kimlik.eklemeIstemArastirma") : i18n.t("hasta.kimlik.eklemeIstem", { kisi: personTerm().one });

/**
 * Y113 — CİHAZIN KİMLİK VERİTABANI OKUNAMIYOR (auth DB: kilit, dosya yok, bozuk, erişim izni). Kapılar KAPALI kalır; ama
 * kimliksiz istem "hekim seçin" DEMEZ — operatör listesi de okunamıyor, seçmek imkânsız; operatör yanlış eyleme
 * yönlendiriliyordu. Metin arızayı ve çareyi söyler. Arka uç ikizi: backend/server/src/pemf_backend/security/auth.py `KIMLIK_DB_OKUNAMIYOR`
 * (`/api/operators` 503 ve 428 iletileri bu ÖN EKLE başlar — `OperatorContext` onu tanır).
 */
export const KIMLIK_DB_ARIZA_ONEKI = "Cihazın kimlik veritabanı okunamıyor";
/**
 * I18N-P1 (S-I18N-P1.1): sunucu 503 / 428 gövdesi İSTEK DİLİNDE gelir (`X-PEMF-Dil`) → İngilizce arayüzde ön ek İngilizcedir. İkisi de makine-okur
 * İŞARETÇİDİR (arıza sınıflaması; kapı kararı sunucuda, FAIL-CLOSED): `backend/server/tests/test_auth_db_prefix_two_langs_P1.py` + jest kapısı sunucu / arayüz
 * kataloglarının TR / EN değerlerinin bu ön eklerle BAŞLADIĞINI doğrular — katalog metni değişirse kapı kırmızı olur.
 */
export const KIMLIK_DB_ARIZA_ONEKI_EN = "The device's identity database cannot be read";
/** Metin (sunucu `detail` ya da arayüz istemi) "kimlik veritabanı okunamıyor" arızasını mı anlatıyor? (iki dilde). */
export const kimlikDbArizaMi = (metin: string): boolean =>
  metin.startsWith(KIMLIK_DB_ARIZA_ONEKI) || metin.startsWith(KIMLIK_DB_ARIZA_ONEKI_EN);
export const kimlikDbOkunamiyorMetni = (): string =>
  inResearchProfile() ? i18n.t("hasta.kimlik.dbOkunamiyorArastirma") : i18n.t("hasta.kimlik.dbOkunamiyor");

/** Kimliksizken gösterilecek istem — kimlik veritabanı okunamıyorsa arıza + çare (Y113), değilse verilen `istem`. */
export function kimlikIstemi(istem: string, kimlikDbOkunamiyor?: boolean): string {
  return kimlikDbOkunamiyor ? kimlikDbOkunamiyorMetni() : istem;
}

/**
 * "Benim" = operator_email eşleşen VEYA SAHİPSİZ kayıtlar (eski/migrasyon kayıtları kaybolmasın).
 *
 * ⚠️ D2.70 (B-6.19 · Y103): kimlik (`myEmail`) BOŞSA hiçbir kayıt kapsamda DEĞİLDİR — "Tüm Klinik" dahil (FAIL-CLOSED).
 * Eskiden "oturum e-postası yoksa filtre uygulanmaz" kuralıyla kimlik düşünce (açılış, kilit) ev sahibi kliniğin TÜM
 * hasta/seans/AI kayıtlarını "Benim" diye görüyordu (ölçüldü). Kimlik yalnız kayıtlı operatörlü cihazda boştur:
 * operatörü olmayan tek hekimli klinikte `operatorEmail` oturum e-postasıdır (Kural 2 — bugünkü gibi). Profil / "son
 * operatör" kalıcılığı EKLENMEZ. Kapı: __tests__/patientScope.test.ts + screens/__tests__/noIdScope.D270.Y103.web.
 */
export function inScope(
  hasta: { operator_email?: string | null },
  scope: PatientScope,
  myEmail: string,
): boolean {
  if (!myEmail) return false;
  if (scope === "all") return true;
  const op = (hasta.operator_email || "").toLowerCase();
  if (scope === "sahibi") return op === myEmail; // Y115: sahipsiz HARİÇ
  return !op || op === myEmail;
}

/**
 * SİLME KAPSAMI (2026-08-09 denetimi, Tier 1) — yıkıcı işlemin TEK kaynağı.
 *
 * ⚠️ NEDEN AYRI BİR FONKSİYON: bu denetimde bulunan arıza, aynı kuralın üç ekranda ayrı ayrı
 * yazılmış olmasıydı ve `AiHistoryScreen` kimliği `session.email`den (paylaşılan giriş hesabı)
 * alıyordu. Backend'de kapsam `operator_email`e bağlıdır ve BOŞ e-posta "sahip filtresi yok"
 * demektir; yani kimliğin kaybolduğu her durum sessizce KLİNİĞİN TÜM GEÇMİŞİNİ silmeye
 * dönüşüyordu. Karar tek yerde olsun ki bir daha ayrışmasın.
 *
 * Dönen:
 *   izinli=false → çağırma; kullanıcıdan operatör seçmesini iste (kimlik yok, kapsam "benim")
 *   operatorEmail → backend'e gidecek sahip filtresi ("" yalnız klinik-geneli silmede)
 *   allOperators  → klinik-geneli silme NİYETİ (backend fail-closed bunu şart koşar)
 */
export interface SilmeKapsami {
  izinli: boolean;
  operatorEmail: string;
  allOperators: boolean;
}

export function deleteScope(
  scope: PatientScope,
  operatorEmail: string,
  roles: { isExpert: boolean; isResearcher: boolean },
): SilmeKapsami {
  const etkin = effectiveScope(scope, roles);
  // Klinik profili DEĞİLSE (ev sahibi) kapsam her zaman "benim" — sekme gizli olsa da.
  const kendi = etkin !== "all" || !(roles.isExpert || roles.isResearcher);
  const mail = (operatorEmail || "").trim().toLowerCase();
  if (kendi) {
    // Kimlik yoksa İSTEK GÖNDERİLMEZ. Boş e-posta göndermek "hepsini sil" demektir.
    return { izinli: Boolean(mail), operatorEmail: mail, allOperators: false };
  }
  // ⚠️ D2.20 (A-10): "Tüm Klinik" silmesi de KİMLİK ister — kimliksiz (kayıtlı operatörlü cihaz, kimse seçili değil ya
  // da kilit sonrası) kliniğin tüm AI geçmişini silme isteği GİTMEZ (eskiden `izinli: true`; backend de artık 428 der).
  return { izinli: Boolean(mail), operatorEmail: "", allOperators: true };
}

/**
 * KAYIT SİLME YETKİSİ (D2.72 · B-6.26 · Y92) — hasta ve seans silmenin (toplu + tekil) TEK kaynağı.
 *
 * ⚠️ ÖLÇÜLEN KUSUR: toplu ve tekil silme kimlik/sahiplik sormadan ekranda görünen her kaydı isteğe koyuyordu →
 * "Tüm Klinik → Tümünü Seç → Sil" başka hekimlerin hasta ve SEANS kayıtlarını siliyor, araştırma profili kendisine
 * kapatılan "Tümünü Sil"i böyle dolanıyordu (DENETIM-06 B-6.26, İG-6.4).
 *
 * KURAL (sahip kararı Y349 · 2026-11-28 — Y92 / Y104'ün yerine; backend `security/delete_auth.py` AYNI kuralı jetondan uygular):
 *   * Kimlik yoksa → HİÇBİR kayıt (istek gitmez).
 *   * Cihazda kayıtlı operatör VARSA → cihaz DIŞINDAN (telefon / LAN / tünel: `cihazEkrani` false ya da verilmemiş) YALNIZ aktif
 *     operatörün kendi kaydı; BAŞKA hekimin kaydı ve SAHİPSİZ kayıt yalnız cihazın kendi ekranından (`cihazEkrani` true —
 *     backend bu makinede, `backendBuMakinede()`) — orada kimlikli hekim TÜMÜNÜ siler. Dışarıda backend 403 der; arayüz düğmeyi
 *     açmaz ve eylem söyleyen metni (`baskaHekimSilmeMetni`) gösterir. "Tüm Klinik" görünümü bunu değiştirmez.
 *   * Operatörsüz tek hekimli klinik (Kural 2) → bugünkü gibi her kayıt; YALNIZ araştırma profili "Tüm Klinik"te kendi
 *     kayıtlarıyla sınırlı (B-6.26 — "Tümünü Sil" ona kapalı; bu kol yalnız arayüzde: backend profili bilmez).
 */
export function silinebilir(
  kayit: { operator_email?: string | null },
  b: {
    myEmail: string; operatorKayitli: boolean; kapsam: PatientScope; isExpert: boolean;
    /** Y349: arayüz cihazın KENDİ ekranında mı (backend bu makinede). Verilmezse cihaz dışı sayılır (güvenli yön). */
    cihazEkrani?: boolean;
  },
): boolean {
  const mail = (b.myEmail || "").trim().toLowerCase();
  if (!mail) return false;
  const sahip = (kayit.operator_email || "").trim().toLowerCase();
  if (b.operatorKayitli) return b.cihazEkrani === true || sahip === mail;
  if (b.kapsam === "all" && !b.isExpert) return sahip === mail;
  return true;
}

// BG61: aşağıdaki üç metinde kayıt sahibi veterinerde "hekim", araştırmada "araştırmacı", klinik olmayan öteki profilde "kullanıcı" (`clinic` false).
/** AI geçmişi tekil silmesinde kayıt kimliğe ait değilse gösterilen metin (Y83: AI'da sahipsiz kayıt tekil SİLİNMEZ). */
export const yalnizKendiSilmeMetni = (clinic = true): string =>
  inResearchProfile() ? i18n.t("hasta.kimlik.yalnizKendiSilmeArastirma") : clinic ? i18n.t("hasta.kimlik.yalnizKendiSilme") : i18n.t("hasta.kimlik.yalnizKendiSilmeDiger");

/** Y349: cihaz dışından hasta/seans silmede kayıt kendinin değilse (başka hekimin ya da sahipsiz) — eylem: cihazın kendi ekranı. */
export const baskaHekimSilmeMetni = (clinic = true): string =>
  inResearchProfile() ? i18n.t("hasta.kimlik.baskaArastirmaciSilme") : clinic ? i18n.t("hasta.kimlik.baskaHekimSilme") : i18n.t("hasta.kimlik.baskaHekimSilmeDiger");

/** Kimlik yokken silme denemesi (kayıtlı operatörlü cihaz, kimse seçili değil ya da kilit sonrası). */
export const silmeKimlikIstemiMetni = (): string => i18n.t("hasta.kimlik.silmeIstem", { kisi: personTerm().one });

/** Toplu silme onayında, seçimden silinmeyecek kayıtların sayısı. */
export function silinmeyecekNotu(n: number, cihazDisi = false, clinic = true): string {
  if (n <= 0) return "";
  // Y349: kayıtlı operatörlü klinikte cihaz DIŞINDAN silinmeyenler başkasının ve sahipsiz kayıtlar — not çareyi söyler.
  if (inResearchProfile()) {
    return cihazDisi
      ? i18n.t("hasta.kimlik.silinmeyecekNotCihazdanArastirma", { count: n })
      : i18n.t("hasta.kimlik.silinmeyecekNotArastirma", { count: n });
  }
  if (!clinic) return cihazDisi ? i18n.t("hasta.kimlik.silinmeyecekNotCihazdanDiger", { count: n }) : i18n.t("hasta.kimlik.silinmeyecekNotDiger", { count: n });
  return cihazDisi
    ? i18n.t("hasta.kimlik.silinmeyecekNotCihazdan", { count: n })
    : i18n.t("hasta.kimlik.silinmeyecekNot", { count: n });
}
