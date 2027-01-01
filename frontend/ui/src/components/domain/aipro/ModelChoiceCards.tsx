/**
 * ADIM 1 — HEDEF MODELİ SEÇİMİ (araştırma AI Pro).
 *
 * Sahip isteği: araştırma modunda AI Pro kedi yerine iki modelle çalışır. Kart, seçimden ÖNCE üç
 * soruyu yanıtlar: bu model NE yapar, bu cihazda KURULU mu, şu an DOZ verebilir mi.
 *
 * `compact`: seçilen model tek düğmeye iner (geniş ekranda ayar panelinin başında; hazırlıkta her ekranda). Kilitliyken basınca nedeni söyler,
 * değilken kartları yeniden açar.
 *
 * ⚠️ Kartlar yetki vermez: seçim yalnız isteklerin `model` alanını belirler. Doz onayı ve sürüş
 * backend'de mühürle kapılıdır (bkz. ai/ai_pro_target.py).
 *
 * Y422 · Y805: fantom ve petri sürüşü üründe AÇIK → rozet ve not yok. Cihaz petriyi bilerek kapattıysa (`PEMF_PETRI_AIPRO_SURUS=0`,
 * `arastirmaAiProAcik: false`) kart PASİF DEĞİL, "yalnız görüntüleme" olarak işaretlenir: önizleme çalışır, sürüşü backend 409 ile
 * reddeder ve kart bunu peşinen söyler. Fantom alanını göndermeyen eski backend'de fantom genel bayrağa düşer.
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronDown, CircleCheck, Lock } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/Badge";
import { type HedefModeli, modelProfili } from "@/components/domain/aiProProfiles";
import { useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Modelin kurulum durumu — `GET /api/ai/hazirlik` envanterinden türetilir. */
export type KurulumDurumu = "hazir" | "eksik" | "bilinmiyor";

export function ModelChoiceCards({
  modeller,
  secili,
  onSec,
  kilitli = false,
  kilitNedeni = "",
  kurulum = {},
  locks,
  arastirmaAcik = null,
  fantomAcik = null,
  compact = false,
  onExpand,
}: {
  modeller: HedefModeli[];
  secili: HedefModeli | "";
  onSec: (m: HedefModeli) => void;
  /** Seans/hazırlık sürerken model değiştirilemez. */
  kilitli?: boolean;
  kilitNedeni?: string;
  /** null = envanter henüz okunmadı (BG73). */
  kurulum?: Partial<Record<HedefModeli, KurulumDurumu>> | null;
  /** Bu hesapta kapalı hedefler: gri + kilit, basınca seçilmez, nedeni söylenir. */
  locks?: Partial<Record<HedefModeli, LockedItem | null>>;
  /** `arastirmaAiProAcik`: null = bilinmiyor (eski sunucu / durum okunamadı). */
  arastirmaAcik?: boolean | null;
  /** `arastirmaAiProFantomAcik` (FK1b · Y422: yeni backend hep true): null = bilinmiyor (eski sunucu) → `arastirmaAcik`. */
  fantomAcik?: boolean | null;
  /** Yalnız seçili model, tek düğme olarak. */
  compact?: boolean;
  onExpand?: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  // Modelin SÜRÜŞ durumu — fantom backend'in bildirdiğine, öteki araştırma modelleri (petri) genel bayrağa bağlı.
  const surusAcik = (m: HedefModeli): boolean | null => (m === "fantom" && fantomAcik !== null ? fantomAcik : arastirmaAcik);
  const fantomKapali = modeller.includes("fantom") && surusAcik("fantom") === false;
  /** UX-092 (istem 136B G5b-3a): "Seans/hazırlık sürerken model değiştirilemez — önce durdurun." hazırlık boyunca SÜREKLİ görünüyordu →
   *  yalnız kilitli karta dokununca. Kilitliyken `onSec` ASLA çağrılmaz (ekran yanlış modeli göstermesin); kilit kalkınca neden gizlenir. */
  const [nedenGorunur, setNedenGorunur] = useState(false);
  useEffect(() => { if (!kilitli) setNedenGorunur(false); }, [kilitli]);
  const reason = kilitli && kilitNedeni && nedenGorunur ? <Text style={s.reason} testID="aipro-model-kilit-nedeni">{kilitNedeni}</Text> : null;

  const closedNote = <Text style={s.note}>{fantomKapali ? t("ai.pro.model.dozOnaylanamaz") : t("ai.pro.model.petriDozOnaylanamaz")}</Text>;

  if (compact) {
    if (!secili) return null;
    const { baslik, aciklama, icon: Icon } = modelProfili(secili);
    return (
      <View style={s.group}>
        <Pressable
          style={[s.card, s.cardSelected, s.compact]}
          onPress={() => (kilitli ? setNedenGorunur(true) : onExpand?.())}
          accessibilityRole="button"
          accessibilityLabel={`${baslik}: ${aciklama}`}
          accessibilityHint={kilitli ? kilitNedeni : t("ai.pro.model.degistirIpucu")}
          accessibilityState={{ selected: true }}
          testID="aipro-model-secili"
        >
          <Icon color={colors.accent} size={s.icon.width} />
          <View style={s.compactText}>
            <Text style={s.title}>{baslik}</Text>
            <Text style={s.description}>{kurulum?.[secili] === "hazir" ? t("ai.pro.model.dugme") : t("ai.pro.model.baslik")}</Text>
            {surusAcik(secili) === false ? <View style={s.badges}><Badge tone="warn" label={t("ai.pro.model.surusKapali")} /></View> : null}
          </View>
          {kilitli ? <Lock color={colors.textTertiary} size={s.icon.width} /> : <ChevronDown color={colors.textTertiary} size={s.icon.width} />}
        </Pressable>
        {reason}
        {surusAcik(secili) === false ? closedNote : null}
      </View>
    );
  }

  return (
    <View style={s.group}>
      <Text style={s.heading} accessibilityRole="header">{t("ai.pro.model.baslik")}</Text>
      <View style={s.cards}>
        {modeller.map((m) => {
          const { baslik, aciklama, icon: Icon } = modelProfili(m);
          const secim = secili === m;
          // BG73: yanıt gelmeden "okunamadı" denmez — null = henüz okunuyor
          const durum = kurulum ? (kurulum[m] ?? "bilinmiyor") : "okunuyor";
          const eksik = durum === "eksik";
          const locked = locks?.[m];
          const name = `${baslik}: ${aciklama}`;
          return (
            <Pressable
              key={m}
              style={[s.card, secim && s.cardSelected, (eksik || locked) && s.cardOff]}
              onPress={() => (kilitli ? setNedenGorunur(true) : locked ? locked.explain() : onSec(m))}
              disabled={eksik && !locked}
              accessibilityRole="button"
              accessibilityLabel={locked ? locked.named(name) : name}
              // UX-092: kilitli kart dokunulabilir (nedeni gösterir) — RN `disabled` erişilebilirlik durumunu ezer; ekran okuyucu kilidi
              // ipucundan duyar (görünür neden dokununca).
              accessibilityHint={kilitli && kilitNedeni ? kilitNedeni : locked?.text}
              accessibilityState={{ selected: secim, disabled: eksik && !locked }}
            >
              <View style={s.titleRow}>
                <Icon color={locked ? colors.textTertiary : secim ? colors.accent : colors.textSecondary} size={s.icon.width} />
                <Text style={[s.title, (eksik || locked) && s.titleOff]}>{baslik}</Text>
                {kilitli || locked ? <Lock color={colors.textTertiary} size={s.icon.width} /> : null}
              </View>
              <Text style={s.description}>{aciklama}</Text>
              <View style={s.badges}>
                {durum === "hazir" ? (
                  <Badge tone="good" icon={<CircleCheck />} label={t("ai.pro.model.kurulu")} />
                ) : (
                  <Badge
                    tone={eksik ? "danger" : "neutral"}
                    label={eksik ? t("ai.pro.model.kurulumEksik") : durum === "okunuyor" ? t("ai.pro.model.kurulumOkunuyor") : t("ai.pro.model.kurulumBilinmiyor")}
                  />
                )}
                {surusAcik(m) === false ? <Badge tone="warn" label={t("ai.pro.model.surusKapali")} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {reason}
      {arastirmaAcik === false ? closedNote : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { gap: d.space.md },
    heading: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    cards: { flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
    card: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 240,
      gap: d.space.sm,
      minHeight: d.control.min,
      padding: d.layout.pad,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    cardSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    cardOff: { borderColor: colors.line, backgroundColor: colors.surfaceAlt },
    compact: { flexBasis: "auto", flexDirection: "row", alignItems: "center", gap: d.space.md, paddingVertical: d.space.sm, borderRadius: radius.control },
    compactText: { flex: 1, minWidth: 0, gap: 2 },
    titleRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    icon: { width: d.control.icon },
    title: { flex: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    titleOff: { color: colors.textSecondary },
    description: { color: colors.textSecondary, fontSize: d.type.small },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm, marginTop: "auto" },
    reason: { color: colors.warn, fontSize: d.type.small, fontWeight: "500" },
    note: { color: colors.textSecondary, fontSize: d.type.small },
  });
