// Author: mertaygn, cglrgrkn
/**
 * SEANS DEĞERLERİ → GÖRÜNEN AD (I18N-P1 kapanış taraması).
 *
 * `mode` ("Manuel" | "Otomatik" | "AI") ve `target_condition` (`AUTO_TARGETS` değerleri) seansa / literatür aramasına GİDEN ve DB'ye yazılan
 * VERİdir — Türkçe kalır, dil değişince DEĞİŞMEZ. Ekrana basılırken (geçmiş kartı, seans detayı, aktif seans kartı, ana ekran, KPI mod
 * dağılımı) değer → katalog anahtarı ile çevrilir; bilinmeyen değer (serbest metin, eski kayıt, "AI") AYNEN gösterilir.
 * Python karşılığı: `backend/server/src/pemf_backend/session/session_status.py::mod_etiketi / hedef_etiketi` (PDF + CSV) — tablolar
 * `backend/server/tests/test_session_mode_target_tag_P1.py` ile ANAHTAR ANAHTAR karşılaştırılır.
 */
import type { TFunction } from "i18next";

/** Hedef durumunun GÖRÜNEN adı. ⚠️ Değer (TR) `targetCondition` olarak seansa / literatür aramasına (auto_preset) GİDER → DEĞİŞMEZ. */
export const hedefEtiketi = (t: TFunction, hedef: string): string => {
  switch (hedef) {
    case "Doku İyileşmesi": return t("kontrol.hedef.dokuIyilesmesi");
    case "Eklem Ağrısı": return t("kontrol.hedef.eklemAgrisi");
    case "Kas Spazmı": return t("kontrol.hedef.kasSpazmi");
    case "Kırık İyileşmesi": return t("kontrol.hedef.kirikIyilesmesi");
    case "Enflamasyon Azaltma": return t("kontrol.hedef.enflamasyonAzaltma");
    case "Sinir Rejenerasyonu": return t("kontrol.hedef.sinirRejenerasyonu");
    case "Bağ Dokusu Tamiri": return t("kontrol.hedef.bagDokusuTamiri");
    case "Ödem Azaltma": return t("kontrol.hedef.odemAzaltma");
    default: return aiProKayitHedefi(t, hedef);
  }
};

/** OTB T-9: AI Pro seans KAYDININ hedefi (VERİ, Türkçe: "Tüm petri" / "Kuyu C2" / "Tümör T1") — gösterimde istek dilinde; tanınmayan AYNEN.
 *  Python karşılığı `session_status.py::_ai_pro_kayit_hedefi`. */
const aiProKayitHedefi = (t: TFunction, h: string): string => {
  if (h === "Tüm petri") return t("seans.aiProMod.tumPetri");
  const m = /^(Kuyu|Tümör) ([A-Z]?\d+)$/.exec(h);
  return m ? `${aiProHedefEtiketi(t, m[1])} ${m[2]}` : h;
};

/**
 * I18NI-A1.5: AI Pro seans modu VERİSİ `AI Pro · <model> [· <hedef>]` (sunucu `ai_router` — `ai_pro_hedef` title / hedef adı, organ `dil="tr"`;
 * `profil.ARASTIRMA_SEANS_ONEKLERI` bu metne bakar → Türkçe SAKLANIR). Gösterimde parça parça katalogdan; tanınmayan parça AYNEN.
 * TR'de çıktı ham değerle BAYT BAYT aynı (parçaların TR değeri = sunucunun TR metni; kapı: sessionMode.I18NI.A1.aiProModeEN).
 */
const AI_PRO_ONEK = "AI Pro · ";
/** Seansın modu (ham veri) AI Pro mu. */
export const aiProSeansiMi = (mod: string | null | undefined): boolean => mod?.startsWith(AI_PRO_ONEK) === true;
const aiProModel = (t: TFunction, m: string): string => {
  switch (m) {
    case "Kedi Organ": return t("ai.modul.kediOrgan.ad");
    case "Fantom Tümör": return t("ai.modul.fantomTumor.ad");
    case "Petri Kuyu": return t("ai.modul.petriKuyu.ad");
    default: return m;
  }
};
const aiProHedefEtiketi = (t: TFunction, h: string): string => {
  switch (h) {
    case "Tümör": return t("ai.pro.profil.fantom.hedefEtiketi");
    case "Kuyu": return t("ai.pro.profil.petri.hedefEtiketi");
    default: return h;
  }
};
const aiProHedef = (t: TFunction, h: string): string => {
  switch (h) {
    case "Tüm Vücut": return t("ai.organ.ad.tumVucut");
    case "Mide": return t("ai.organ.ad.mide");
    case "Böbrek": return t("ai.organ.ad.bobrek");
    case "Karaciğer": return t("ai.organ.ad.karaciger");
    case "Mesane": return t("ai.organ.ad.mesane");
    case "Pankreas": return t("ai.organ.ad.pankreas");
    case "Bağırsak": return t("ai.organ.ad.bagirsak");
    case "Kalp": return t("ai.organ.ad.kalp");
    case "Dalak": return t("ai.organ.ad.dalak");
    case "Akciğer (sağ)": return t("ai.organ.ad.akciger_sag");
    case "Akciğer (sol)": return t("ai.organ.ad.akciger_sol");
    case "Tüm petri": return t("seans.aiProMod.tumPetri"); // OTB T-9b: TÜM PETRİ seansının mod hedefi
    default: break;
  }
  const oto = /^(.+) \(otomatik\)$/.exec(h);
  if (oto) return t("seans.aiProMod.otomatikHedef", { hedef: aiProHedefEtiketi(t, oto[1]) });
  const no = /^(.+) ([A-Z]?\d+)$/.exec(h); // R4-D.4: kuyu adları HARFLİ ("Kuyu D3") — sunucu `_NUMARALI` ile aynı
  if (no) return `${aiProHedefEtiketi(t, no[1])} ${no[2]}`;
  return h;
};

/** YS2 a (B1): AI Pro durdurma nedeni KODU (backend `session_parameters.durdurma_nedeni`, `session/seans_durum.DURDURMA_NEDENLERI` ile
 *  AYNI) → katalog anahtarı. Geçmiş listesi, seans detayı, PDF ve CSV aynı satırdan okur. */
const DURDURMA_NEDENLERI: Record<string, string> = {
  plaka_kaydi: "seans.durdurmaNedeni.plaka_kaydi",
  plaka_dogrulanamadi: "seans.durdurmaNedeni.plaka_dogrulanamadi",
  hedef_kaybi: "seans.durdurmaNedeni.hedef_kaybi",
  // DY-2: ACİL DURDUR kesinti nedeni (backend `api_server.ACIL_DURDURMA_NEDENLERI`) — "Acil Durduruldu (kart bağlantısı koptu)".
  operator_acil: "seans.durdurmaNedeni.operator_acil",
  kart_koptu: "seans.durdurmaNedeni.kart_koptu",
  kart_zaman_asimi: "seans.durdurmaNedeni.kart_zaman_asimi",
  // SHP-21: kartın ölü-adamı uyku / donma boşluğundan (≥ 10 sn) — "Acil Durduruldu (bilgisayar uykuya geçti / yanıt vermedi)".
  uyku: "seans.durdurmaNedeni.uyku",
  kart_reddetti: "seans.durdurmaNedeni.kart_reddetti", // BG67
  cikista: "seans.durdurmaNedeni.cikista", // BG91
  olcum_yavas: "seans.durdurmaNedeni.olcum_yavas", // Y782
};

/** KA KP14 (istem 112): durdurmadan SONRA seansı kim kapattı (backend `session_parameters.kapanis_nedeni`, `session/seans_durum.KAPANIS_NEDENLERI`
 *  ile AYNI) → katalog anahtarı. */
const KAPANIS_NEDENLERI: Record<string, string> = { operator: "seans.kapanisNedeni.operator" };

/** Durum etiketine nedeni ekler: "Durduruldu" + `plaka_kaydi` → "Durduruldu (plaka kaydı)". Bilinmeyen / boş neden EKLENMEZ. KA KP14: kapanış
 *  biliniyorsa zincir "Durduruldu (plaka kaydı → operatör durdurdu)"; yoksa bugünkü metin AYNEN. */
export const nedenliDurum = (t: TFunction, durum: string, neden?: string | null, kapanis?: string | null): string => {
  const anahtar = neden ? DURDURMA_NEDENLERI[neden] : undefined;
  if (!anahtar) return durum;
  const kapanisAnahtari = kapanis ? KAPANIS_NEDENLERI[kapanis] : undefined;
  const nedenMetni = t(anahtar as never) as string;
  const zincir = kapanisAnahtari ? t("seans.durdurmaZinciri", { neden: nedenMetni, kapanis: t(kapanisAnahtari as never) }) : nedenMetni;
  return t("seans.durumNedenli", { durum, neden: zincir });
};

/** KA KP13 (istem 112): AI Pro sürüş amacı KODU (backend `session_parameters.odak_amac`, `session/seans_durum.SURUS_AMACLARI` ile AYNI) → onay
 *  penceresindeki ad (`ai.pro.onay.odak.amac.*`). Boş / bilinmeyen kod (eski kayıt, AI Pro dışı seans) → "" (satır gösterilmez). */
const SURUS_AMACLARI: Record<string, string> = {
  odakli: "ai.pro.onay.odak.amac.odakli",
  en_yuksek: "ai.pro.onay.odak.amac.en_yuksek",
};

export const surusAmaciEtiketi = (t: TFunction, kod?: string | null): string => {
  const amacAnahtari = kod ? SURUS_AMACLARI[kod] : undefined;
  return amacAnahtari ? (t(amacAnahtari as never) as string) : "";
};

/** Seans modunun GÖRÜNEN adı. ⚠️ Değer (`Manuel` / `Otomatik` / `AI` / `AI Pro · …`) seansa / DB'ye GİDER → DEĞİŞMEZ; "AI" iki dilde aynıdır. */
export const modEtiketi = (t: TFunction, mod: string): string => {
  switch (mod) {
    case "Manuel": return t("kontrol.sekme.manuel");
    case "Otomatik": return t("kontrol.sekme.otomatik");
    default: break;
  }
  if (typeof mod === "string" && mod.startsWith(AI_PRO_ONEK)) {
    const [model, ...hedef] = mod.slice(AI_PRO_ONEK.length).split(" · ");
    return [AI_PRO_ONEK + aiProModel(t, model), ...hedef.map((h) => aiProHedef(t, h))].join(" · ");
  }
  return mod;
};
