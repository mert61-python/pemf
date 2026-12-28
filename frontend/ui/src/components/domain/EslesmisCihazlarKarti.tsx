// Author: mertaygn, cglrgrkn
/**
 * "Eşleşmiş cihazlar" kartı — LE1 (istem 68 · sahip Y329): klinik ağında yetkili erişim YALNIZ eşleştirilmiş cihaza; eşleştirmeyi
 * iptal yolu CİHAZIN KENDİ EKRANINDA. Ayarlar onu yalnız cihazın kendi ekranında (`cihazEkrani` = web + backend bu makinede; INC-E-37 (3)) çizer; backend de liste ve
 * kaldırma uçlarını yalnız loopback'ten kabul eder (telefon kendi ya da başkasının eşleştirmesini yönetemez).
 *
 * Kaldırılan cihazın anahtarı sunucuda ANINDA geçersiz olur; o cihaz yeniden kod girmeden hasta verisine ulaşamaz. ACİL DURDUR her
 * cihazdan anahtarsız çalışmaya devam eder (metin bunu söyler — Ö.4-Y8). Liste alınamazsa sessiz kalınmaz: eylem söyleyen ileti.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { MonitorSmartphone } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { tanitimGecidiAcik } from "@/services/tanitimGecidi";
import { useToast } from "@/components/ui/ToastProvider";
import { tarihSaatMetni } from "@/utils/tarihBicimi";
import type { UserMode } from "@/context/UserModeContext";

export interface EslesmisCihaz {
  kimlik: string;
  ad: string;
  tarih: string;
  /** S-242.4 · TE-13: bu eşleşmenin anahtarıyla son geçerli istek ("" = bu açılıştan beri görülmedi; eski backend alanı göndermez). */
  sonGorulme?: string;
}

/** S-242.4 · TE-13: liste ekran açıkken kendiliğinden tazelenir — yeni eşleşme (telefonda kod girildi) çıkıp girmeden görünür (15-12
 *  LattePanda: ikinci satır ancak Ayarlar'dan çıkıp girince gelmişti). Yalnız cihazın kendi ekranı (loopback) — ucuz. */
export const LISTE_YENILEME_MS = 5000;
const UA_TARAYICI = /^Mozilla\//;
const UA_UYGULAMA = /^[A-Za-z][\w.-]*\/\d/;

/** S-242.4: eski kayıtların adı istemcinin User-Agent'ıydı (`okhttp/4.12.0`, `Mozilla/5.0 …`) — iki telefon ayırt edilemiyordu. Böyle bir
 *  ad listede "Telefon (<eşleşme tarihi>)" / "Tarayıcı (<eşleşme tarihi>)" görünür; kayıt DEĞİŞMEZ (VERİ). */
export function gorunenAd(c: EslesmisCihaz, t: TFunction): string {
  const ad = (c.ad || "").trim();
  if (!ad) return t("ayarlar.eslesmisCihazlar.adsiz");
  // INC-D-6 (Y585): tarih uygulamanın TEK biçiminde (`utils/tarihBicimi`, UX-077) — eskiden ayrı "GG-AA SS:DD" dilimleyicisi.
  if (UA_TARAYICI.test(ad)) return t("ayarlar.eslesmisCihazlar.tarayiciTarihli", { tarih: tarihSaatMetni(c.tarih) });
  if (UA_UYGULAMA.test(ad)) return t("ayarlar.eslesmisCihazlar.telefonTarihli", { tarih: tarihSaatMetni(c.tarih) });
  return ad;
}

/** `onKodYenilendi`: S-LE.3 — yeni eşleştirme kodu (Ayarlar ekrandaki kodu günceller). `profilKipi`: INC-E-38 (3) — açıklamanın dili
 *  (ev sahibinde "hayvanlarınızın bilgileri", araştırmada "örnek kayıtları" — sahip kararı #12; verilmezse klinik metni). */
export function EslesmisCihazlarKarti({ onKodYenilendi, profilKipi }: { onKodYenilendi?: (kod: string) => void; profilKipi?: UserMode }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [cihazlar, setCihazlar] = useState<EslesmisCihaz[] | null>(null);
  const [hata, setHata] = useState(false);
  const [mesgul, setMesgul] = useState("");
  // TE-8: geri çağırma ref'te — liste yoklaması (`yukle` + zamanlayıcı) çağıranın her çiziminde yeniden kurulmasın.
  const kodGeriCagir = useRef(onKodYenilendi);
  kodGeriCagir.current = onKodYenilendi;

  const yukle = useCallback(async () => {
    const r = await apiGet<{ cihazlar?: EslesmisCihaz[]; kod?: string } | null>("/auth/eslesmis-cihazlar", null, { silent: true });
    if (!r || !Array.isArray(r.cihazlar)) {
      setHata(true);
      return;
    }
    setHata(false);
    setCihazlar(r.cihazlar);
    // TE-8 (Y529-3): kod her başarılı eşleşmede TÜKETİLİR → ekrandaki kod da her yoklamada tazelenir (GEÇ GELEN VERİ: telefon kodu
    // girince ekran eski kodu göstermeye devam ediyordu; ikinci cihaz eski kodla 403 alırdı). Eski backend `kod` göndermez → dokunulmaz.
    if (typeof r.kod === "string" && r.kod) kodGeriCagir.current?.(r.kod);
  }, []);

  useEffect(() => {
    void yukle();
    const zamanlayici = setInterval(() => void yukle(), LISTE_YENILEME_MS); // S-242.4 · TE-13: geç gelen eşleşme de görünür
    return () => clearInterval(zamanlayici);
  }, [yukle]);

  /** DA-39: tanıtımda istek gönderilmez — "kaldırılamadı / yenilenemedi, yeniden deneyin" değil gerçek neden söylenir. */
  const tanitimdaYapilmaz = (): boolean => {
    if (!tanitimGecidiAcik()) return false;
    showToast(t("ogretici.gecit.yapilmaz"), "info");
    return true;
  };

  const kaldir = async (c: EslesmisCihaz) => {
    if (tanitimdaYapilmaz()) return;
    // BG90: yanlış satıra dokunuş telefonu sormadan düşürüyordu; soru hangi telefon olduğunu söyler.
    const onay = await platformConfirm(t("ayarlar.eslesmisCihazlar.kaldirBaslik"), t("ayarlar.eslesmisCihazlar.kaldirGovde", { ad: gorunenAd(c, t) }),
      t("ayarlar.eslesmisCihazlar.kaldir"), { tehlikeli: true });
    if (!onay) return;
    setMesgul(c.kimlik);
    const r = await apiPost<{ ok?: boolean } | null>(
      "/auth/eslesmis-cihazlar/" + encodeURIComponent(c.kimlik) + "/kaldir",
      {},
      null,
      { silent: true },
    );
    setMesgul("");
    if (r?.ok) {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirildi"), "success");
    } else {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirilamadi"), "error");
    }
    await yukle();
  };

  // LE1 S-LE.3 (sahip 28-11): kodu yenile — eski kod hemen geçersiz, eşleşmiş telefonlar etkilenmez (backend yalnız loopback + JSON).
  const koduYenile = async () => {
    if (tanitimdaYapilmaz()) return;
    const onay = await platformConfirm(t("ayarlar.eslesmisCihazlar.koduYenileBaslik"), t("ayarlar.eslesmisCihazlar.koduYenileGovde"));
    if (!onay) return;
    setMesgul("kod");
    const r = await apiPost<{ kod?: string } | null>("/auth/eslestirme-kodu/yenile", {}, null, { silent: true });
    setMesgul("");
    if (r?.kod) {
      onKodYenilendi?.(r.kod);
      showToast(t("ayarlar.eslesmisCihazlar.koduYenilendi", { kod: r.kod }), "success");
    } else {
      showToast(t("ayarlar.eslesmisCihazlar.koduYenilenemedi"), "error");
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.baslikSatiri}>
        <MonitorSmartphone color={colors.primary} size={20} />
        <Text style={styles.baslik}>{t("ayarlar.eslesmisCihazlar.baslik")}</Text>
      </View>
      <Text style={styles.aciklama}>
        {profilKipi === "pet_owner" ? t("ayarlar.eslesmisCihazlar.aciklamaEvSahibi")
          : profilKipi === "researcher" ? t("ayarlar.eslesmisCihazlar.aciklamaArastirma") : t("ayarlar.eslesmisCihazlar.aciklama")}
      </Text>
      {hata ? (
        <Text style={styles.hata} testID="eslesmis-hata">{t("ayarlar.eslesmisCihazlar.listeAlinamadi")}</Text>
      ) : cihazlar && cihazlar.length === 0 ? (
        <Text style={styles.aciklama} testID="eslesmis-bos">{t("ayarlar.eslesmisCihazlar.bos")}</Text>
      ) : (
        (cihazlar ?? []).map((c) => (
          <View key={c.kimlik} style={styles.satir} testID={`eslesmis-${c.kimlik}`}>
            <View style={styles.satirMetin}>
              <Text style={styles.ad} numberOfLines={1}>{gorunenAd(c, t)}</Text>
              <Text style={styles.tarih}>{t("ayarlar.eslesmisCihazlar.tarih", { tarih: tarihSaatMetni(c.tarih) })}</Text>
              {c.sonGorulme !== undefined ? (
                <Text style={styles.tarih} testID={`eslesmis-gorulme-${c.kimlik}`}>
                  {c.sonGorulme
                    ? t("ayarlar.eslesmisCihazlar.sonGorulme", { tarih: tarihSaatMetni(c.sonGorulme) })
                    : t("ayarlar.eslesmisCihazlar.sonGorulmeYok")}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity
              style={styles.kaldir}
              onPress={() => void kaldir(c)}
              disabled={mesgul === c.kimlik}
              accessibilityRole="button"
              accessibilityLabel={t("ayarlar.eslesmisCihazlar.kaldirEtiketi", { ad: gorunenAd(c, t) })}
              testID={`eslesmis-kaldir-${c.kimlik}`}
            >
              <Text style={styles.kaldirMetni}>{t("ayarlar.eslesmisCihazlar.kaldir")}</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
      <TouchableOpacity
        style={styles.yenile}
        onPress={() => void koduYenile()}
        disabled={mesgul === "kod"}
        accessibilityRole="button"
        accessibilityLabel={t("ayarlar.eslesmisCihazlar.koduYenile")}
        testID="eslesme-kodu-yenile"
      >
        <Text style={styles.yenileMetni}>{t("ayarlar.eslesmisCihazlar.koduYenile")}</Text>
      </TouchableOpacity>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md, gap: spacing.sm },
  baslikSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  baslik: { fontSize: typography.subtitle, fontWeight: "700", color: colors.text },
  aciklama: { fontSize: typography.caption, color: colors.textMuted },
  hata: { fontSize: typography.caption, color: colors.danger },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  satirMetin: { flex: 1 },
  ad: { fontSize: typography.body, fontWeight: "600", color: colors.text },
  tarih: { fontSize: typography.caption, color: colors.textMuted },
  kaldir: {
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  kaldirMetni: { color: colors.danger, fontWeight: "700" },
  yenile: {
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  yenileMetni: { color: colors.primary, fontWeight: "700" },
});
