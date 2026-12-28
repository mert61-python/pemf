// Author: mertaygn, cglrgrkn
/**
 * SÜRÜM BANDI (sahip kararı 2026-08-22; SAHADA DÜZELTİLDİ 2026-08-23).
 *
 * ⚠️ İLK TASARIM HATASI (kullanıcı bildirdi): bant telefonun 2.3.x sürümünü CİHAZIN 1.9.x
 * sürümüyle kıyaslıyordu. İki ayrı numaralandırma şeması hiçbir zaman eşit olamaz — bant TAM
 * GÜNCEL sistemde de "Sürümler farklı" diyordu. Sürekli yanlış alarm, gerçek uyarının değerini
 * sıfırlar. DOĞRU ÖLÇÜ: yayınlanmış en son MOBİL sürüm — güncelleme altyapısıyla
 * (`guncellemeVarMi`) aynı kaynak. Cihaz sürümüyle kıyas GERİ EKLENMEZ.
 *
 * NEDEN VAR. Telefon, cihazdan bağımsız olarak eski sürümde KALABİLİR ve bu kasıtlıdır:
 * Android'de kurulumu işletim sistemi sorar; kullanıcı erteleyebilir. Güncelleme ZORUNLU
 * KILINAMAZ ve bağlantı sürüm farkında ASLA reddedilmez — bir tıbbi cihazın uzaktan ACİL
 * DURDURMASINI sürüm eşleşmesine bağlamak kabul edilemez (bkz. MobileUpdateGate). Ama "sessizce
 * eksik" de kabul edilemez: bu sürümde eklenen düzeltmelerin bir kısmı İSTEMCİ tarafındadır ve
 * eski telefonda YOKTUR. Bant, kapıda ertelenen güncellemeyi içeride görünür tutar.
 *
 * İŞ BÖLÜMÜ (çift bant olmaz — ortak ölçü `atlandiMi`, aynı modül durumu):
 *   · erteleme YOK  → MobileUpdateBanner sahnede (indirme düğmeli) — bu bant SUSAR;
 *   · kapıda ERTELENDİ → MobileUpdateBanner susar — bu bant hatırlatır (hafif, kapatılabilir).
 *
 * ⚠️ HASTA GÜVENLİĞİ: donanım çalışırken GÖSTERİLMEZ (RecoveryCodeBanner ilkesi). Ölçü
 * `useDonanimCalisiyor` — seans kaydı açık olmasa da çalışan bobin susturur.
 * ⚠️ FAIL-QUIET: ağ/manifest yoksa bant YOK — internetsiz klinikte sahte uyarı üretilmez.
 *
 * SHP-2 (sahip 21-12, telefon ekranı): bant yalnız bilgi veriyordu, güncellemek için uygulamayı kapatıp açmak gerekiyordu.
 * Artık bandın altında "Güncelle" — indirme / kurulum MobileUpdateBanner ile AYNI akış (ortak kanca `useApkGuncelleme`: ilerleme,
 * hata, seans sürerken kurulum AÇILMAZ). Güncelleme ZORUNLU DEĞİL (kapat düğmesi kalır; yalnız indirme sürerken gizli). Kapı
 * ertelemesi (`atlandiMi`) sürer → indirme boyunca MobileUpdateBanner susar, ilerlemeyi bu bant gösterir (çift bant yok).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Info, X } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useApkGuncelleme } from "@/hooks/useApkGuncelleme";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { atlandiMi, guncellemeVarMi, mevcutVersionCode, type MobilSurum } from "@/services/mobileUpdate";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

/** Kapatma, GÖRÜLEN sürüm çiftine bağlıdır: yeni bir yayın çıkınca bant yeniden görünür. */
const ANAHTAR = "pemf.surumFarki.kapatilan";

function uygulamaSurumu(): string {
  try {
    // @ts-ignore - expo-constants opsiyonel
    return require("expo-constants").default?.expoConfig?.version || "";
  } catch {
    return "";
  }
}

export function SurumFarkiBanner() {
  const { t } = useTranslation();
  const donanimCalisiyor = useDonanimCalisiyor();
  const [surum, setSurum] = useState<MobilSurum | null>(null);
  const [kapatilan, setKapatilan] = useState<string | null>(null);
  const [yuklendi, setYuklendi] = useState(false);
  // SHP-2: indirme / kurulum MobileUpdateBanner ile ORTAK kanca (kancalar erken `return`lerden ÖNCE çağrılır).
  const { oran, eta, hata, bilgi, kurulumAcildi, guncelle } = useApkGuncelleme(surum);

  useEffect(() => {
    let iptal = false;
    void (async () => {
      // İkisi de fail-quiet: okunamazsa "güncelleme yok / kapatılmamış" varsayılır.
      const [durum, kayit] = await Promise.all([
        guncellemeVarMi().catch(() => ({ varMi: false as const })),
        AsyncStorage.getItem(ANAHTAR).catch(() => null),
      ]);
      if (iptal) return;
      if (durum.varMi && durum.surum) setSurum(durum.surum);
      setKapatilan(kayit);
      setYuklendi(true);
    })();
    return () => {
      iptal = true;
    };
  }, []);

  // Güncel ya da bilinemiyor → SESSİZ. (Sahadaki yanlış alarmın kilidi: "fark" ölçüsü artık
  // yalnızca yayınlanmış son mobil sürümdür, cihazın 1.9.x sürümü değil.)
  if (!yuklendi || !surum) return null;
  // Erteleme yoksa güncelleme bandı (indirme düğmeli) zaten sahnede — aynı şeyi iki kez söyleme.
  if (!atlandiMi(surum.versionCode)) return null;
  if (donanimCalisiyor) return null;

  const cift = `${mevcutVersionCode()}|${surum.versionCode}`;
  if (kapatilan === cift) return null;

  const durum =
    hata ||
    bilgi ||
    (oran !== null
      ? t("guncelleme.indiriliyor", {
          yuzde: Math.round(oran * 100),
          mb: Math.round((oran * surum.size) / 1_000_000),
          toplam: Math.round(surum.size / 1_000_000),
          eta: eta ? ` · ${eta}` : "",
        })
      : "");

  return (
    <View style={styles.kutu}>
      <Info size={rs(16)} color={colors.primary} />
      <View style={styles.metin}>
        <Text style={styles.baslik}>
          {t("bant.surumFarki.baslik", { mevcut: uygulamaSurumu() || t("bant.surumFarki.buSurum"), yeni: surum.version })}
        </Text>
        <Text style={styles.aciklama}>
          {t("bant.surumFarki.aciklama")}
        </Text>
        {durum ? <Text style={[styles.durum, hata ? styles.durumHata : null]}>{durum}</Text> : null}
        {oran === null ? (
          <TouchableOpacity
            style={styles.dugme}
            onPress={guncelle}
            accessibilityRole="button"
            accessibilityLabel={t("guncelleme.indirKurEtiketi", { version: surum.version })}
          >
            {/* Kurulum bir kez açıldıysa ikinci dokunuş İNDİRMEZ (dosya diskte tam) — yükleyiciyi yeniden açar. */}
            <Text style={styles.dugmeYazi}>{kurulumAcildi ? t("guncelleme.kur") : t("guncelleme.guncelle")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {oran === null ? (
        <TouchableOpacity
          onPress={() => {
            setKapatilan(cift);
            AsyncStorage.setItem(ANAHTAR, cift).catch(() => {});
          }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel={t("bant.surumFarki.kapatEtiketi")}
        >
          <X size={rs(16)} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

// INC-C-13: ad `styles` KALIR — dokunma hedefi kapısı (frontend/ui/tests/test_dokunma_hedefi_kapisi.py) yalnız `styles.X` çözer; `s.dugme` iken
// "Güncelle"nin touch.min tabanı kapıya görünmüyordu (cırcır 115 ≠ 114).
const styles = StyleSheet.create({
  kutu: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.panelSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metin: { flex: 1 },
  baslik: { color: colors.text, fontSize: rf(13), fontWeight: "600" },
  aciklama: { color: colors.textMuted, fontSize: rf(11), marginTop: 2, lineHeight: rf(15) },
  durum: { color: colors.textMuted, fontSize: Math.max(12, rf(11)), marginTop: rs(4) },
  durumHata: { color: colors.warning },
  dugme: {
    alignSelf: "flex-start",
    marginTop: rs(6),
    backgroundColor: colors.cyan,
    borderRadius: radius.md,
    paddingVertical: rs(8),
    paddingHorizontal: spacing.md,
    minHeight: touch.min,
    justifyContent: "center",
  },
  dugmeYazi: { color: "#04121F", fontWeight: "800", fontSize: rf(12) },
});
