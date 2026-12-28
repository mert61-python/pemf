// Author: mertaygn, cglrgrkn
/**
 * UX-024 (Y562, LİSTE-243-TAMAM B4; R243 D:G5b-4b) — HASTA SAYFASI.
 * ====================================================================
 * KUSUR: Hastalar listesinde karta dokununca hiçbir şey açılmıyordu; yalnız üç yazısız simge vardı, hastanın geçmişine giden yol yoktu.
 * Karta dokun → bu sayfa: bilgi · son seanslar · son yapay zekâ sonucu · [▶ Seans başlat] [Düzenle] [Sil] (yazılı).
 * - Son seanslar Geçmiş listesinden (`/history/`, profil süzgeci sunucuda — `X-PEMF-Profil`) KİMLİKLE süzülür (INC-D-69, `seansHastasi`); en çok
 *   5; "Tüm seansları Geçmiş'te gör ›" Geçmiş'i bu hastanın GÖRÜNÜR süzgeciyle açar (UX-013 tek kullanımlık istek).
 * - "Kayıtlı seans yok" YALNIZ doğruyken yazılır: bakılan sayfa doluysa "daha eski kayıtlar olabilir", "Benim" kapsamında "kendi seanslarınız".
 * - Ev sahibine seans / cihaz kaydı SIZMAZ (Geçmiş'te seanslar sekmesi yok — `gecmisSekmeleri`): çağıran `seanslarGoster` vermez.
 * - Eylemler çağıranın (PatientScreen) mevcut işlevleridir — silme / düzenleme / başlatma kuralları AYNEN orada (kimlik, Y92, Y349).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { colors, layoutMax, radius, rs, spacing, touch, typography } from "@/theme/tokens";
import { seansDurumTonu } from "@/utils/seansDurumTonu";
import { inScope, type PatientScope } from "@/utils/patientScope";
import { seansHastaEslesmesi } from "@/utils/seansHastasi";
import { seansSureMetni, seansTarihi, statusEtiketi } from "@/utils/seansSatiri";

/** Son seanslar listesinin en çok satırı (fazlası "Tüm seanslar" ile Geçmiş'te). */
export const HASTA_SAYFASI_SEANS = 5;
/** Bakılan en yeni seans sayısı (tek sayfa) — sayfa DOLU geldiyse daha eskisi olabilir. */
export const HASTA_SAYFASI_BAKILAN = 50;
/** INC-B-46 (3): gösterilen satırlardan biri sürüyor görünürken yineleme aralığı — Seans Geçmişi'nin yedeğiyle aynı (`GECMIS_YENILEME_MS`). */
const AKTIF_SATIR_YENILEME_MS = 30_000;


const TON_RENGI = { iyi: colors.success, dikkat: colors.warning, gri: colors.textMuted, kotu: colors.danger, suruyor: colors.primary } as const;

export function HastaSayfasi({
  id,
  ad,
  adTek,
  kayitliKimlikler,
  altBaslik,
  bilgiler,
  sonAnaliz,
  kapsam,
  onSeansBaslat,
  onTumSeanslar,
  onDuzenle,
  onSil,
  onClose,
}: {
  /** Hastanın kimliği — seanslar bununla eşlenir (kimliksiz eski kayıtta yok). */
  id?: string | null;
  /** Hasta / örnek / hayvan adı (sayfa yalnız açıkken çizilir — çağıran söker). */
  ad: string;
  /** Bu ad kayıtlı hastalar içinde tek mi (`adTekMi`). */
  adTek: boolean;
  /** INC-B-45 (1): kayıtlı hastaların kimlikleri — silinmiş yinelenen kartın aynı adlı seansı sayıya girsin. */
  kayitliKimlikler?: readonly (string | null | undefined)[];
  altBaslik: string;
  /** Çağıranın kartla AYNI kuralla hazırladığı dolu bilgi satırları (profil sözlüğü orada). */
  bilgiler: string[];
  sonAnaliz: string | null;
  /** INC-A-38 (KVKK): `/history/` operatör süzgeci UYGULAMAZ → liste ekranın KENDİ kapsamıyla süzülür (D2.70 · Y103: kimliksizken kayıt yok). */
  kapsam: { scope: PatientScope; myEmail: string };
  onSeansBaslat?: () => void;
  /** Verilirse "Son seanslar" bölümü + "Tüm seansları Geçmiş'te gör ›" çizilir; ev sahibinde VERİLMEZ (seans sızmaz). */
  onTumSeanslar?: () => void;
  onDuzenle: () => void;
  onSil: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [okunan, setOkunan] = useState<any[] | null | "hata">(null);
  const seanslarGoster = onTumSeanslar !== undefined;
  // INC-D-68 (Y221): telefonda bu pencere kabuğun ACİL DURDUR'unu örter → sürüşte / belirsizlikte çizilmez, açıksa kapanır.
  const acik = useSurusteKapananPencere(true, onClose);

  const istekRef = useRef(0);
  const sonOkunanRef = useRef(0);
  const seanslariIste = useCallback(() => {
    const sira = ++istekRef.current;
    void apiGet<any[] | null>(`/history/?limit=${HASTA_SAYFASI_BAKILAN}`, null, { silent: true }).then((liste) => {
      if (!Array.isArray(liste)) setOkunan((once) => (Array.isArray(once) ? once : "hata")); // okunamayan yenileme listeyi SİLMEZ
      else if (sira > sonOkunanRef.current) { // önce istenenin GEÇ yanıtı yenisini ezmez
        sonOkunanRef.current = sira;
        setOkunan(liste);
      }
    });
  }, []);
  useEffect(() => {
    if (seanslarGoster) seanslariIste();
  }, [seanslarGoster, seanslariIste]);
  // INC-D-73 (5), GEÇ GELEN VERİ (Seans Geçmişi'nin `sessizTazele` deseni): sayfa açıkken bağlantı gelince ve canlı seans AKTİF → BİTTİ olunca
  // liste çarksız yenilenir ("Seanslar yüklenemedi" kalmaz, biten seans görünür).
  const { snapshot, wsConnected } = useLiveData();
  const canliAktif = snapshot?.activeTreatment?.isActive === true;
  const oncekiRef = useRef({ wsConnected, canliAktif });
  useEffect(() => {
    const once = oncekiRef.current;
    oncekiRef.current = { wsConnected, canliAktif };
    if (seanslarGoster && ((wsConnected && !once.wsConnected) || (once.canliAktif && !canliAktif))) seanslariIste();
  }, [seanslarGoster, wsConnected, canliAktif, seanslariIste]);

  // Süzme ÇİZERKEN (kimlik, kapsam ya da hasta listesi sonradan değişirse yanıt beklenmeden yeniden süzülür).
  const kapsamdakiler = Array.isArray(okunan) ? okunan.filter((s) => inScope(s, kapsam.scope, kapsam.myEmail)) : [];
  const eslesme = (s: any) => seansHastaEslesmesi(s, { id, ad, adTek, kayitliKimlikler });
  const seanslar = kapsamdakiler.filter((s) => eslesme(s) === "evet").slice(0, HASTA_SAYFASI_SEANS);
  const belirsiz = kapsamdakiler.filter((s) => eslesme(s) === "belirsiz").length;
  // INC-B-46 (3), GEÇ GELEN VERİ: Durdur / ACİL DURDUR'da "bitti" yayını kayıt kapanışından ÖNCE gelir → kenardaki tek yenileme satırı hâlâ
  // "Aktif" okuyabilir. Sürüyor görünen satır varken aralıkla sessiz yinelenir, satır kapanınca durur.
  const aktifSatirVar = seanslar.some((s) => seansDurumTonu(s.session_status) === "suruyor");
  useEffect(() => {
    if (!aktifSatirVar) return undefined;
    const saat = setInterval(seanslariIste, AKTIF_SATIR_YENILEME_MS);
    return () => clearInterval(saat);
  }, [aktifSatirVar, seanslariIste]);
  const eskisiOlabilir = Array.isArray(okunan) && okunan.length >= HASTA_SAYFASI_BAKILAN && seanslar.length < HASTA_SAYFASI_SEANS;

  return (
    <Modal visible={acik} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.arka}>
        <View style={styles.kart} testID="hasta-sayfasi">
          <View style={styles.baslikSatiri}>
            <View style={styles.baslikMetni}>
              <Text style={styles.baslik} numberOfLines={2}>{ad}</Text>
              {altBaslik ? <Text style={styles.alt} numberOfLines={1}>{altBaslik}</Text> : null}
            </View>
            <TouchableOpacity style={styles.ikincil} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("ortak.kapat")} testID="hasta-sayfasi-kapat">
              <Text style={styles.ikincilYazi}>{t("ortak.kapat")}</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.govde}>
            {bilgiler.length > 0 ? (
              <View style={styles.bilgiler}>
                {bilgiler.map((b) => <Text key={b} style={styles.bilgi}>{b}</Text>)}
              </View>
            ) : null}
            {sonAnaliz ? <Text style={styles.bilgi} testID="hasta-sayfasi-son-analiz">{sonAnaliz}</Text> : null}
            {seanslarGoster ? (
              <View style={styles.bolum} testID="hasta-sayfasi-seanslar">
                <Text style={styles.bolumBaslik} accessibilityRole="header">{t("hasta.sayfa.sonSeanslar")}</Text>
                {okunan === null ? (
                  <ActivityIndicator color={colors.primary} />
                ) : okunan === "hata" ? (
                  <>
                    <Text style={styles.soluk}>{t("hasta.sayfa.seanslarYuklenemedi")}</Text>
                    <TouchableOpacity style={[styles.ikincil, styles.tekrarDene]} onPress={() => { setOkunan(null); seanslariIste(); }} accessibilityRole="button" testID="hasta-sayfasi-tekrar-dene">
                      <Text style={styles.ikincilYazi}>{t("ortak.tekrarDene")}</Text>
                    </TouchableOpacity>
                  </>
                ) : seanslar.length === 0 ? (
                  eskisiOlabilir ? null : <Text style={styles.soluk}>{kapsam.scope === "all" ? t("hasta.sayfa.seansYok") : t("hasta.sayfa.seansYokBenim")}</Text>
                ) : (
                  seanslar.map((s) => {
                    const sure = seansSureMetni(t, s);
                    return (
                      <View key={s.id} style={styles.seans} testID={`hasta-sayfasi-seans-${s.id}`}>
                        <View style={[styles.nokta, { backgroundColor: TON_RENGI[seansDurumTonu(s.session_status)] }]} />
                        <Text style={styles.seansYazi}>
                          {[seansTarihi(s), statusEtiketi(s.session_status, s.durdurma_nedeni, s.kapanis_nedeni), sure].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                    );
                  })
                )}
                {eskisiOlabilir ? <Text style={styles.soluk} testID="hasta-sayfasi-eskisi-olabilir">{t("hasta.sayfa.yalnizSonlar", { n: HASTA_SAYFASI_BAKILAN })}</Text> : null}
                {belirsiz > 0 ? <Text style={styles.soluk} testID="hasta-sayfasi-ad-belirsiz">{t("hasta.sayfa.adBelirsiz", { count: belirsiz })}</Text> : null}
                <TouchableOpacity style={styles.bag} onPress={onTumSeanslar} accessibilityRole="link" testID="hasta-sayfasi-tum-seanslar">
                  <Text style={styles.bagYazi}>{t("hasta.sayfa.tumSeanslar")}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </ScrollView>
          <View style={styles.eylemler}>
            {onSeansBaslat ? (
              <TouchableOpacity style={styles.birincil} onPress={onSeansBaslat} accessibilityRole="button" testID="hasta-sayfasi-baslat">
                <Text style={styles.birincilYazi}>{t("hasta.sayfa.seansBaslat")}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.ikincil} onPress={onDuzenle} accessibilityRole="button" testID="hasta-sayfasi-duzenle">
              <Text style={styles.ikincilYazi}>{t("hasta.sayfa.duzenle")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.ikincil, styles.sil]} onPress={onSil} accessibilityRole="button" testID="hasta-sayfasi-sil">
              <Text style={[styles.ikincilYazi, { color: colors.danger }]}>{t("ortak.sil")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  arka: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center", padding: spacing.md },
  kart: {
    width: "100%",
    maxWidth: layoutMax.modal,
    maxHeight: "92%",
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  baslikSatiri: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md },
  baslikMetni: { flexGrow: 1, flexShrink: 1, flexBasis: rs(160), minWidth: rs(160) }, // DA-50: uzun adda düğme alt satıra iner, ad sıkışmaz
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  alt: { color: colors.textMuted, fontSize: typography.small },
  govde: { gap: spacing.md },
  bilgiler: { gap: spacing.xs },
  bilgi: { color: colors.text, fontSize: typography.body },
  bolum: { gap: spacing.xs },
  bolumBaslik: { color: colors.textMuted, fontSize: typography.small, fontWeight: "800" },
  soluk: { color: colors.textMuted, fontSize: typography.small },
  seans: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: rs(28) },
  nokta: { width: rs(8), height: rs(8), borderRadius: rs(4) },
  seansYazi: { color: colors.text, fontSize: typography.small, flexShrink: 1 },
  bag: { minHeight: touch.min, justifyContent: "center", alignSelf: "flex-start" },
  bagYazi: { color: colors.primary, fontSize: typography.small, fontWeight: "700" },
  eylemler: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "flex-end" },
  birincil: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primaryStrong },
  birincilYazi: { color: colors.white, fontWeight: "800", fontSize: typography.small },
  ikincil: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary },
  ikincilYazi: { color: colors.primary, fontWeight: "700", fontSize: typography.small },
  sil: { borderColor: colors.danger },
  tekrarDene: { alignSelf: "flex-start" },
});
