// Author: mertaygn, cglrgrkn
/**
 * Geçmiş'te basılan yapay zekâ sonucunun ayrıntısı (tasarım s. 40, 121): geniş ekranda sağ panel, dar ekranda satırın altı. Hekimde puan, kimin ne
 * zaman ve neyle değerlendirdiği, ölçülen değerler ve hekim değerlendirmesi; hayvan sahibinde YALNIZ sade sonuç, tarih ve veterinere gönderme
 * (TEL-4, UX-056). Paylaşma düğmesi panelde dipte, satırın altında en üsttedir: kaydırmadan görünür (UX-104).
 */
import { useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight, FileDown, FolderOpen, Info, Send, Share2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { AiReviewControls, reviewEtiketi, type DegerlendirmeTaslagi, type ReviewStatus } from "@/components/domain/AiReviewControls";
import { AnalysisMenu } from "@/components/domain/AnalysisHistoryRow";
import { Button } from "@/components/ui/Button";
import { List } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Panel, Section } from "@/components/ui/Panel";
import { ScoreScale } from "@/components/ui/ResultPanel";
import { ValueRow } from "@/components/ui/ValueRow";
import { useUserMode } from "@/context/UserModeContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { raporDugmesiEtiketi, raporKlasorunuAc } from "@/services/reportFolder";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { detailRows, girdiAdi, yuzdeMetni } from "@/utils/aiDetail";
import { otherSpeciesNote } from "@/utils/analysisSpecies";
import { clinicianResult, faceUnverified, ownerExpertName, ownerResult, recordDateTime, recordModule, recordPain, type AnalysisRecord } from "@/utils/analysisRecord";
import { nameText } from "@/utils/removedValue";

/** Y122: önceki bir değerlendirme (karar, metin, hekim, zaman) — `GET /api/ai/log/{id}` ayrıntısından. */
export interface EarlierReview { status: ReviewStatus; note?: string; reviewed_by?: string; reviewed_at?: string }
/** Önceki değerlendirmeler neden okunamadı (kimlik, kimlik veritabanı, sunucu, ağ): her birinin çaresi ayrı. */
export type EarlierReviewsError = "hataKimlik" | "hataKimlikDb" | "hataSunucu" | "hataAg";
export type EarlierReviews = EarlierReview[] | "yukleniyor" | EarlierReviewsError;

export interface AnalysisDetailProps {
  record: AnalysisRecord;
  /** Hayvanın kartındaki tür; bilinmiyorsa yok. */
  species?: string;
  /** Satırın altında mı (sağdaki panelde değil)? */
  inline?: boolean;
  /** Etkin kimlik: değişince değerlendirme formu yeniden kurulur, önceki hekimin hatası kalmaz (B2-3.6). */
  identity: string;
  /** Analizi yapanın adı (yoksa e-postası). */
  operator: string;
  /** Satırda "⋮" yoksa burada durur. */
  menu: boolean;
  deleting: boolean;
  onDelete: () => void;
  onShare: () => void;
  /** Bu oturumda Raporlar klasörüne kaydedildi: yanında "Klasörü aç" (UX-051). */
  saved: boolean;
  reviewing: boolean;
  onReview: (status: Exclude<ReviewStatus, "">, note: string) => Promise<boolean>;
  draft?: DegerlendirmeTaslagi;
  onDraft: (draft: DegerlendirmeTaslagi) => void;
  earlier?: EarlierReviews;
  /** Okunamama nedeninin cümlesi. */
  earlierErrorText: (error: EarlierReviewsError) => string;
  onRetryEarlier: () => void;
}

/** Profilin adı; bilinmeyen profil ham yazılır. */
function useModeName(mode: string): string {
  const { t } = useTranslation();
  switch (mode) {
    case "pet_owner": return t("ai.gecmis.modEvcil");
    case "veterinarian": return t("kabuk.mod.veterinerKisa");
    case "researcher": return t("kabuk.mod.arastirmaKisa");
    default: return mode;
  }
}

export function AnalysisDetail(props: AnalysisDetailProps) {
  const { record, species, inline, menu, deleting, onDelete, onShare, saved } = props;
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const owner = useUserMode().userMode === "pet_owner";
  const module = recordModule(record, owner);
  const saves = Platform.OS === "web"; // bilgisayarda düğme göndermez, dosya kaydeder: adı ve simgesi bunu söyler (`raporDugmesiEtiketi` ile aynı koşul)
  const share = (
    <Button
      label={owner ? raporDugmesiEtiketi() : saves ? t("ai.gecmis.pdfKaydet") : t("ai.gecmis.paylas")}
      accessibilityLabel={saves ? t("ai.gecmis.pdfKaydetEtiketi", { ad: module }) : t("ai.gecmis.paylasEtiketi", { ad: module })}
      icon={saves ? <FileDown /> : owner ? <Send /> : <Share2 />}
      variant={owner ? "primary" : "secondary"}
      onPress={onShare}
      grow
      testID={`ai-paylas-${record.id}`}
    />
  );
  const folder = saved ? (
    <Button
      label={t("seans.indir.klasoruAc")}
      accessibilityLabel={t("seans.indir.klasoruAcEtiketi")}
      icon={<FolderOpen />}
      variant="secondary"
      onPress={() => void raporKlasorunuAc()}
      block
      testID={`ai-klasoru-ac-${record.id}`}
    />
  ) : null;
  const more = menu ? <AnalysisMenu record={record} owner={owner} label={t("ai.sonucKarti.digerIslemler")} deleting={deleting} onDelete={onDelete} /> : null;
  const otherSpecies = otherSpeciesNote(t, record.module_id, species, owner, nameText(t, record.patient_name));
  const body = (
    <>
      {otherSpecies ? <Notice tone="warn" text={otherSpecies} testID={`ai-baska-tur-${record.id}`} /> : null}
      {owner ? <OwnerBody record={record} /> : <ClinicianBody {...props} />}
    </>
  );

  if (inline) {
    return (
      <View style={s.inline} testID={`ai-ayrinti-${record.id}`}>
        <View style={s.shareRow}>{share}{more}</View>
        {folder}
        {body}
      </View>
    );
  }
  return (
    <Panel
      title={owner ? ownerResult(record) : [module, nameText(t, record.patient_name)].filter(Boolean).join(" — ")}
      action={more}
      actionInline
      pinFooter
      footer={<>{share}{folder}</>}
      testID={`ai-ayrinti-${record.id}`}
    >
      {body}
    </Panel>
  );
}

function OwnerBody({ record }: { record: AnalysisRecord }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const pain = recordPain(record);
  const expert = ownerExpertName(record);
  return (
    <>
      {pain ? <ScoreScale value={pain.score} max={10} label={t("ai.gecmis.agriPuani")} /> : null}
      {expert ? <Text style={s.text}>{expert}</Text> : null}
      <Text style={s.text}>{[recordModule(record, true), nameText(t, record.patient_name), recordDateTime(record.created_at)].filter(Boolean).join(" · ")}</Text>
      {/* ⚠️ INC-D-69 (7) / D1.E09: ev sahibine örtülü yüzde uyarısız "ağrı yok" güvencesi verilmez. */}
      {faceUnverified(record) ? <Text style={s.quiet} testID={`ai-nokta-uyarisi-${record.id}`}>{t("ai.hayvanSahibi.noktaUyarisi")}</Text> : null}
      {/* BG47: Kedim'deki sonuç kartının çekincesi. BG100: yüz bulunamadıysa ortada değerlendirme yok, "ön değerlendirmedir" denmez. */}
      <Text style={s.quiet}>{record.module_id === "landmark" && !pain ? t("ai.hayvanSahibi.kararHekimin") : t("ai.ses.onDegerlendirmeNotu")}</Text>
    </>
  );
}

function ClinicianBody({ record, inline, identity, operator, reviewing, onReview, draft, onDraft, earlier, earlierErrorText, onRetryEarlier }: AnalysisDetailProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { userMode, isResearcher } = useUserMode();
  const modeName = useModeName(record.mode);
  const [open, setOpen] = useState(false);
  const pain = recordPain(record);
  const headline = inline ? "" : clinicianResult(record); // satırın altında sonuç zaten satırda yazıyor
  const measured = detailRows(record.result_detail);
  const facts: [string, string][] = [
    [t("seans.detay.tarih"), recordDateTime(record.created_at)],
    [isResearcher ? t("hesap.terim.arastirmaci.baslik") : t("hesap.terim.hekim.baslik"), operator],
    [t("ai.gecmis.girdi"), girdiAdi(record.input_type) || record.input_type],
    [t("ai.pro.metrik.guven"), record.confidence == null ? "" : yuzdeMetni(record.confidence)],
    // Liste etkin profilin kayıtlarıdır; yalnız başka profilde yapılmışsa söylenir.
    [t("ai.gecmis.profil"), record.mode === userMode ? "" : modeName],
  ];
  const count = record.review_history_count ?? 0;
  return (
    <>
      {headline || pain ? (
        <View style={s.result}>
          {headline ? <Text style={s.headline} accessibilityRole="header">{headline}</Text> : null}
          {pain ? <ScoreScale value={pain.score} max={10} label={t("ai.etiket.fgs_total")} /> : null}
        </View>
      ) : null}
      <List>{facts.filter(([, value]) => value).map(([label, value]) => <ValueRow key={label} label={label} value={value} />)}</List>
      {measured.length > 0 ? (
        <View>
          <View style={s.link}>
            <Button label={t("ortak.hata.ayrinti")} icon={open ? <ChevronDown /> : <ChevronRight />} variant="link" expanded={open} onPress={() => setOpen(!open)} testID={`ai-olcumler-${record.id}`} />
          </View>
          {open ? <List>{measured.map((r, i) => <ValueRow key={i} label={r.label} value={r.value} />)}</List> : null}
        </View>
      ) : (
        <Text style={s.quiet}>{t("ai.gecmis.ekDetayYok")}</Text>
      )}
      {/* Y122 (S-C.4): karar, metin, hekim, zaman (eskiden yeniye). PDF'e GİRMEZ. */}
      {count > 0 ? (
        <Section title={t("ai.gecmis.oncekiDegerlendirmeler", { adet: count })}>
          {earlier === undefined || earlier === "yukleniyor" ? (
            <ActivityIndicator color={colors.textSecondary} />
          ) : Array.isArray(earlier) ? (
            earlier.map((g, i) => (
              <View key={i}>
                <Text style={s.quiet}>
                  {reviewEtiketi(g.status) || g.status} · {g.reviewed_by || t("ai.gecmis.imzasiz")}
                  {g.reviewed_at ? ` · ${recordDateTime(g.reviewed_at)}` : ""}
                </Text>
                {g.note ? <Text style={s.text} selectable>{g.note}</Text> : null}
              </View>
            ))
          ) : (
            <View style={s.retry}>
              <Info color={colors.warn} size={s.icon.width} />
              <Text style={s.retryText}>{earlierErrorText(earlier)}</Text>
              <Button label={t("ortak.tekrarDene")} variant="secondary" size="sm" onPress={onRetryEarlier} testID={`ai-onceki-tekrar-${record.id}`} />
            </View>
          )}
        </Section>
      ) : null}
      {/* Karar kaydın YANINA yazılır; yapay zekânın sonucu değişmez. */}
      <Section title={isResearcher ? t("ai.gecmis.arastirmaciDegerlendirmesi") : t("ai.gecmis.hekimDegerlendirmesi")}>
        <AiReviewControls
          key={identity}
          status={record.review_status}
          note={record.review_note}
          reviewedBy={record.reviewed_by}
          reviewedAt={recordDateTime(record.reviewed_at)}
          busy={reviewing}
          onSubmit={onReview}
          taslak={draft}
          onTaslakDegis={onDraft}
        />
      </Section>
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    inline: { gap: d.space.lg, paddingHorizontal: d.layout.pad, paddingTop: d.space.md, paddingBottom: d.space.xl },
    shareRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    result: { gap: d.space.sm },
    headline: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    text: { color: colors.text, fontSize: d.type.body },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    // Bağ düğmesinin yazısı panelin sol kenarıyla hizalanır.
    link: { flexDirection: "row", marginLeft: -d.space.sm },
    retry: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    retryText: { flex: 1, minWidth: 180, color: colors.text, fontSize: d.type.body },
    icon: { width: d.control.icon },
  });
