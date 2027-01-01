// Author: mertaygn, cglrgrkn
/**
 * Geçmiş'te bir yapay zekâ sonucu (tasarım s. 40, 121, 143): saat, modül, hasta, sonuç, PDF, "⋮". Telefonda iki satırdır; hayvan sahibinde ad
 * yerine sonucun kendisi yazar. Ayrıntı satırın ALTINDA açılır (`children`), geniş ekranda sağdadır.
 *
 * ⚠️ Ayrıntı basılan alanın DIŞINDADIR: tarayıcıda yazı kutusuna dokunuş yukarı sızar, satırı kapatır ve yazılanı silerdi (2026-09-09). Kapı:
 * `screens/__tests__/aiHistoryAccordion.test.tsx`.
 */
import { ReactNode, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  AudioLines, Check, ClipboardList, Crosshair, Dna, EllipsisVertical, FileText, Grid3x3, Microscope, Scan, ScanFace, ScanLine, ScanSearch, Scissors,
  Stethoscope, Target, TestTubes, Thermometer, Trash2, type LucideIcon,
} from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ReviewBadge, reviewEtiketi } from "@/components/domain/AiReviewControls";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ListRow } from "@/components/ui/ListRow";
import { TOOLBAR_COMPACT } from "@/components/ui/ListToolbar";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { useLock } from "@/hooks/useLock";
import { fillWrapRow } from "@/theme/layout";
import { colors } from "@/theme/tokens";
import { otherSpeciesNote } from "@/utils/analysisSpecies";
import { ownerResult, recordClock, recordDateTime, recordModule, recordSummary, type AnalysisRecord } from "@/utils/analysisRecord";
import { nameText } from "@/utils/removedValue";

const ICONS: Record<string, LucideIcon> = {
  landmark: ScanFace, disease: Stethoscope, thermal: Thermometer, reticulocytes: Microscope, cat_sound: AudioLines, cat_organ: Crosshair, segmentation: Scan,
  em_petri: Grid3x3, em_fantom: Target, kidney_ct: ScanLine, histopath: Microscope, kidney_rna: Dna, kidney_disease: TestTubes, cell_scratch: Scissors,
};

/** UX-104: geri alınamaz "Bu kaydı sil" paylaşın yanında aynı boyda düğme değil, bu menünün içindedir. */
export function AnalysisMenu({ record, owner, label, deleting, onDelete }: { record: AnalysisRecord; owner: boolean; label: string; deleting: boolean; onDelete: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const button = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const locked = useLock()({ permission: "record.delete" });
  return (
    <View ref={button} collapsable={false}>
      <IconButton label={label} onPress={() => setOpen(!open)} expanded={open} testID={`ai-diger-${record.id}`}>
        <EllipsisVertical color={colors.text} size={s.icon.width} />
      </IconButton>
      <ActionMenu
        visible={open}
        onClose={() => setOpen(false)}
        anchor={button}
        title={[recordModule(record, owner), nameText(t, record.patient_name)].filter(Boolean).join(" · ")}
        items={[{
          key: "delete", label: deleting ? t("ai.gecmis.siliniyor") : t("ai.gecmis.kaydiSil"), icon: <Trash2 />, danger: true, disabled: deleting, locked, onPress: onDelete,
          accessibilityLabel: t("ai.gecmis.kaydiSilEtiketi", { ad: recordModule(record, owner) }),
        }]}
      />
    </View>
  );
}

export interface AnalysisHistoryRowProps {
  record: AnalysisRecord;
  /** Hayvan sahibinin listesi: günlük dil, her satırda tarih. */
  owner: boolean;
  /** Hayvanın kartındaki tür; bilinmiyorsa yok. */
  species?: string;
  /** Seçim kipi: verilirse satır onay kutusudur. */
  checked?: boolean;
  /** Ayrıntı satırın altında açılıyorsa: açık mı? Sağda açılıyorsa verilmez. */
  expanded?: boolean;
  /** Sağdaki ayrıntı bu kaydın. */
  selected?: boolean;
  deleting: boolean;
  onPress: () => void;
  onPdf: () => void;
  onDelete: () => void;
  /** Satırın altında açılan ayrıntı. */
  children?: ReactNode;
}

export function AnalysisHistoryRow({ record, owner, species, checked, expanded, selected = false, deleting, onPress, onPdf, onDelete, children }: AnalysisHistoryRowProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT;
  const module = recordModule(record, owner);
  const patient = nameText(t, record.patient_name);
  const summary = recordSummary(record);
  const note = otherSpeciesNote(t, record.module_id, species, owner);
  const clock = recordClock(record.created_at);
  const Icon = (owner && record.module_id === "disease" ? ClipboardList : ICONS[record.module_id]) ?? ScanSearch;
  const choosing = checked !== undefined;
  const press = {
    onPress,
    accessibilityLabel: choosing ? t("ai.gecmis.secimEtiketi", { ad: module }) : t("ai.gecmis.kayitEtiketi", { ad: module, acik: expanded ? t("ai.gecmis.acikEk") : "" }),
    // Sağda açılan ayrıntı satırı açıp kapatmaz: yalnız seçili satır değişir.
    accessibilityHint: choosing || expanded === undefined ? undefined : expanded ? t("ai.gecmis.ayrintiKapat") : t("ai.gecmis.ayrintiAc"),
    testID: choosing ? `ai-secim-${record.id}` : `ai-ac-${record.id}`,
  };

  if (owner || compact) {
    return (
      <View testID={`ai-satir-${record.id}`}>
        <ListRow
          title={owner ? ownerResult(record) : module}
          subtitle={[patient, owner ? recordDateTime(record.created_at) : summary, note, reviewEtiketi(record.review_status ?? "")].filter(Boolean).join(" · ")}
          icon={<Icon />}
          meta={!owner && clock ? <Text style={s.clockAfter}>{clock}</Text> : undefined}
          chevron={!choosing}
          checked={checked}
          expanded={expanded}
          selected={choosing ? checked : expanded || selected}
          {...press}
        />
        {children}
      </View>
    );
  }
  const marked = choosing ? checked : expanded || selected;
  return (
    <View testID={`ai-satir-${record.id}`}>
      <View style={[s.row, marked && s.rowSelected]}>
        {marked ? <View style={s.marker} pointerEvents="none" /> : null}
        <Pressable
          style={s.main}
          accessibilityRole={choosing ? "checkbox" : "button"}
          accessibilityState={choosing ? { checked } : expanded === undefined ? { selected } : { expanded }}
          aria-current={!choosing && expanded === undefined && selected ? "true" : undefined}
          {...press}
        >
          {choosing ? <View style={[s.box, checked && s.boxChecked]}>{checked ? <Check color={colors.onAccent} size={s.boxIcon.width} strokeWidth={3} /> : null}</View> : null}
          {clock ? <Text style={s.clock}>{clock}</Text> : null}
          <Icon color={colors.textSecondary} size={s.moduleIcon.width} />
          <View style={s.names}>
            <Text style={s.module}>{module}</Text>
            {patient || note ? <Text style={s.quiet}>{[patient, note].filter(Boolean).join(" · ")}</Text> : null}
          </View>
          {summary ? <Text style={s.summary}>{summary}</Text> : null}
          <ReviewBadge status={record.review_status} />
        </Pressable>
        {choosing ? null : (
          <>
            <Button label={t("seans.gecmis.pdf")} accessibilityLabel={t("ai.gecmis.pdfEtiketi", { ad: module })} icon={<FileText />} variant="ghost" size="sm" onPress={onPdf} testID={`ai-pdf-${record.id}`} />
            <AnalysisMenu record={record} owner={owner} label={t("ai.gecmis.digerEtiketi", { ad: module })} deleting={deleting} onDelete={onDelete} />
          </>
        )}
      </View>
      {children}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", columnGap: d.space.xs, paddingVertical: 2, paddingLeft: d.layout.pad, paddingRight: d.space.sm },
    rowSelected: { backgroundColor: colors.surfaceSelected },
    marker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.accent },
    main: { flex: 1, minWidth: 0, minHeight: d.control.min, flexDirection: "row", flexWrap: "wrap", alignItems: "center", alignContent: "center", columnGap: d.space.md, rowGap: 2, paddingVertical: d.space.xs },
    box: { width: d.control.icon + 3, height: d.control.icon + 3, borderRadius: 4, borderWidth: 2, borderColor: colors.controlLine, alignItems: "center", justifyContent: "center" },
    boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    boxIcon: { width: d.type.small + 1 },
    clock: { minWidth: d.type.body * 3, color: colors.text, fontSize: d.type.body, fontWeight: "700", fontVariant: ["tabular-nums"] },
    clockAfter: { color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
    moduleIcon: { width: d.control.icon + 1 },
    // Ad ve sonuç satırı paylaşır; sığmayan sonuç kesilmeden alta iner.
    names: { ...fillWrapRow(d.type.body * 13), flexGrow: 3, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: d.space.sm },
    module: { flexShrink: 1, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    quiet: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    summary: { flexGrow: 2, flexShrink: 1, flexBasis: d.type.body * 10, minWidth: 0, color: colors.text, fontSize: d.type.body },
    icon: { width: d.control.icon },
  });
