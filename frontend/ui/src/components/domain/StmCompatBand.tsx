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
 * Metin backend'den gelir (tek kaynak `device/stm32_id.OPERATOR_METNI`); gelmezse aynı metin yedekte. Kapatma düğmesi YOK — durum
 * düzelince kalkar. "Teknik ayrıntı" bilinen kodda katalogdandır (ne oluyor, ne yapılacak); çekirdeğin gerekçesi geliştirici metnidir
 * (Türkçe harfsiz, betik adı), ekrana gelmez, günlükte ve `/api/health`'te durur (GK6 YENİ-C7).
 * NE OLACAK (2.4.5, Y809): sunucu `kartGuncelleme.durum / eylem` ile kartın yazılımının güncelleneceğini, interneti beklediğini ya da
 * güncellendiğini bildirir. Kart uyumluysa tek başına banttır (bilgi / sarı); uyumsuzsa kırmızı bandın altına yazar ve "destek arayın" kalkar.
 * Karta yazacak araç ya da ST-Link yoksa güncelleme OLMAZ: iki durumda da eksik araç ve yapılacak iş yazar (sunucu `durum`u yine «güncellenecek» der).
 * Y843: önerilen kart yazılımı yüklenemezse kart öncekiyle çalışır → bant değil, küçük bir satır (`tur: "satir"`); yazma yarıda kesildiyse bobinler
 * kapalıdır → sarı bant nedenini ve kabloyu takmayı söyler («SİYAH düğmeye basın» onu onarmaz).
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
const ayrintiPaket = (): string => i18n.t("guvenlik.stmUyum.ayrintiPaket");
const ayrintiKimlik = (): string => i18n.t("guvenlik.stmUyum.ayrintiKimlik");
const yakiciYok = (): string => i18n.t("guvenlik.stmUyum.yakiciYok");
const stlinkYok = (): string => i18n.t("guvenlik.stmUyum.stlinkYok");

export interface StmUyumBandiMetni {
  tur: "kirmizi" | "sari" | "bilgi" | "satir";
  mesaj: string;
  ayrinti: string;
  /** Uyumsuz kartın yazılımına ne olacağı, bandın altında ayrı satır. */
  plan?: string;
  /** Ayrıntı seçili dilde; yoksa sunucunun Türkçe metnidir ve düğme bunu söyler. */
  ayrintiSeciliDilde?: true;
}

/** Kullanıcının yapacağı; tanınmayan eylemde "". */
function actionText(eylem: KartGuncelleme["eylem"]): string {
  switch (eylem) {
    case "internet": return i18n.t("guvenlik.stmUyum.eylem.internet");
    case "seansi_bitir": return i18n.t("guvenlik.stmUyum.eylem.seansiBitir");
    case "kilidi_ac": return i18n.t("guvenlik.stmUyum.eylem.kilidiAc");
    case "yeniden_baslat": return i18n.t("guvenlik.stmUyum.eylem.yenidenBaslat");
    case "destek": return i18n.t("guvenlik.stmUyum.eylem.destek");
    case "kabloyu_tak": return i18n.t("guvenlik.stmUyum.eylem.kabloyuTak");
    default: return "";
  }
}

/** Kart yazılımına ne olacağı + kullanıcının yapacağı; söylenecek bir şey yoksa null. */
function updatePlan(kg: KartGuncelleme): Pick<StmUyumBandiMetni, "tur" | "mesaj"> | null {
  const surum = kg.kartSurum && kg.hedefSurum ? ` (${kg.kartSurum} → ${kg.hedefSurum})` : "";
  const withAction = (text: string) => `${text} ${actionText(kg.eylem)}`.trimEnd();
  switch (kg.durum) {
    case "guncellenecek": {
      const text = i18n.t("guvenlik.stmUyum.durum.guncellenecek", { surum });
      return { tur: "bilgi", mesaj: kg.eylem === "yok" ? `${text} ${i18n.t("guvenlik.stmUyum.eylem.yok")}` : withAction(text) };
    }
    case "internet_bekleniyor": return { tur: "sari", mesaj: withAction(i18n.t("guvenlik.stmUyum.durum.internetBekleniyor")) };
    case "guncelleniyor": return { tur: "bilgi", mesaj: i18n.t("guvenlik.stmUyum.durum.guncelleniyor") };
    case "basarisiz": return { tur: "sari", mesaj: withAction(i18n.t("guvenlik.stmUyum.durum.basarisiz")) };
    case "yarim_kaldi": return { tur: "sari", mesaj: withAction(i18n.t("guvenlik.stmUyum.durum.yarimKaldi")) };
    case "eski_surumle": {
      const next = kg.eylem === "yok" ? i18n.t("guvenlik.stmUyum.eylem.yenidenDenenir") : i18n.t("guvenlik.stmUyum.eylem.gerekmez");
      return { tur: "satir", mesaj: `${i18n.t("guvenlik.stmUyum.durum.eskiSurumle")} ${next}` };
    }
    default: return null;
  }
}

/** Karta yazılamıyor: eksik araç, yapılacak iş, destek kodu; araç yerindeyse "". */
function missingTool(kg: KartGuncelleme | null | undefined): string {
  if (kg?.kod === "FW-YAKICI" || kg?.eylem === "yakici") return yakiciYok();
  return kg?.kod === "FW-STLINK" || kg?.eylem === "stlink" ? stlinkYok() : "";
}

/** Gösterilecek bant; gerekmiyorsa null. Uyumsuz → kırmızı; doğrulanamadı (null + kod) → sarı; aksi (uyumlu / bilinmiyor) yok.
 * OF1 e(i): paket bandı yoksa otomatik kart güncellemesi yapılamıyor bandı (sarı — yakıcı `FW-YAKICI` / ST-Link `FW-STLINK`): kod
 * makine-okur, metin arayüz kataloğunda (sunucu metnine göre dallanılmaz); bilinmeyen kod bant çizmez. */
export function stmUyumBandiMetni(
  u: StmUyum | null | undefined,
  kg?: KartGuncelleme | null,
): StmUyumBandiMetni | null {
  // Uyumsuz kartta «seans başlatabilirsiniz» yazılmaz.
  const plan = kg && !(kg.durum === "eski_surumle" && u?.uyumlu === false) ? updatePlan(kg) : null;
  const kgAyrinti = typeof kg?.ayrinti === "string" ? kg.ayrinti.trim() : "";
  const missing = missingTool(kg);
  // Yazma asılı kaldı: kilidi yalnız yeniden başlatma açar; kart düğmesi ya da "destek" bunu söylemez.
  if (plan && kg?.eylem === "yeniden_baslat") return { ...plan, ayrinti: kgAyrinti };
  if (u) {
    const mesaj = typeof u.mesaj === "string" ? u.mesaj.trim() : "";
    const ayrinti = typeof u.ayrinti === "string" ? u.ayrinti.trim() : "";
    // I18N-P1: bilinen kod → arayüzün KENDİ kataloğundaki metin (seçili dil; sunucu metni Türkçe VERİ olarak gelir, metne göre
    // dallanılmaz); bilinmeyen kod / eski sunucu → sunucu `mesaj`ı, o da yoksa yedek. Türkçe metin sunucununkiyle BAYT BAYT aynı (TD1).
    if (u.uyumlu === false) {
      // Güncelleme yoldaysa destek aratılmaz, uygulama yeniden açtırılmaz: ne olacağı (yazma aracı eksikse o ve yapılacak iş) altında yazar.
      if (plan && kg?.durum !== "basarisiz") {
        return { tur: "kirmizi", mesaj: i18n.t("guvenlik.stmUyum.uyumsuz"), ayrinti: missing && kgAyrinti, plan: missing || plan.mesaj };
      }
      return u.kod === "FW-PAKET" || !mesaj
        ? { tur: "kirmizi", mesaj: k1Yedek(), ayrinti: ayrintiPaket(), ayrintiSeciliDilde: true }
        : { tur: "kirmizi", mesaj, ayrinti };
    }
    // Kart yazılırken kimliği okunamaz; "SİYAH düğmeye basın" o anda yazmayı keser, yarım yazılmış kartı da onarmaz.
    if (u.uyumlu === null && u.kod && kg?.durum !== "guncelleniyor" && kg?.durum !== "yarim_kaldi") {
      return u.kod === "FW-KIMLIK" || !mesaj
        ? { tur: "sari", mesaj: k2Yedek(), ayrinti: ayrintiKimlik(), ayrintiSeciliDilde: true }
        : { tur: "sari", mesaj, ayrinti };
    }
  }
  if (missing) return { tur: "sari", mesaj: missing, ayrinti: kgAyrinti };
  return plan && { ...plan, ayrinti: kgAyrinti };
}

/** Ana Ekran "Donanım" rozeti: bağlıyken kart uyumsuzsa YEŞİL OLMAZ (kırmızı ton), doğrulanamadıysa sarı. */
export function donanimRozetDurumu(s: Pick<DashboardSnapshot, "stm" | "stmUyum">): ConnectionState {
  if (s.stm === "online" && s.stmUyum?.uyumlu === false) return "error";
  if (s.stm === "online" && s.stmUyum?.uyumlu === null && s.stmUyum?.kod) return "warning";
  return s.stm;
}

/** Destek kodu (FW-…) satır sonunda bölünmez. */
const keepCode = (text: string): string => text.replace("FW-", "FW\u2011");

const TONES = { kirmizi: "danger", sari: "warn", bilgi: "info" } as const;

export function StmCompatBand() {
  const { t } = useTranslation();
  const { snapshot } = useLiveData();
  const s = useDesignStyles(createStyles);
  const [ayrintiAcik, setAyrintiAcik] = useState(false);
  const bant = stmUyumBandiMetni(snapshot.stmUyum, snapshot.kartGuncelleme);
  if (!bant) return null;
  if (bant.tur === "satir") return <Text style={s.line} testID="stm-uyum-satiri">{bant.mesaj}</Text>;
  const own = bant.ayrintiSeciliDilde;
  const label = ayrintiAcik ? t("guvenlik.stmUyum.ayrintiGizle") : own ? t("guvenlik.stmUyum.destekAyrintisi") : t("guvenlik.stmUyum.ayrintiGoster");
  const spoken = own ? t("guvenlik.stmUyum.destekAyrintisiEtiketi") : t("guvenlik.stmUyum.ayrintiGosterEtiketi");
  return (
    <ShellBand
      tone={TONES[bant.tur]}
      icon={<Cpu />}
      text={keepCode(bant.mesaj)}
      action={bant.ayrinti ? (
        <Button variant="secondary" size="sm" label={label} expanded={ayrintiAcik} onPress={() => setAyrintiAcik((a) => !a)}
          accessibilityLabel={ayrintiAcik ? label : spoken} />
      ) : undefined}
      testID="stm-uyum-bandi"
    >
      {bant.plan ? <Text style={s.plan} testID="stm-uyum-plan">{keepCode(bant.plan)}</Text> : null}
      {ayrintiAcik && bant.ayrinti ? <Text style={s.detail} selectable>{bant.ayrinti}</Text> : null}
    </ShellBand>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    plan: { color: colors.text, fontSize: d.type.body },
    detail: { color: colors.textSecondary, fontSize: d.type.small },
    line: { color: colors.textSecondary, fontSize: d.type.small, marginTop: d.space.md, marginHorizontal: d.layout.edge },
  });
