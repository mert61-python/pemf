// Author: mertaygn, cglrgrkn
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { CabinDrawing, type CabinDrawingProps } from "@/components/ui/CabinDrawing";
import { List } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesignStyles } from "@/hooks/useDesign";
import { bobinListesi } from "@/services/seansSablonlari";
import type { Design } from "@/theme/design";

export interface SessionSummaryPanelProps {
  cabin: Pick<CabinDrawingProps, "connected" | "content">;
  /** Hasta satırının adı profile göre: Hasta · Örnek · Hayvan. */
  subjectLabel: string;
  /** Boşsa "seçilmedi". */
  subject: string;
  target: string;
  /** Boşsa "—": yarım doz özetlenmez. */
  dose: string;
  coils: readonly number[];
  /** Kapalı düğmenin nedeni ve başlatma düğmesi; telefonda dozun altında durur, burada yinelenmez. */
  footer?: ReactNode;
}

/** "Başlatmadan önce" (tasarım s. 20–23, 83, 145): hangi hayvana, hangi hedefle, hangi dozla, hangi bobinlerle. Yalnız gösterim. */
export function SessionSummaryPanel({ cabin, subjectLabel, subject, target, dose, coils, footer }: SessionSummaryPanelProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const missing = t("kontrol.baslatma.secilmedi");
  const coilList = bobinListesi(coils) || missing;
  return (
    <Panel title={t("kontrol.baslatma.baslik")} footer={footer} testID="kontrol-ozet">
      <View style={s.drawing}>
        <CabinDrawing {...cabin} selected={coils} maxWidth={s.drawing.maxWidth} accessibilityLabel={t("kontrol.baslatma.kabin", { liste: coilList })} />
      </View>
      <List>
        <ValueRow label={subjectLabel} value={subject || missing} testID="kontrol-ozet-hasta" />
        <ValueRow label={t("kontrol.baslatma.hedef")} value={target || missing} testID="kontrol-ozet-hedef" />
        <ValueRow label={t("kontrol.baslatma.doz")} value={dose || "—"} testID="kontrol-ozet-doz" />
        <ValueRow label={t("kontrol.baslatma.bobin")} value={coilList} testID="kontrol-ozet-bobin" />
      </List>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    drawing: { width: "100%", maxWidth: d.phone ? 220 : 270, alignSelf: "center", alignItems: "center" },
  });
