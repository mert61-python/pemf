// Author: mertaygn, cglrgrkn
/**
 * CİHAZ KARTI UYUM BANDI — TD1 (tezgâh Oturum 13, 2026-10-14; kullanıcı geri bildirimi K1 / K2).
 *
 * ÖLÇÜLDÜ: kartın yazılımı uygulamayla uyumsuzken (120 baytlık saha imajı ↔ 121 baytlık paket) Ana Ekran "Donanım" YEŞİL,
 * STM32 "Bağlı ✅" görünüyordu; neden yalnız seans başlatınca 409'da ve geliştirici diliyle ("CubeIDE … Açılış satırı '7-ch'
 * demeli" — uyumsuz kart da 7-ch der) çıkıyordu. Backend `hardware.stm.uyumsuz` olayının arayüzde abonesi yoktu.
 * Artık backend kararı (`stmUyum`, WS `stm_uyum`) her ekranda kalıcı bant olarak görünür:
 *   * uyumsuz (`uyumlu: false`) → KIRMIZI: "Cihaz kartının yazılımı bu uygulama sürümüyle uyumsuz — bobinler çalışmaz.
 *     Teknik desteği arayın (kod: FW-PAKET)."
 *   * doğrulanamadı (`uyumlu: null` + kod) → SARI: "Cihaz kartı doğrulanamadı. Kartın üzerindeki SİYAH sıfırlama düğmesine
 *     bir kez basın (mavi değil)."
 * Metin backend'den gelir (tek kaynak `device/stm32_kimlik.OPERATOR_METNI`); gelmezse aynı metin yedekte. Teknik ayrıntı
 * (destek / servis: python / yakma talimatı) yalnız "Teknik ayrıntı" açılınca. Kapatma düğmesi YOK — durum düzelince kalkar.
 * ⚠️ "Bağlı" ile "uyumlu" AYRI (hafıza "Bağlantı 2-durum"): bağlantı göstergesine üçüncü durum EKLENMEZ.
 * ⚠️ Bant hiçbir şeyi KAPILAMAZ (Ö.4-Y8: ACİL DURDUR her koşulda erişilebilir).
 */
import { useState } from "react";
import { StyleSheet, Text } from "react-native";
import { Cpu } from "lucide-react-native";

import { useLiveData } from "@/context/LiveDataContext";
import { Button } from "@/components/ui/Button";
import { ShellBand } from "@/components/ui/ShellBand";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import type { ConnectionState, DashboardSnapshot, KartGuncelleme, StmUyum } from "@/types/domain";
import { useTranslation } from "react-i18next";
import i18n from "i18next";

const k1Yedek = (): string => i18n.t("guvenlik.stmUyum.k1Yedek");
const k2Yedek = (): string => i18n.t("guvenlik.stmUyum.k2Yedek");
const yakiciYok = (): string => i18n.t("guvenlik.stmUyum.yakiciYok");
const stlinkYok = (): string => i18n.t("guvenlik.stmUyum.stlinkYok");

export interface StmUyumBandiMetni {
  tur: "kirmizi" | "sari";
  mesaj: string;
  ayrinti: string;
}

/** Gösterilecek bant; gerekmiyorsa null. Uyumsuz → kırmızı; doğrulanamadı (null + kod) → sarı; aksi (uyumlu / bilinmiyor) yok.
 * OF1 e(i): paket bandı yoksa otomatik kart güncellemesi yapılamıyor bandı (sarı — yakıcı `FW-YAKICI` / ST-Link `FW-STLINK`): kod
 * makine-okur, metin arayüz kataloğunda (sunucu metnine göre dallanılmaz); bilinmeyen kod bant çizmez. */
export function stmUyumBandiMetni(
  u: StmUyum | null | undefined,
  kg?: KartGuncelleme | null,
): StmUyumBandiMetni | null {
  if (u) {
    const mesaj = typeof u.mesaj === "string" ? u.mesaj.trim() : "";
    const ayrinti = typeof u.ayrinti === "string" ? u.ayrinti.trim() : "";
    // I18N-P1: bilinen kod → arayüzün KENDİ kataloğundaki metin (seçili dil; sunucu metni Türkçe VERİ olarak gelir, metne göre
    // dallanılmaz); bilinmeyen kod / eski sunucu → sunucu `mesaj`ı, o da yoksa yedek. Türkçe metin sunucununkiyle BAYT BAYT aynı (TD1).
    if (u.uyumlu === false) return { tur: "kirmizi", mesaj: u.kod === "FW-PAKET" || !mesaj ? k1Yedek() : mesaj, ayrinti };
    if (u.uyumlu === null && u.kod) return { tur: "sari", mesaj: u.kod === "FW-KIMLIK" || !mesaj ? k2Yedek() : mesaj, ayrinti };
  }
  const kgAyrinti = typeof kg?.ayrinti === "string" ? kg.ayrinti.trim() : "";
  if (kg?.kod === "FW-YAKICI") return { tur: "sari", mesaj: yakiciYok(), ayrinti: kgAyrinti };
  if (kg?.kod === "FW-STLINK") return { tur: "sari", mesaj: stlinkYok(), ayrinti: kgAyrinti };
  return null;
}

/** Ana Ekran "Donanım" rozeti: bağlıyken kart uyumsuzsa YEŞİL OLMAZ (kırmızı ton), doğrulanamadıysa sarı. */
export function donanimRozetDurumu(s: Pick<DashboardSnapshot, "stm" | "stmUyum">): ConnectionState {
  if (s.stm === "online" && s.stmUyum?.uyumlu === false) return "error";
  if (s.stm === "online" && s.stmUyum?.uyumlu === null && s.stmUyum?.kod) return "warning";
  return s.stm;
}

export function StmCompatBand() {
  const { t } = useTranslation();
  const { snapshot } = useLiveData();
  const s = useDesignStyles(createStyles);
  const [ayrintiAcik, setAyrintiAcik] = useState(false);
  const bant = stmUyumBandiMetni(snapshot.stmUyum, snapshot.kartGuncelleme);
  if (!bant) return null;
  const label = ayrintiAcik ? t("guvenlik.stmUyum.ayrintiGizle") : t("guvenlik.stmUyum.ayrintiGoster");
  return (
    <ShellBand
      tone={bant.tur === "kirmizi" ? "danger" : "warn"}
      icon={<Cpu />}
      text={bant.mesaj}
      action={bant.ayrinti ? (
        <Button variant="secondary" size="sm" label={label} expanded={ayrintiAcik} onPress={() => setAyrintiAcik((a) => !a)}
          accessibilityLabel={ayrintiAcik ? label : t("guvenlik.stmUyum.ayrintiGosterEtiketi")} />
      ) : undefined}
      testID="stm-uyum-bandi"
    >
      {ayrintiAcik && bant.ayrinti ? <Text style={s.detail} selectable>{bant.ayrinti}</Text> : null}
    </ShellBand>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({ detail: { color: colors.textSecondary, fontSize: d.type.small } });
