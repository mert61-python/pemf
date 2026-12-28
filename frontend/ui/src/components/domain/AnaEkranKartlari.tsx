// Author: mertaygn, cglrgrkn
/**
 * ANA EKRAN İŞ KARTLARI (istem 136 G5b-1b, B2 — taslak `ZINCIR\ux\taslak\ux3\ana-{V,A}-ideal`).
 *
 * Ana Ekran cihazın parçalarını değil kişinin İŞİNİ gösterir (UX-003 / 042 / 111): boşta en üstte büyük "Yeni seans" (araştırmada "Yeni deney")
 * + son hastalar (araştırmada son deneyler + son analizler). Hiç kayıt yoksa 3 adımlı karşılama kartı (UX-071). Kartlar seansı BAŞLATMAZ:
 * Kontrol ekranını açar (sürüşten önce değerleri gösteren onay orada — LISTE-243 §3 "KALDIRILMAZ"); hasta seçimi Kontrol'e taşınır.
 * Veri ağdan GEÇ gelir (S-242.5): liste açılışta ve `tazele` her değiştiğinde (bağlantı gelince, seans bitince) yeniden okunur.
 * INC-A-38 (Y666): kartlar GÖRÜNEN listeyi (`gorunenListe` — kimlik + kapsam kapısı, Ana Ekran uygular) çizer; kimliksizken kayıt YOK, istem VAR.
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { apiGet } from "@/services/apiClient";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import { emitToast } from "@/services/toastBridge";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { listeDurumu, type GorunenListe, type ListeDurumu } from "@/utils/anaEkran";
import { tarihSaatMetni } from "@/utils/tarihBicimi";
import { modEtiketi } from "@/utils/seansDegerEtiketi";
import { kisaSeansSaniyesi } from "@/utils/seansSuresi";

export const SON_HASTA_SAYISI = 3;
export const SON_DENEY_SAYISI = 5;
export const SON_ANALIZ_SAYISI = 3;
/**
 * INC-A-38 + DOG-3: listeler SAYFALI istenir (limitsiz `/patients` binlerce kayıtlı klinikte tüm tabloyu alan alan deşifre eder, DB kilidini
 * tutar — DENETIM P2). Kapsam istemcide süzüldüğü için sayfa gösterilenden BÜYÜK: "Benim" son kayıtları başkalarınınkiler arasından seçilir.
 */
export const ANA_LISTE_SAYFASI = 30;

export interface AnaHasta {
  id?: string;
  name: string;
  species?: string;
  breed?: string;
  owner?: string | null;
  age?: string | number | null;
  weight?: string | number | null;
  operator_email?: string | null;
}

export interface AnaSeans {
  id?: number;
  patient_name?: string | null;
  session_date?: string;
  start_time?: string;
  started_epoch?: number | null;
  treatment_mode?: string;
  end_time?: string;
  duration_minutes?: number | null;
  /** BG60: AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
  operator_email?: string | null;
}

export interface AnaAnaliz {
  id?: number;
  created_at?: string;
  module_id?: string;
  module_label?: string;
  patient_name?: string;
  operator_email?: string | null;
}

/**
 * GEÇ GELEN liste. `yol` null → istek YOK (profilde kullanılmayan liste). `tazele` değişince yeniden okunur; eski yanıt (bağımlılık
 * değiştikten sonra gelen) YAZILMAZ. Yeniden okurken önceki liste ekranda KALIR (titreme yok).
 */
export function useAnaEkranListesi<T>(yol: string | null, zarfli: boolean, enCok: number, tazele: string): ListeDurumu<T> {
  const [durum, setDurum] = useState<ListeDurumu<T>>({ tur: "yukleniyor" });
  useEffect(() => {
    if (!yol) return undefined;
    let gecerli = true;
    void apiGet<unknown>(yol, null, { silent: true }).then((yanit) => {
      if (gecerli) setDurum(listeDurumu<T>(yanit, zarfli, enCok));
    });
    return () => {
      gecerli = false;
    };
  }, [yol, zarfli, enCok, tazele]);
  return durum;
}

function seansZamani(s: AnaSeans): string {
  if (typeof s.started_epoch === "number" && Number.isFinite(s.started_epoch)) return tarihSaatMetni(s.started_epoch * 1000);
  return tarihSaatMetni(`${s.session_date ?? ""} ${s.start_time ?? ""}`.trim());
}

/** `ikincil` (TG 9): cihaz bağlı değilken düğme öne çıkmaz (basılabilir kalır — ekran hazırlığı cihazsız da yapılır).
 *  `ipucu`: düğmenin erişilebilirlik ipucu — çağıran verir (Ana Ekran veterinerde kritik listeli `ana.kontrolPanelinden`, K-5 kaynağı orada). */
export function YeniSeansKarti({ arastirma, ikincil, ipucu, onBaslat }: { arastirma: boolean; ikincil: boolean; ipucu: string; onBaslat: () => void }) {
  const { t } = useTranslation();
  return (
    <Card style={styles.kart}>
      <Text style={styles.buyukBaslik}>{arastirma ? t("ana.yeniDeney.baslik") : t("ana.yeniSeans.baslik")}</Text>
      <Text style={styles.aciklama}>{arastirma ? t("ana.yeniDeney.aciklama") : t("ana.yeniSeans.aciklama")}</Text>
      <Pressable
        testID={arastirma ? "ana-yeni-deney" : "ana-yeni-seans"}
        accessibilityRole="button"
        accessibilityHint={ipucu}
        onPress={onBaslat}
        style={[styles.anaDugme, ikincil && styles.anaIkincil]}
      >
        <Text style={[styles.anaDugmeYazi, ikincil && styles.anaIkincilYazi]}>{arastirma ? t("ana.yeniDeney.dugme") : t("ana.yeniSeans.dugme")}</Text>
      </Pressable>
    </Card>
  );
}

function KartBasligi({ baslik, tumuTestID, onTumu }: { baslik: string; tumuTestID: string; onTumu: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.baslikSatiri}>
      <Text style={styles.kartBaslik}>{baslik}</Text>
      <Pressable testID={tumuTestID} accessibilityRole="link" onPress={onTumu} style={styles.bagDugme}>
        <Text style={styles.bagYazi}>{t("ana.sonHastalar.tumu")}</Text>
      </Pressable>
    </View>
  );
}

/** INC-A-38: kimliksizken kartın tek satırı — metin çağırandan (`kimlikIstemi` tek kaynak; Y113 arızası dahil). */
function KimlikIstemiSatiri({ metin }: { metin: string }) {
  return (
    <Text style={styles.uyari} testID="ana-kimlik-istemi">
      {metin}
    </Text>
  );
}

export function SonHastalarKarti({
  durum,
  kimlikIstemi,
  onSeans,
  onTumu,
  onEkle,
}: {
  durum: GorunenListe<AnaHasta>;
  kimlikIstemi: string;
  onSeans: (h: AnaHasta) => void;
  onTumu: () => void;
  onEkle: () => void;
}) {
  const { t } = useTranslation();
  if (durum.tur === "yukleniyor") return null;
  return (
    <View testID="ana-son-hastalar">
    <Card style={styles.kart}>
      <KartBasligi baslik={t("ana.sonHastalar.baslik")} tumuTestID="ana-son-hastalar-tumu" onTumu={onTumu} />
      {durum.tur === "okunamadi" ? (
        <Text style={styles.uyari}>{t("ana.sonHastalar.okunamadi")}</Text>
      ) : durum.tur === "kimlikYok" ? (
        <KimlikIstemiSatiri metin={kimlikIstemi} />
      ) : durum.liste.length === 0 ? (
        <Text style={styles.satirAlt}>{t("ana.sonHastalar.kapsamdaYok", { hastalar: t("kabuk.menu.hastalar"), tumKapsam: t("hasta.sozluk.klinik.tumKapsam") })}</Text>
      ) : (
        durum.liste.map((h, i) => (
          <View key={h.id ?? `${h.name}-${i}`} style={styles.satir}>
            <View style={styles.satirMetin}>
              <Text style={styles.satirAd} numberOfLines={1}>{h.name}</Text>
              {/* SHP-12 b dersi: boş alan tek başına "·" bırakmaz */}
              <Text style={styles.satirAlt} numberOfLines={1}>{[h.species, h.breed].filter(Boolean).join(" · ")}</Text>
            </View>
            <Pressable
              testID={`ana-son-hasta-${i}`}
              accessibilityRole="button"
              accessibilityLabel={t("ana.sonHastalar.seansEtiketi", { ad: h.name })}
              onPress={() => onSeans(h)}
              style={styles.ikincilDugme}
            >
              <Text style={styles.ikincilYazi}>{t("ana.sonHastalar.seans")}</Text>
            </Pressable>
          </View>
        ))
      )}
      <Pressable testID="ana-hasta-ekle" accessibilityRole="button" onPress={onEkle} style={styles.bagDugme}>
        <Text style={styles.bagYazi}>{t("ana.sonHastalar.ekle")}</Text>
      </Pressable>
    </Card>
    </View>
  );
}

export function SonDeneylerKarti({
  durum,
  kimlikIstemi,
  onTumu,
}: {
  durum: GorunenListe<AnaSeans>;
  kimlikIstemi: string;
  onTumu: () => void;
}) {
  const { t } = useTranslation();
  if (durum.tur === "yukleniyor") return null;
  return (
    <View testID="ana-son-deneyler">
    <Card style={styles.kart}>
      <KartBasligi baslik={t("ana.sonDeneyler.baslik")} tumuTestID="ana-son-deneyler-tumu" onTumu={onTumu} />
      {durum.tur === "okunamadi" ? (
        <Text style={styles.uyari}>{t("ana.sonDeneyler.okunamadi")}</Text>
      ) : durum.tur === "kimlikYok" ? (
        <KimlikIstemiSatiri metin={kimlikIstemi} />
      ) : durum.liste.length === 0 ? (
        <Text style={styles.satirAlt}>{t("ana.sonDeneyler.kapsamdaYok")}</Text>
      ) : (
        durum.liste.map((s, i) => {
          const alan = {
            tarih: seansZamani(s),
            ornek: s.patient_name || t("ana.sonDeneyler.ornekYok"),
            mod: modEtiketi(t, s.treatment_mode || "") || "—",
          };
          const kisaSn = kisaSeansSaniyesi(s); // BG60: 1 dakikadan kısa deney "0 dk" değil saniye (Geçmiş'le aynı kural)
          return (
            <Text key={s.id ?? i} style={styles.satirAlt} testID={`ana-son-deney-${i}`}>
              {/* G5b1b-8: süresi bilinmeyen deney "0 dk" yazmaz (uydurma) — süresiz satır. */}
              {kisaSn !== null ? t("ana.sonDeneyler.satirSn", { ...alan, s: kisaSn }) : s.duration_minutes == null
                ? t("ana.sonDeneyler.satirSuresiz", alan)
                : t("ana.sonDeneyler.satir", { ...alan, sure: s.duration_minutes })}
            </Text>
          );
        })
      )}
      {/* UX-042 [Dışa aktar]: dışa aktarma (CSV / PDF, seçimli) Geçmiş'te — düğme gerçeği söyler: oraya götürür */}
      <Pressable testID="ana-disa-aktar" accessibilityRole="link" onPress={onTumu} style={styles.bagDugme}>
        <Text style={styles.bagYazi}>{t("ana.sonDeneyler.disaAktar")}</Text>
      </Pressable>
    </Card>
    </View>
  );
}

/**
 * MET-4 (INC-A-40): sunucu `module_label`'ı TÜRKÇE yazar (kayıt anının dili) — bilinen modül kimliği seçili dildeki başlık anahtarına
 * eşlenir (anahtarlar B'nin `ai.json`'u, YALNIZ OKUNUR; TR değerleri sunucu etiketiyle BAYT BAYT aynı). Bilinmeyen kimlikte etiket AYNEN.
 */
export function analizModulAdi(t: TFunction, a: AnaAnaliz): string | undefined {
  switch (a.module_id) {
    case "em_petri":
      return t("ai.petri.baslik");
    case "em_fantom":
      return t("ai.fantom.baslik");
    case "kidney_ct":
      return t("ai.modul.bobrekCt.ad");
    default:
      return a.module_label;
  }
}

export function SonAnalizlerKarti({
  durum,
  kimlikIstemi,
  onTumu,
}: {
  durum: GorunenListe<AnaAnaliz>;
  kimlikIstemi: string;
  onTumu: () => void;
}) {
  const { t } = useTranslation();
  if (durum.tur === "yukleniyor") return null;
  return (
    <View testID="ana-son-analizler">
    <Card style={styles.kart}>
      <KartBasligi baslik={t("ana.sonAnalizler.baslik")} tumuTestID="ana-son-analizler-tumu" onTumu={onTumu} />
      {durum.tur === "okunamadi" ? (
        <Text style={styles.uyari}>{t("ana.sonAnalizler.okunamadi")}</Text>
      ) : durum.tur === "kimlikYok" ? (
        <KimlikIstemiSatiri metin={kimlikIstemi} />
      ) : durum.liste.length === 0 ? (
        <Text style={styles.satirAlt}>{durum.hamBos ? t("ana.sonAnalizler.bos") : t("ana.sonAnalizler.kapsamdaYok")}</Text>
      ) : (
        durum.liste.map((a, i) => (
          <Text key={a.id ?? i} style={styles.satirAlt} testID={`ana-son-analiz-${i}`}>
            {[analizModulAdi(t, a), a.patient_name || t("ana.sonDeneyler.ornekYok"), tarihSaatMetni(a.created_at)].filter(Boolean).join(" · ")}
          </Text>
        ))
      )}
    </Card>
    </View>
  );
}

/** DA-38: bu profilin ilk tanıtımı. Bölüm yoksa ya da tanıtım zaten açıksa çizilmez; gerçek cihaz engeli varsa soluktur, dokununca nedeni. */
function TanitimiIzle() {
  const { t } = useTranslation();
  const o = useOgretici();
  if (!o || o.bolumler.length === 0 || o.durum.bolum) return null;
  const engel = o.engel ? engelMetni(t, o.engel) : null;
  return (
    <Pressable testID="ana-karsilama-tanitim" accessibilityRole="button" accessibilityHint={engel ?? undefined} style={[styles.bagDugme, !!engel && styles.soluk]}
      onPress={() => (engel ? emitToast(engel, "info") : void o.baslat(o.bolumler[0].id))}>
      <Text style={styles.bagYazi}>{t("ana.karsilama.tanitim")}</Text>
    </Pressable>
  );
}

/** UX-071: hiç kayıt yokken 3 adım + "Tanıtımı izle". İlk açılış önerisi ayrı (`TanitimOnerisi`, sırası PemfApp'te). */
export function KarsilamaKarti({ arastirma, onEkle, onBaslat }: { arastirma: boolean; onEkle: () => void; onBaslat: () => void }) {
  const { t } = useTranslation();
  const adimlar = arastirma
    ? [t("ana.karsilama.adim1Arastirma"), t("ana.karsilama.adim2Arastirma"), t("ana.karsilama.adim3Arastirma")]
    : [t("ana.karsilama.adim1"), t("ana.karsilama.adim2"), t("ana.karsilama.adim3")];
  return (
    <View testID="ana-karsilama">
    <Card style={styles.kart}>
      <Text style={styles.kartBaslik}>{arastirma ? t("ana.karsilama.baslikArastirma") : t("ana.karsilama.baslik")}</Text>
      {adimlar.map((a, i) => (
        <View key={a} style={styles.adim}>
          <View style={styles.adimNo}>
            <Text style={styles.adimNoYazi}>{i + 1}</Text>
          </View>
          <Text style={styles.adimYazi}>{a}</Text>
        </View>
      ))}
      <View style={styles.dugmeSatiri}>
        <Pressable testID="ana-karsilama-ekle" accessibilityRole="button" onPress={onEkle} style={styles.ikincilDugme}>
          <Text style={styles.ikincilYazi}>{arastirma ? t("ana.karsilama.ekleArastirma") : t("ana.karsilama.ekle")}</Text>
        </Pressable>
        <Pressable testID="ana-karsilama-baslat" accessibilityRole="button" onPress={onBaslat} style={styles.ikincilDugme}>
          <Text style={styles.ikincilYazi}>{arastirma ? t("ana.karsilama.baslatArastirma") : t("ana.karsilama.baslat")}</Text>
        </Pressable>
      </View>
      <TanitimiIzle />
    </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  kart: { gap: spacing.sm },
  buyukBaslik: { color: colors.text, fontSize: typography.title, fontWeight: "800" },
  aciklama: { color: colors.textMuted, fontSize: typography.body },
  // UX-075: ana düğme zemini `primaryStrong` (beyaz yazıyla 5,4 : 1)
  anaDugme: {
    minHeight: touch.min + spacing.sm,
    borderRadius: radius.btn,
    backgroundColor: colors.primaryStrong,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs,
  },
  anaDugmeYazi: { color: colors.white, fontSize: typography.subtitle, fontWeight: "800" },
  anaIkincil: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.primary },
  anaIkincilYazi: { color: colors.primary },
  baslikSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  kartBaslik: { flex: 1, color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  bagDugme: { minHeight: touch.min, minWidth: touch.min, justifyContent: "center", alignSelf: "flex-start" },
  bagYazi: { color: colors.primary, fontSize: typography.body, fontWeight: "700" },
  soluk: { opacity: 0.45 },
  satir: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  satirMetin: { flex: 1, minWidth: 0 },
  satirAd: { color: colors.text, fontSize: typography.body, fontWeight: "700" },
  satirAlt: { color: colors.textMuted, fontSize: typography.small },
  uyari: { color: colors.warning, fontSize: typography.small, fontWeight: "700" },
  ikincilDugme: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.md,
    borderRadius: radius.btn,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  ikincilYazi: { color: colors.primary, fontSize: typography.body, fontWeight: "700" },
  adim: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  adimNo: {
    width: touch.min * 0.6,
    height: touch.min * 0.6,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  adimNoYazi: { color: colors.text, fontSize: typography.body, fontWeight: "800" },
  adimYazi: { flex: 1, color: colors.text, fontSize: typography.body },
  dugmeSatiri: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
