// Author: mertaygn, cglrgrkn
/**
 * HEKİM DEĞERLENDİRMESİ KONTROLLERİ (2026-08-06, sahip isteği: "veteriner red/onay/düzeltme")
 *
 * AI çıktısı bir ÖNERİdir; klinik karar hekimindir. Bu kontroller kararı kaydın YANINA yazar —
 * AI'ın sonucu DEĞİŞMEZ, böylece sonradan "model ne demişti?" sorusu cevaplanabilir.
 *
 * KURALLAR:
 *  * Red ve düzeltme GEREKÇE ister (boş bir "reddedildi" denetim izinde işe yaramaz).
 *  * Onay notsuz olabilir — hekimi gereksiz yere yormamak için.
 *  * Karar verilmiş kayıt yeniden değerlendirilebilir (klinik görüş güncellenebilir), ama her
 *    seferinde KİM ve NE ZAMAN yeniden yazılır.
 */
import { ReactNode, useRef, useState } from "react";
import i18n from "i18next";
import { StyleSheet, Text, View } from "react-native";
import { Check, PencilLine, X } from "lucide-react-native";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToastAvoids } from "@/components/ui/ownStops";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import { inResearchProfile } from "@/services/activeProfile";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

export type ReviewStatus = "" | "approved" | "rejected" | "corrected";

/** Karar etiketi — çağrı anında katalogdan ve etkin profilin diliyle (BG61: araştırmada "Araştırmacı onayladı"). Bilinmeyen durum → boş dize. */
export const reviewEtiketi = (durum: string): string => {
  const arastirma = inResearchProfile();
  switch (durum) {
    case "approved": return arastirma ? i18n.t("ai.pro.degerlendirme.arastirmaciOnayladi") : i18n.t("ai.pro.degerlendirme.hekimOnayladi");
    case "rejected": return arastirma ? i18n.t("ai.pro.degerlendirme.arastirmaciReddetti") : i18n.t("ai.pro.degerlendirme.hekimReddetti");
    case "corrected": return arastirma ? i18n.t("ai.pro.degerlendirme.arastirmaciDuzeltti") : i18n.t("ai.pro.degerlendirme.hekimDuzeltti");
    default: return "";
  }
};

const REVIEW_TONE: Record<Exclude<ReviewStatus, "">, BadgeTone> = { approved: "good", rejected: "danger", corrected: "warn" };

/** Satırdaki küçük durum rozeti. Değerlendirilmemişse HİÇBİR ŞEY göstermez —
 *  "değerlendirilmedi" rozeti her satırda gürültü yapar; asıl bilgi karar VERİLMİŞ olmasıdır. */
export function ReviewBadge({ status }: { status?: ReviewStatus }) {
  useTranslation(); // dile abone ol (rozet etiketi i18n.t ile çağrı anında okunur)
  return status ? <Badge label={reviewEtiketi(status)} tone={REVIEW_TONE[status]} /> : null;
}

/** Yarım kalmış değerlendirme taslağı (red/düzeltme formu + gerekçe). YALNIZ BELLEKTE tutulur — diske yazılmaz (KVKK). */
export interface DegerlendirmeTaslagi {
  mode: null | "rejected" | "corrected";
  text: string;
}

/** D2.E12: sunucu değerlendirmeyi kaydedemeyince formda gösterilen metin (gerekçe silinmez). */
export const kaydedilemediMetni = (): string => i18n.t("ai.pro.degerlendirme.kaydedilemedi");

export function AiReviewControls({
  status, note, reviewedBy, reviewedAt, busy, onSubmit, taslak, onTaslakDegis,
}: {
  status?: ReviewStatus;
  note?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  busy?: boolean;
  /** `false` (ya da `false` çözen söz) = KAYDEDİLEMEDİ → form ve gerekçe korunur; diğer her dönüş başarı sayılır. */
  onSubmit: (status: Exclude<ReviewStatus, "">, note: string) => void | boolean | Promise<boolean | void>;
  /** Verilirse taslak ÜST bileşende tutulur (kart kapanıp açılınca da kaybolmaz — D2.E12). */
  taslak?: DegerlendirmeTaslagi;
  onTaslakDegis?: (t: DegerlendirmeTaslagi) => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const arastirma = inResearchProfile();
  const [yerel, setYerel] = useState<DegerlendirmeTaslagi>({ mode: null, text: "" });
  const tas = taslak ?? yerel;
  const taslakYaz = (yeni: DegerlendirmeTaslagi) => (onTaslakDegis ? onTaslakDegis(yeni) : setYerel(yeni));
  const { mode, text } = tas;
  const setMode = (m: DegerlendirmeTaslagi["mode"]) => taslakYaz({ mode: m, text: m === null ? "" : text });
  const setText = (x: string) => taslakYaz({ mode, text: x });
  const [hata, setHata] = useState("");

  /** ⚠️ D2.E12 (İG-6.115): gerekçe sunucu BAŞARI dönene dek KORUNUR. Eskiden form istek dönmeden kapanıp metin
   *  siliniyordu — 500/503'te hekimin yazdığı red/düzeltme gerekçesi kayboluyordu (ölçüldü). */
  const gonder = async (st: Exclude<ReviewStatus, "">, nt: string) => {
    setHata("");
    const sonuc = await Promise.resolve(onSubmit(st, nt));
    if (sonuc === false) {
      setHata(kaydedilemediMetni());
      return;
    }
    taslakYaz({ mode: null, text: "" });
  };

  const red = mode === "rejected";
  const choices = useRef<View>(null);
  useToastAvoids(choices);
  // Dar panelde üç düğme yan yana sığmazsa alta iner, yazısı kesilmez.
  const karar = (label: string, accessibilityLabel: string, icon: ReactNode, onPress: () => void) => (
    <View style={s.choice}>
      <Button label={label} accessibilityLabel={accessibilityLabel} icon={icon} variant="secondary" disabled={!!busy} onPress={onPress} block />
    </View>
  );

  return (
    <View style={s.wrap}>
      {status ? (
        <View style={s.existing}>
          <ReviewBadge status={status} />
          {note ? <Text style={s.note}>{note}</Text> : null}
          <Text style={s.quiet}>
            {[reviewedBy, reviewedAt].filter(Boolean).join(" · ")}
          </Text>
        </View>
      ) : (
        <Text style={s.quiet}>
          {arastirma ? t("ai.pro.degerlendirme.degerlendirilmediArastirma") : t("ai.pro.degerlendirme.degerlendirilmedi")}
        </Text>
      )}

      {mode ? (
        <>
          <TextField
            label={red ? t("ai.pro.degerlendirme.redGerekcesi") : arastirma ? t("ai.pro.degerlendirme.dogruSonuc") : t("ai.pro.degerlendirme.dogruTeshis")}
            accessibilityLabel={red ? t("ai.pro.degerlendirme.redGerekcesi") : t("ai.pro.degerlendirme.duzeltmeAciklamasi")}
            value={text}
            onChangeText={setText}
            multiline
            placeholder={red
              ? (arastirma ? t("ai.pro.degerlendirme.redOrnekArastirma") : t("ai.pro.degerlendirme.redOrnek"))
              : arastirma ? t("ai.pro.degerlendirme.duzeltmeOrnekArastirma") : t("ai.pro.degerlendirme.duzeltmeOrnek")}
            error={hata || undefined}
          />
          <View style={s.row}>
            <Button label={t("ortak.vazgec")} variant="secondary" onPress={() => { setHata(""); setMode(null); }} grow />
            <Button
              label={t("ayarlar.kaydet")}
              accessibilityLabel={red ? t("ai.pro.degerlendirme.rediKaydet") : t("ai.pro.degerlendirme.duzeltmeyiKaydet")}
              size="sm"
              disabled={!!busy || !text.trim()}
              onPress={() => { void gonder(mode, text.trim()); }}
              grow
            />
          </View>
        </>
      ) : (
        <>
          {hata ? <Text style={s.error} accessibilityRole="alert">{hata}</Text> : null}
          <View ref={choices} style={s.row}>
            {karar(t("ai.pro.degerlendirme.onayla"), t("ai.pro.degerlendirme.onaylaEtiket"), <Check />, () => { void gonder("approved", ""); })}
            {karar(t("ai.pro.degerlendirme.duzelt"), t("ai.pro.degerlendirme.duzeltEtiket"), <PencilLine />, () => setMode("corrected"))}
            {karar(t("ai.pro.degerlendirme.reddet"), t("ai.pro.degerlendirme.reddetEtiket"), <X />, () => setMode("rejected"))}
          </View>
        </>
      )}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    wrap: { gap: d.space.md },
    existing: { gap: d.space.xs },
    note: { color: colors.text, fontSize: d.type.body },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    error: { color: colors.dangerText, fontSize: d.type.small },
    row: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    choice: { flexGrow: 1, flexBasis: d.type.body * 7 },
  });
