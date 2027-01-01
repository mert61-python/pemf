// Author: mertaygn, cglrgrkn
/**
 * ACİL DURDURMA MANDALI BANDI — D1.81 · sahip kararı Y4.
 * ======================================================
 * Y4: "E-stop MANDALLANIR; operatörün ayrı ve bilinçli 'sıfırla' eylemi olmadan hiçbir START kabul edilmez.
 * Sıfırlama kendi başına yeniden başlatmaz; sıfırlamadan sonra yeni bir START ayrıca gerekir."
 *
 * Backend mandalı her acil durdurmada kurar (düğme, ESP alarmı, STM reddi; STM kopması / watchdog'u bobin ÇALIŞIRKEN —
 * seans olsun olmasın, sahip kararı Y45; boştayken kurmaz). Mandal DİSKE yazılır ve yeniden başlatmada kurulu kalır
 * (Y46): bant o zaman "önceki oturumda ACİL DURDUR — sıfırlanmadı" der. Kuruluyken elle
 * başlatma, AI (Auto), AI Pro (`/frame` ve döngü), mobil ve legacy START'ları REDDEDİLİR (409). Operatör nedenini
 * görmeli ve mandalı kaldırabilmeli — oturum açılmamışken de (Karşılama/Giriş ekranları; 1-C oturum talimatı).
 * 1-C inceleme i3-F-3 KAPANDI (D1.87, 1-E): bu iki ekranda artık kayan ACİL DURDUR da var (A-58 Karşılama / Y23 Giriş) —
 * ekran mandalı kaldırabildiği her yerde durdurabilir de.
 *
 * Durum WS anlık görüntüsünden/`estop_mandali` iletisinden gelir (`snapshot.estopMandali`). Alan yoksa (eski
 * backend) bant YOK. "Sıfırla" onay ister (bilinçli eylem) ve yalnız mandalı kaldırır — bobin BAŞLATMAZ.
 * Bant hiçbir şeyi KAPILAMAZ: ACİL DURDUR her koşulda erişilebilir kalır (Ö.4-Y8).
 */
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { Lock } from "lucide-react-native";

import { ExpandableText } from "@/components/ui/ExpandableText";
import { useLiveData } from "@/context/LiveDataContext";
import { apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { activeProfile } from "@/services/activeProfile";
import { lastEmergencyStopAt } from "@/services/emergencyStopCount";
import { emitToast } from "@/services/toastBridge";
import type { EstopMandali } from "@/types/domain";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import i18n from "i18next";
import { useTranslation } from "react-i18next";

/** Backend ucu (apiClient tabanı `/api`). */
export const SIFIRLA_YOLU = "/hardware/estop_mandali/sifirla";

/** Acil durdurmanın kaynağı → operatörün anlayacağı metin. Bilinmeyen kaynak olduğu gibi gösterilmez (iç ad). */
export function mandalNedeni(neden?: string): string {
  const n = String(neden || "");
  // Y46: mandal önceki süreçten (diskten) geldi — `onceki_oturum:<asıl neden>`; dosya okunamadıysa güvenli tarafta kurulu.
  if (n.startsWith("onceki_oturum:")) {
    const ic = n.slice("onceki_oturum:".length);
    const asil = ic === "dosya_okunamadi" ? i18n.t("guvenlik.mandal.dosyaOkunamadi") : mandalNedeni(ic);
    return i18n.t("guvenlik.mandal.oncekiOturum", { asil });
  }
  if (n === "manual") return i18n.t("guvenlik.mandal.neden.manual");
  // 2026-10-18: launcher kapanışı (`/api/hardware/kapanis_durdur`) — diske YALNIZ bobin çalışırken / seans sürerken yazılır.
  if (n === "uygulama_kapanisi") return i18n.t("guvenlik.mandal.neden.uygulamaKapanisi");
  if (n === "cikista_durdurma") return i18n.t("guvenlik.mandal.neden.cikista"); // BG91: çıkarken / profil değiştirirken
  if (n === "stm_disconnected") return i18n.t("guvenlik.mandal.neden.stmKopusu");
  if (n === "stm_komut_reddi") return i18n.t("guvenlik.mandal.neden.komutReddi");
  if (n === "stm_watchdog_timeout") return i18n.t("guvenlik.mandal.neden.watchdog");
  if (n.startsWith("esp_alarm")) return i18n.t("guvenlik.mandal.neden.espAlarm");
  return i18n.t("guvenlik.mandal.neden.genel");
}

/**
 * TD6 · K12 (tezgâh Oturum 13): nedene göre NE YAPILACAĞI — eskiden her neden aynı cümleyi alıyordu. Backend `eylem` verdiyse
 * (kart reddi: duty metni ya da kart uyumsuzluğu) o; bağlantı kopması / watchdog → kablo; boş → yalnız genel cümle.
 */
export function mandalEylemi(neden?: string, eylem?: string, eylemler?: Partial<Record<string, string>>): string {
  // I18NI-A1.1: sunucu dil karşılığı verdiyse etkin dildeki (EN bant Türkçe cümle basmasın); yoksa (eski sunucu) `eylem` aynen.
  const yerel = eylemler ? String(eylemler[i18n.language] ?? "").trim() : "";
  if (yerel) return yerel;
  const e = String(eylem || "").trim();
  if (e) return e;
  const n = String(neden || "");
  const ic = n.startsWith("onceki_oturum:") ? n.slice("onceki_oturum:".length) : n;
  if (ic === "stm_disconnected") return i18n.t("guvenlik.mandal.eylem.kablo");
  // INC-D-30: kartın watchdog'u = bilgisayardan sinyal gelmedi (uyku / donma / kablo) — yalnız "kabloyu kontrol edin" yanlış eylemdi.
  if (ic === "stm_watchdog_timeout") return i18n.t("guvenlik.mandal.eylem.zamanAsimi");
  if (ic === "stm_komut_reddi") {
    return i18n.t("guvenlik.mandal.eylem.komutReddi");
  }
  return "";
}

/** Bandın metni (neden · ne yapılacağı · kilidi aç). BG67: başlatma penceresi de AYNI metni gösterir (`services/latchNotice`). */
export function mandalGovdesi(mandal: EstopMandali): string {
  const eylem = mandalEylemi(mandal.neden, mandal.eylem, mandal.eylemler);
  // Eylem metni "Sıfırla" adımını ZATEN söylüyorsa (duty reddi, Y74) bant onu ikinci kez yazmaz.
  // 13 §2-d: sunucu METNİNE göre dallanma YOK — makine-okur alan (`eylemSifirlaSoyler`) önce; alan yoksa (eski sunucu) eski metin eşleşmesi.
  const sifirlaSoylendi = typeof mandal.eylemSifirlaSoyler === "boolean" ? mandal.eylemSifirlaSoyler : /Sıfırla/.test(eylem);
  return i18n.t("guvenlik.mandal.altMetin", {
    neden: mandalNedeni(mandal.neden),
    eylem: eylem ? eylem + " " : "",
    sonuc: sifirlaSoylendi ? i18n.t("guvenlik.mandal.sifirlamaBaslatmaz") : i18n.t("guvenlik.mandal.onceSifirla"),
  });
}

/**
 * Panikle art arda basan parmak: ACİL DURDUR'a basılınca bu kutu açılır, sayfa aşağı kayar ve «Kilidi aç» ACİL DURDUR'un eski yerine gelir.
 * Son basıştan bu kadar süre geçene dek düğme basış almaz; bu sırada ona basılması süreyi uzatır.
 */
export const PANIC_MS = 2000;

function useUnlockWait(): { waiting: boolean; accepts: () => boolean } {
  const [ignoredAt, setIgnoredAt] = useState(-Infinity);
  const [, redraw] = useState(0);
  /** Kalan süre (ms). Son gönderim her seferinde okunur: kutu açıkken yeniden ACİL DURDUR'a basılmış olabilir. Saat geri alındıysa beklenmez. */
  const left = () => {
    const since = Date.now() - Math.max(lastEmergencyStopAt(), ignoredAt);
    return since >= 0 && since < PANIC_MS ? PANIC_MS - since : 0;
  };
  const wait = left();
  useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => redraw((n) => n + 1), wait);
    return () => clearTimeout(timer);
  });
  const accepts = () => {
    if (!left()) return true;
    setIgnoredAt(Date.now());
    return false;
  };
  return { waiting: wait > 0, accepts };
}

/** Kutu kaydırılan alanın dışındadır: sağında sayfanın kaydırma çubuğu kadar yer bırakılmazsa ACİL DURDUR'dan 15 px geniş durur. */
const SCROLLBAR_ROOM = { overflow: "hidden", scrollbarGutter: "stable" } as unknown as ViewStyle;

export function EstopLatchBand() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { snapshot, connectionQuality } = useLiveData();
  const [mesgul, setMesgul] = useState(false);
  const d = useDesign();
  const { waiting, accepts } = useUnlockWait();
  const button = useRef<View>(null);
  // react-native-web'in `Pressable`'ı `aria-disabled`ı kendi `disabled` değeriyle ezer; düğme ise beklerken basış almayı sürdürür (süreyi uzatır).
  useEffect(() => {
    if (Platform.OS !== "web" || mesgul) return;
    const el = button.current as unknown as HTMLElement | null;
    if (waiting) el?.setAttribute("aria-disabled", "true");
    else el?.removeAttribute("aria-disabled");
  });
  const mandal = snapshot?.estopMandali;
  // Y228 (BE 2c · sahip): cihaza bağlı DEĞİLKEN bant gizli — son bilinen mandal ve çalışamayan "Sıfırla" gösterilmez; bağlanınca gerçek
  // durum gelir (Karşılama / Giriş dahil: aynı bileşen). ACİL DURDUR bu kuralın DIŞINDA (kayan düğme bağlantıdan bağımsız kalır).
  if (connectionQuality === "offline") return null;
  if (!mandal?.aktif) return null;
  // Y226 (BE 2a · sahip): PC'deki uygulama BOŞTAYKEN kapatıldı — mandal ve STOP'lar aynen, ama alarm yerine tek NÖTR satır (bağlantı birazdan
  // kopar; kopunca aynı satırı kabuk söyler).
  if (mandal.bostaKapanis === true) {
    return (
      <View style={s.neutral} testID="pc-kapandi-satiri">
        <Text style={s.neutralText}>{t("guvenlik.mandal.pcKapandi")}</Text>
      </View>
    );
  }

  const sifirla = async () => {
    const profil = activeProfile();
    const onay = await platformConfirm(
      t("guvenlik.mandal.sifirlaBaslik"),
      // Y853: profilin sözcüğüyle; ev sahibinde Başlat düğmesi yok
      profil === "pet_owner" ? t("guvenlik.mandal.sifirlaGovdeSahip")
        : profil === "researcher" ? t("guvenlik.mandal.sifirlaGovdeArastirma") : t("guvenlik.mandal.sifirlaGovde"),
      t("guvenlik.mandal.sifirla")
    );
    if (!onay) return;
    setMesgul(true);
    const r = await apiPost<{ status?: string } | null>(SIFIRLA_YOLU, { onay: true }, null);
    setMesgul(false);
    if (r?.status === "success") {
      emitToast(t("guvenlik.mandal.sifirlandi"), "success");
    } else {
      platformAlert(t("guvenlik.mandal.sifirlanamadi"), t("guvenlik.mandal.sifirlanamadiGovde"));
    }
  };

  // UX-106: kutu DİKEY — üstte kilit + başlık + neden / eylem, altta TAM GENİŞLİK [Kilidi aç] (tek elle; eskiden sağ üstte küçük düğme).
  // Onay penceresi KALIR (Y4). Kutunun ekrandaki yeri (Kontrol'de seans kartının yerinde) A:G5b-2'nin.
  // Bilgisayarda düğme yazının sağındadır: kutu alçalır, düğme sayfanın ortasındaki ACİL DURDUR'un eski yerine düşmez.
  return (
    <View style={Platform.OS === "web" && SCROLLBAR_ROOM}>
      <View style={[s.band, !d.phone && s.bandWide]} accessibilityRole="alert" testID="estop-mandal-kutusu">
        <View style={[s.row, !d.phone && s.rowWide]} testID="estop-mandal-metin-satiri">
          <Lock color={colors.dangerText} size={s.icon.width} />
          <View style={s.body}>
            <Text style={s.title}>{t("guvenlik.mandal.baslik")}</Text>
            {/* 1-C inceleme i3-F-2: "Bobinler durduruldu" GÜVENCESİ yazılmaz — mandal iletisi teyit taşımaz, E-stop teyitsiz
                bitebilir (kablo çıkık / ölü gönderici). Bant EYLEM söyler. */}
            {d.phone ? <ExpandableText satir={2} style={s.text} testID="estop-mandal-govde">{mandalGovdesi(mandal)}</ExpandableText> : <Text style={s.text}>{mandalGovdesi(mandal)}</Text>}
          </View>
        </View>
        <Pressable
          ref={button}
          testID="estop-mandal-kilidi-ac"
          onPress={() => { if (accepts()) void sifirla(); }}
          disabled={mesgul || undefined}
          style={[s.button, !d.phone && s.buttonWide, waiting && s.buttonWaiting]}
          accessibilityRole="button"
          aria-disabled={mesgul || waiting}
          accessibilityLabel={t("guvenlik.mandal.sifirlaEtiketi")}
          accessibilityHint={t("guvenlik.mandal.sifirlaIpucu")}
        >
          <Text style={s.buttonText}>{mesgul ? t("guvenlik.mandal.sifirlaniyor") : t("guvenlik.mandal.sifirla")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    band: { flexDirection: "column", gap: d.space.md, marginTop: d.space.md, marginHorizontal: d.layout.edge, padding: d.space.lg, borderWidth: 1, borderColor: colors.dangerLine, borderRadius: radius.panel, backgroundColor: colors.dangerSoft },
    row: { flexDirection: "row", alignItems: "flex-start", gap: d.space.md },
    bandWide: { flexDirection: "row", alignItems: "center" },
    rowWide: { flex: 1 },
    icon: { width: d.control.icon + 3 },
    body: { flex: 1, gap: d.space.xs },
    title: { color: colors.dangerText, fontSize: d.type.body + 1, fontWeight: "700" },
    text: { color: colors.text, fontSize: d.type.body },
    button: { alignSelf: "stretch", alignItems: "center", justifyContent: "center", minHeight: d.control.main, paddingHorizontal: d.space.lg, borderRadius: radius.control, borderWidth: 1, borderColor: colors.dangerLine },
    buttonWide: { alignSelf: "center" },
    buttonWaiting: { opacity: 0.45 },
    buttonText: { color: colors.text, fontSize: d.type.body + 1, fontWeight: "700" },
    neutral: { marginTop: d.space.md, marginHorizontal: d.layout.edge, padding: d.space.md, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    neutralText: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
  });
