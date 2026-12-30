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
 * `useHardwareRunning` — seans kaydı açık olmasa da çalışan bobin susturur.
 * ⚠️ FAIL-QUIET: ağ/manifest yoksa bant YOK — internetsiz klinikte sahte uyarı üretilmez.
 *
 * SHP-2 (sahip 21-12, telefon ekranı): bant yalnız bilgi veriyordu, güncellemek için uygulamayı kapatıp açmak gerekiyordu.
 * Artık bandın altında "Güncelle" — indirme / kurulum MobileUpdateBanner ile AYNI akış (ortak kanca `useApkUpdate`: ilerleme,
 * hata, seans sürerken kurulum AÇILMAZ). Güncelleme ZORUNLU DEĞİL (kapat düğmesi kalır; yalnız indirme sürerken gizli). Kapı
 * ertelemesi (`atlandiMi`) sürer → indirme boyunca MobileUpdateBanner susar, ilerlemeyi bu bant gösterir (çift bant yok).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { Info } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useApkUpdate } from "@/hooks/useApkUpdate";
import { useHeldSpace } from "@/hooks/useHeldSpace";
import { useHardwareRunning } from "@/hooks/useHardwareRunning";
import { atlandiMi, guncellemeVarMi, mevcutVersionCode, type MobilSurum } from "@/services/mobileUpdate";
import { ShellBand } from "@/components/ui/ShellBand";
import { UpdateBandActions } from "@/components/domain/UpdateBandActions";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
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

export function VersionGapBanner({ page }: { /** Açık sayfa: değişince ✕'in bıraktığı boş yer kalkar. */ page?: string }) {
  const { t } = useTranslation();
  const donanimCalisiyor = useHardwareRunning();
  const s = useDesignStyles(createStyles);
  const [surum, setSurum] = useState<MobilSurum | null>(null);
  const [kapatilan, setKapatilan] = useState<string | null>(null);
  const [yuklendi, setYuklendi] = useState(false);
  const { measure, hold, space } = useHeldSpace(false, page); // ✕'ten sonra altındaki Başlat / ACİL DURDUR parmağın altına kaymaz
  // SHP-2: indirme / kurulum MobileUpdateBanner ile ORTAK kanca (kancalar erken `return`lerden ÖNCE çağrılır).
  const { oran, eta, hata, bilgi, kurulumAcildi, guncelle } = useApkUpdate(surum);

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

  const cift = `${mevcutVersionCode()}|${surum.versionCode}`;
  if (kapatilan === cift) return space;
  if (donanimCalisiyor) return null;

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
    <ShellBand
      icon={<Info />}
      title={t("bant.surumFarki.baslik", { mevcut: uygulamaSurumu() || t("bant.surumFarki.buSurum"), yeni: surum.version })}
      text={t("bant.surumFarki.aciklama")}
      onLayout={measure}
      action={oran === null ? (
        <UpdateBandActions
          version={surum.version}
          installOpened={kurulumAcildi}
          onUpdate={guncelle}
          closeLabel={t("bant.surumFarki.kapatEtiketi")}
          onClose={() => {
            hold();
            setKapatilan(cift);
            AsyncStorage.setItem(ANAHTAR, cift).catch(() => {});
          }}
        />
      ) : undefined}
    >
      {durum ? <Text style={[s.status, hata ? s.statusError : null]}>{durum}</Text> : null}
    </ShellBand>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    status: { color: colors.textSecondary, fontSize: d.type.small },
    statusError: { color: colors.warn },
  });
