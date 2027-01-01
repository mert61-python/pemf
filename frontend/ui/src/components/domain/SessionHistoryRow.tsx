// Author: mertaygn, cglrgrkn
/**
 * Geçmiş'te bir seans satırı (tasarım s. 35, 143): saat, hasta, nasıl başlatıldığı ve ayarı, süre, sonuç, PDF, "⋮" menüsü. Telefonda iki satırdır;
 * PDF ile ayrıntı menüye girer. Boş alan yazılmaz. Seçim kipinde satırın bütünü onay kutusudur.
 */
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check, EllipsisVertical, FileText, LineChart, NotebookPen, Pencil, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ActionMenu, type MenuAction } from "@/components/ui/ActionMenu";
import { useLock } from "@/hooks/useLock";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { TOOLBAR_COMPACT } from "@/components/ui/ListToolbar";
import { SessionStatusBadge } from "@/components/domain/SessionStatusBadge";
import { useUserMode } from "@/context/UserModeContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { gecmisBaslatmaTuruOku, type GecmisBaslatmaTuru } from "@/types/domain";
import { sahipYazisi } from "@/utils/patientIdentity";
import { profilSozlugu } from "@/utils/profileTerms";
import { nameText, noteText } from "@/utils/removedValue";
import { surusAmaciEtiketi } from "@/utils/sessionValueTag";
import { bobinAraligiMetni, seansDegerOzeti, seansSureMetni, seansTarihi, zamanGirdisi } from "@/utils/sessionRow";
import { saatMetni, tarihMetni } from "@/utils/dateFormat";

/** INC-D-29: ad sütunu bundan daralmaz; uzun sonuç yazısı sığmazsa alt satıra iner. */
export const NAME_MIN_WIDTH = 150;

/** KT1c: anahtarlar DEĞİŞMEZ dizgi (i18n K-3 dinamik çağrı izni gerekmez). */
export function startLabel(t: TFunction, kind: GecmisBaslatmaTuru): string {
  switch (kind) {
    case "toplu": return t("seans.gecmis.rozetToplu");
    case "bobin": return t("seans.gecmis.rozetBobin");
    case "ai_pro": return t("seans.gecmis.rozetAiPro");
    case "otomatik": return t("seans.gecmis.rozetOtomatik");
  }
}

/** Seansın satırda, yan sütunda ve not penceresinde AYNI yazılan bilgileri. */
export function useSessionTexts(session: any) {
  const { t } = useTranslation();
  const { isResearcher, userMode } = useUserMode();
  const start = zamanGirdisi(session);
  const kind = gecmisBaslatmaTuruOku(session.baslatma_turu); // eski / tanınmayan kayıtta null → yazılmaz
  const purpose = surusAmaciEtiketi(t, session.odak_amac);
  const values = seansDegerOzeti(t, session);
  const startName = kind ? startLabel(t, kind) : "";
  return {
    /** ODD B-4: adı olmayan kayıt araştırmada "Sahipsiz örnek". */
    name: nameText(t, session.patient_name) || profilSozlugu({ researcher: !!isResearcher }).sahipsizKayit,
    /** BG2: aynı adlı iki hayvan sahibiyle ayrılır (sunucu verirse). */
    owner: sahipYazisi(t, session.patient_owner, userMode),
    clock: start === "" ? "" : saatMetni(start),
    when: seansTarihi(session),
    day: start === "" ? "" : tarihMetni(start),
    kind,
    /** GK6 YENİ-B3: mod yazısı bu adla başlıyorsa boştur ("AI Pro · AI Pro · Kedi…" okunuyordu). */
    start: `${values} · `.startsWith(`${startName} · `) ? "" : startName,
    range: kind ? bobinAraligiMetni(t, session) ?? "" : "",
    values,
    purpose: purpose ? t("ai.pro.onay.odak.amacSatiri", { amac: purpose }) : "",
    duration: seansSureMetni(t, session) ?? "",
    note: noteText(t, session.patient_notes),
  };
}

export interface SessionHistoryRowProps {
  session: any;
  /** Seçim kipi: verilirse satır onay kutusudur. */
  checked?: boolean;
  /** Sağdaki özet bu seansın. */
  selected?: boolean;
  onPress: () => void;
  onDetails: () => void;
  onNote: () => void;
  onPdf: () => void;
  onDelete: () => void;
}

export function SessionHistoryRow({ session, checked, selected = checked, onPress, onDetails, onNote, onPdf, onDelete }: SessionHistoryRowProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT;
  const more = useRef<View>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const x = useSessionTexts(session);
  const id = session.id;
  const choosing = checked !== undefined;

  // Ayar satırı: parçalar ayrı yazıdır, sığmayan parça alt satıra bütün olarak iner. GK6 YENİ-A13: "·" ardındaki parçayla birlikte iner; satır
  // başındaki "·" `partsClip`in dışında kalır (ilk parçada yeri boştur).
  const line = (parts: [string, string][], first: boolean, testID?: string) => {
    const shown = parts.filter(([text]) => text);
    return shown.length === 0 ? null : (
      <View style={s.parts} testID={testID}>
        {shown.map(([text, part], i) => (
          <View key={part} style={s.part}>
            {first && i === 0 ? <View style={s.dot} /> : <Text style={[s.summary, s.dot]}>·</Text>}
            <Text style={s.summary} testID={`gecmis-${part}-${id}`}>{text}</Text>
          </View>
        ))}
      </View>
    );
  };
  // Telefonda (s. 143) yalnız ayırt eden başlatma yazar: "Toplu" olağan olandır, "Otomatik" ayarın içinde zaten geçer.
  const plainStart = compact && (x.kind === "toplu" || x.kind === "otomatik");
  const start = line([[plainStart ? "" : x.start, "tur"], [x.range, "aralik"]], true, `gecmis-baslatma-${id}`);
  const settings = line([[x.values, "ozet"], [x.purpose, "amac"], [compact ? x.duration : "", "sure"]], !start);
  const summary = start || settings ? <View style={s.partsClip}><View style={[s.parts, s.partsLine]}>{start}{settings}</View></View> : null;
  // GK6 YENİ-C4: bölünecek yeri olmayan uzun ad tek satırda "…" ile kısalır; boşluklu ad alt satıra iner.
  const name = <Text style={s.name} numberOfLines={/[\s-]/.test(x.name) ? undefined : 1}>{x.name}</Text>;
  const clock = x.clock ? <Text style={compact ? s.clockAfter : s.clock}>{x.clock}</Text> : null;
  const owner = x.owner ? <Text style={s.summary} testID={`gecmis-sahip-${id}`}>{x.owner}</Text> : null;
  const noteMark = x.note ? (
    <View accessible accessibilityLabel={t("seans.gecmis.notVar")} testID={`gecmis-not-isareti-${id}`}>
      <NotebookPen color={colors.textTertiary} size={s.noteIcon.width} />
    </View>
  ) : null;

  const deleteLock = useLock()({ permission: "record.delete" });
  const ownMenu: MenuAction[] = [
    { key: "note", label: t("seans.gecmis.notDuzenle"), icon: <Pencil />, onPress: onNote, accessibilityLabel: t("seans.gecmis.notDuzenleEtiketi", { ad: x.name }), testID: `gecmis-not-${id}` },
    { key: "delete", label: t("ortak.sil"), icon: <Trash2 />, danger: true, locked: deleteLock, onPress: onDelete, accessibilityLabel: t("seans.gecmis.kaydiSilEtiketi", { ad: x.name }), testID: `gecmis-sil-${id}` },
  ];
  const menu: MenuAction[] = !compact ? ownMenu : [
    { key: "details", label: t("seans.gecmis.ayrinti"), icon: <LineChart />, onPress: onDetails, testID: `gecmis-ayrinti-${id}` },
    ownMenu[0],
    { key: "pdf", label: t("seans.gecmis.pdf"), icon: <FileText />, onPress: onPdf, accessibilityLabel: t("seans.gecmis.pdfEtiketi"), testID: `gecmis-pdf-${id}` },
    ownMenu[1],
  ];

  return (
    <View style={[s.row, choosing && s.rowChoosing, selected && s.rowSelected]} testID={`gecmis-satir-${id}`}>
      {selected ? <View style={s.marker} pointerEvents="none" /> : null}
      <Pressable
        style={s.main}
        onPress={onPress}
        accessibilityRole={choosing ? "checkbox" : "button"}
        accessibilityState={choosing ? { checked } : { selected: !!selected }}
        aria-current={!choosing && selected ? "true" : undefined}
        // INC-D-70 (PUI-9): etiket çocuk metinlerin YERİNE okunur → satırın içeriğini de söyler (yoksa her satır aynı duyulur).
        accessibilityLabel={[
          choosing ? t("seans.gecmis.kaydiSec") : t("seans.gecmis.detayiAc"), x.name, x.owner, x.clock, x.start, x.range, x.values, x.purpose,
          x.note && t("seans.gecmis.notVar"),
        ].filter(Boolean).join(", ")}
        testID={choosing ? `gecmis-secim-${id}` : `gecmis-ac-${id}`}
      >
        {choosing ? <View style={[s.box, checked && s.boxChecked]}>{checked ? <Check color={colors.onAccent} size={s.boxIcon.width} strokeWidth={3} /> : null}</View> : null}
        <View style={[s.texts, compact && s.textsStacked]}>
          {compact ? (
            <>
              <View style={s.line}>{name}{clock}{noteMark}</View>
              {owner}
              {summary}
            </>
          ) : (
            <>{clock}{name}{owner}{noteMark}{summary}</>
          )}
        </View>
      </Pressable>
      <View style={[s.end, compact && s.endCompact]}>
        {!compact && x.duration ? <Text style={s.duration} testID={`gecmis-sure-${id}`}>{x.duration}</Text> : null}
        <View style={compact ? s.statusCompact : s.status}><SessionStatusBadge session={session} icon={!compact} testID={`gecmis-durum-${id}`} /></View>
        {/* Tek PDF düğmesi: bilgisayarda kaydeder, telefonda paylaşım sayfasını açar (sahip bildirimi 2026-09-12: ikisi aynı iş). */}
        {choosing || compact ? null : (
          <Button label={t("seans.gecmis.pdf")} accessibilityLabel={t("seans.gecmis.pdfEtiketi")} icon={<FileText />} variant="ghost" size="sm" onPress={onPdf} />
        )}
        {choosing ? null : (
          <View ref={more} collapsable={false}>
            <IconButton label={t("seans.gecmis.digerIslemler", { ad: x.name })} onPress={() => setMenuOpen(true)} expanded={menuOpen} testID={`gecmis-diger-${id}`}>
              <EllipsisVertical color={colors.text} size={s.moreIcon.width} />
            </IconButton>
            <ActionMenu
              visible={menuOpen}
              onClose={() => setMenuOpen(false)}
              anchor={more}
              title={[x.name, x.when].filter(Boolean).join(" · ")}
              items={menu}
              testID={`gecmis-diger-menu-${id}`}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      columnGap: d.phone ? d.space.xs : d.space.md,
      paddingVertical: d.phone ? d.space.sm : 2,
      paddingLeft: d.layout.pad,
      paddingRight: d.phone ? d.space.xs : d.space.sm,
    },
    // Seçim kipinde sağda ⋮ yok: durum etiketi kenara yapışmaz.
    rowChoosing: { paddingRight: d.layout.pad },
    rowSelected: { backgroundColor: colors.surfaceSelected },
    marker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.accent },
    main: { flexGrow: 1, flexShrink: 1, flexBasis: NAME_MIN_WIDTH, minWidth: NAME_MIN_WIDTH, minHeight: d.control.min, paddingVertical: d.space.xs, flexDirection: "row", alignItems: "center", gap: d.space.md },
    box: { width: d.control.icon + 3, height: d.control.icon + 3, borderRadius: 4, borderWidth: 2, borderColor: colors.controlLine, alignItems: "center", justifyContent: "center" },
    boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    boxIcon: { width: d.type.small + 1 },
    texts: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.sm, rowGap: 2 },
    textsStacked: { flexDirection: "column", flexWrap: "nowrap", alignItems: "stretch" },
    line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.sm },
    clock: { minWidth: d.type.body * 3.4, color: colors.text, fontSize: d.type.body, fontWeight: "700", fontVariant: ["tabular-nums"] },
    clockAfter: { color: colors.textSecondary, fontSize: d.type.body, fontVariant: ["tabular-nums"] },
    // `minWidth: 0`: web'de yazı en uzun sözcüğünden dar olamaz, sütunundan taşardı.
    name: { flexShrink: 1, minWidth: 0, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    summary: { flexShrink: 1, minWidth: 0, color: colors.textSecondary, fontSize: d.type.small },
    partsClip: { flexShrink: 1, minWidth: 0, overflow: "hidden" },
    partsLine: { marginLeft: -d.type.small },
    parts: { flexShrink: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap" },
    part: { flexShrink: 1, minWidth: 0, flexDirection: "row" },
    dot: { width: d.type.small, flexShrink: 0, textAlign: "center" },
    noteIcon: { width: d.type.small + 2 },
    end: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", marginLeft: "auto", maxWidth: "100%", columnGap: d.phone ? d.space.xs : d.space.sm },
    /** Dar satırda uzun durum yazısı iki satıra iner; baştan kesilmez, ⋮ düğmesini alt satıra itmez. */
    endCompact: { flexWrap: "nowrap" },
    statusCompact: { flexShrink: 1, minWidth: 0 },
    duration: { color: colors.text, fontSize: d.type.body, textAlign: "right", fontVariant: ["tabular-nums"] },
    status: { minWidth: d.type.small * 9.5, flexShrink: 1, alignItems: "flex-end" },
    moreIcon: { width: d.control.icon },
  });
