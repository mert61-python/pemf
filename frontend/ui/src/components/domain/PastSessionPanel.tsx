// Author: mertaygn, cglrgrkn
/** Geçmiş'te seçilen seansın özeti (tasarım s. 35): geniş ekranda listenin sağında durur; bobin tablosu ve grafikler Seans Detayı'ndadır. */
import { StyleSheet, Text, View } from "react-native";
import { FileText, LineChart, Pencil, Sheet } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useSessionTexts } from "@/components/domain/SessionHistoryRow";
import { Button } from "@/components/ui/Button";
import { List } from "@/components/ui/ListRow";
import { Panel, Section } from "@/components/ui/Panel";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { personTerm } from "@/utils/patientScope";
import { nameText } from "@/utils/removedValue";
import { statusEtiketi } from "@/utils/sessionRow";

export interface PastSessionPanelProps {
  session: any;
  onNote: () => void;
  onDetails: () => void;
  onPdf: () => void;
  onCsv: () => void;
}

export function PastSessionPanel({ session, onNote, onDetails, onPdf, onCsv }: PastSessionPanelProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const x = useSessionTexts(session);
  const rows: [string, string][] = [
    [t("seans.detay.tarih"), x.day],
    [t("seans.detay.saat"), [x.clock, String(session.end_time ?? "").slice(0, 5)].filter(Boolean).join(" – ")],
    [t("kontrol.sinir.sure"), x.duration],
    [t("seans.detay.mod"), x.values],
    [t("seans.detay.baslatma"), x.kind === "toplu" ? t("seans.detay.baslatmaToplu") : x.kind === "bobin" ? t("seans.detay.baslatmaBobin") : x.start],
    [t("seans.detay.bobinAyari"), x.range],
    [t("seans.detay.surusAmaci"), x.purpose],
    [personTerm().title, nameText(t, session.operator_name)],
    [t("seans.detay.durum"), statusEtiketi(session.session_status, session.durdurma_nedeni, session.kapanis_nedeni)],
  ];
  return (
    <Panel
      title={x.name}
      action={
        <Button label={t("seans.gecmis.notDuzenle")} accessibilityLabel={t("seans.gecmis.notDuzenleEtiketi", { ad: x.name })} icon={<Pencil />} variant="ghost" size="sm" onPress={onNote} testID="gecmis-ozet-not" />
      }
      footer={
        <>
          <Button label={t("seans.gecmis.pdf")} accessibilityLabel={t("seans.gecmis.pdfEtiketi")} icon={<FileText />} variant="secondary" onPress={onPdf} grow testID="gecmis-ozet-pdf" />
          <Button label={t("seans.detay.csv")} accessibilityLabel={t("seans.detay.csvEtiketi")} icon={<Sheet />} variant="secondary" onPress={onCsv} grow testID="gecmis-ozet-csv" />
        </>
      }
      pinFooter // kısa pencerede PDF / CSV yarım kesik duruyordu
      testID="gecmis-ozet-paneli"
    >
      <View>
        {x.owner ? <Text style={s.text}>{x.owner}</Text> : null}
        <List>{rows.filter(([, value]) => value).map(([label, value]) => <ValueRow key={label} label={label} value={value} />)}</List>
      </View>
      {x.note ? <Section title={t("hasta.gozlem.notlar")}><Text style={s.text}>{x.note}</Text></Section> : null}
      <View style={s.link}>
        <Button label={t("seans.gecmis.grafikler")} icon={<LineChart />} variant="link" onPress={onDetails} testID="gecmis-ozet-ayrinti" />
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    text: { color: colors.textSecondary, fontSize: d.type.body },
    link: { alignItems: "flex-start" },
  });
