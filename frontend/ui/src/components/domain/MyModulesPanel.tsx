// Author: mertaygn, cglrgrkn
/**
 * Ayarlar'ın «Modüllerim» bölümü (2.4.5 · Y839): klinik, rol ve sekiz modülün durumu. Açık modülde bitiş günü, kapalı modülde nedeni ve ne
 * yapılacağı yazar; cümle kilitli düğmelerdekiyle aynı işlevden gelir (`lockText`). Yalnız sunucuda kilit açıkken vardır.
 */
import { useEffect } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { CircleCheck, RefreshCw } from "lucide-react-native";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { List, ListRow, ListSkeleton } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { ValueRow } from "@/components/ui/ValueRow";
import { MODULE_IDS, MODULE_OF_PART, moduleName, partName, roleName } from "@/config/moduleCatalog";
import { useAccess } from "@/context/AccessContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { AccessInfo } from "@/services/accessInfo";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors } from "@/theme/tokens";
import { tarihMetni, tarihSaatMetni } from "@/utils/dateFormat";
import { lockReason, lockText } from "@/utils/lockReason";
import { dayAfter, today } from "@/utils/dayMath";

export function MyModulesPanel() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const s = useDesignStyles(createStyles);
  const { view, failed, loading, refresh } = useAccess();
  useEffect(() => { void refresh(); }, [refresh]); // bölüm açılınca internetteki güncel hâli
  const asOf = view?.asOf ? tarihSaatMetni(view.asOf) : "";
  const freshness = !view ? null
    : failed ? t("ayarlar.moduller.yenilenemedi", { zaman: asOf })
      : view.source === "file" ? t("ayarlar.moduller.cevrimdisi", { zaman: asOf })
        : asOf ? t("ayarlar.moduller.okundu", { zaman: asOf }) : null;
  return (
    <>
      <Panel
        title={phone ? undefined : t("ayarlar.bolum.moduller")} testID="modullerim"
        footer={(
          <>
            {freshness ? <Text style={s.quiet} testID="moduller-zaman">{freshness}</Text> : null}
            <Button variant="secondary" icon={<RefreshCw />} label={t("ayarlar.moduller.yenile")} loading={loading} onPress={() => void refresh()} testID="moduller-yenile" />
          </>
        )}
      >
        {view ? <Holder view={view} /> : failed ? <Notice tone="warn" text={t("module.lock.unknown")} testID="moduller-okunamadi" /> : null}
      </Panel>
      {view ? <ModuleRows view={view} /> : failed ? null : <Panel flush><ListSkeleton rows={MODULE_IDS.length} label={t("ayarlar.moduller.okunuyor")} testID="moduller-bekleniyor" /></Panel>}
    </>
  );
}

/** Bütün modülleri birden kapatan neden: üstte BİR kez yazar, satırlarda yinelenmez. */
function commonReason(t: TFunction, { clinic, signedIn, source }: AccessInfo): string | null {
  if (!signedIn) return t("module.lock.signIn");
  if (source === "none") return t("module.lock.unknown");
  if (!clinic) return t("module.lock.noClinic");
  return clinic.active ? null : t("module.lock.clinicInactive");
}

/** Hakların kime ait olduğu; kliniği olmayan ya da girişi tanınmayan kişide ne yapacağı. */
function Holder({ view }: { view: AccessInfo }) {
  const { t } = useTranslation();
  const { clinic, role } = view;
  const reason = commonReason(t, view);
  return (
    <>
      {clinic ? (
        <List>
          <ValueRow label={t("ayarlar.moduller.klinik")} value={clinic.name} />
          {role ? <ValueRow label={t("ayarlar.moduller.rol")} value={roleName(t, role)} /> : null}
        </List>
      ) : null}
      {reason ? <Notice tone="warn" text={reason} testID="moduller-ortak-neden" /> : null}
    </>
  );
}

function ModuleRows({ view }: { view: AccessInfo }) {
  const { t } = useTranslation();
  const large = useWindowDimensions().fontScale > 1.3; // büyük yazıda rozet alt satıra iner, yoksa modülün adı ortadan bölünür
  const common = commonReason(t, view);
  const lines = (id: (typeof MODULE_IDS)[number]): { open: boolean; text?: string } => {
    const lock = lockReason({ module: id }, view);
    if (lock) {
      const text = lockText(t, lock, view);
      return { open: false, text: text === common ? undefined : text };
    }
    const until = view.modules.find((m) => m.code === id)?.until;
    const term = !until ? t("ayarlar.moduller.suresiz")
      : until >= today() ? t("ayarlar.moduller.bitis", { tarih: tarihMetni(until) })
        : graceText(t, view, until);
    const closed = Object.keys(view.partLocks).filter((part) => MODULE_OF_PART[part] === id).map((part) => partName(t, part));
    return { open: true, text: closed.length ? `${term}\n${t("ayarlar.moduller.kapaliAnalizler", { adlar: closed.join(", ") })}` : term };
  };
  return (
    <Panel flush testID="moduller-liste">
      <List>
        {MODULE_IDS.map((id) => {
          const { open, text } = lines(id);
          return (
            <ListRow
              key={id} title={moduleName(t, id)} subtitle={text} locked={!open} longTitle={large} testID={`modul-${id}`}
              meta={<Badge tone={open ? "good" : "neutral"} icon={open ? <CircleCheck /> : undefined} label={open ? t("ayarlar.deger.acik") : t("ayarlar.deger.kapali")} />}
            />
          );
        })}
      </List>
    </Panel>
  );
}

/** Bitiş günü geçti ama ek süre sürüyor: modül açıktır, ne zaman kapanacağı ve kime yazılacağı söylenir. */
function graceText(t: TFunction, view: AccessInfo, until: string): string {
  const days = { tarih: tarihMetni(until), son: tarihMetni(dayAfter(until, view.graceDays)) };
  return view.role === "clinic_admin" ? t("ayarlar.moduller.ekSureYonetici", days) : t("ayarlar.moduller.ekSure", days);
}

/** Listenin satırındaki kısa değer: "5 açık, 3 kapalı". */
export function useModuleCount(): string | undefined {
  const { t } = useTranslation();
  const { view } = useAccess();
  if (!view) return undefined;
  const closed = MODULE_IDS.filter((id) => lockReason({ module: id }, view)).length;
  return t("ayarlar.moduller.ozet", { acik: MODULE_IDS.length - closed, kapali: closed });
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // Uzun cümle düğmenin yanına sığmazsa düğme alt satıra iner.
    quiet: { ...fillWrapRow(160), color: colors.textSecondary, fontSize: d.type.small },
  });
