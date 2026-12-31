// Author: mertaygn, cglrgrkn
/**
 * Ayarlar'ın «Modüllerim» bölümü (2.4.5 · Y839): klinik, rol ve sekiz modülün durumu. Açık modülde bitiş günü, kapalı modülde nedeni ve ne
 * yapılacağı yazar; cümle kilitli düğmelerdekiyle aynı işlevden gelir (`lockText`). Yalnız sunucuda kilit açıkken vardır.
 */
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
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
          <View style={s.footer}>
            {freshness ? <Text style={s.quiet} testID="moduller-zaman">{freshness}</Text> : null}
            <Button variant="secondary" icon={<RefreshCw />} label={t("ayarlar.moduller.yenile")} loading={loading} onPress={() => void refresh()} testID="moduller-yenile" />
          </View>
        )}
      >
        {view ? <Holder view={view} /> : failed ? <Notice tone="warn" text={t("module.lock.unknown")} testID="moduller-okunamadi" /> : null}
      </Panel>
      {view ? <ModuleRows view={view} /> : failed ? null : <Panel flush><ListSkeleton rows={MODULE_IDS.length} label={t("ayarlar.moduller.okunuyor")} testID="moduller-bekleniyor" /></Panel>}
    </>
  );
}

/** Hakların kime ait olduğu. Kliniği olmayan ya da girişi tanınmayan kişide ne yapacağı yazar. */
function Holder({ view }: { view: AccessInfo }) {
  const { t } = useTranslation();
  const { clinic, role, signedIn, source } = view;
  if (!signedIn) return <Notice tone="warn" text={t("module.lock.signIn")} />;
  if (source === "none") return <Notice tone="warn" text={t("module.lock.unknown")} />;
  if (!clinic) return <Notice text={t("module.lock.noClinic")} />;
  return (
    <>
      <List>
        <ValueRow label={t("ayarlar.moduller.klinik")} value={clinic.name} />
        {role ? <ValueRow label={t("ayarlar.moduller.rol")} value={roleName(t, role)} /> : null}
      </List>
      {clinic.active ? null : <Notice tone="warn" text={t("module.lock.clinicInactive")} />}
    </>
  );
}

function ModuleRows({ view }: { view: AccessInfo }) {
  const { t } = useTranslation();
  const lines = (id: (typeof MODULE_IDS)[number]): { open: boolean; text: string } => {
    const lock = lockReason({ module: id }, view);
    if (lock) return { open: false, text: lockText(t, lock, view) };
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
              key={id} title={moduleName(t, id)} subtitle={text} locked={!open} testID={`modul-${id}`}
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
    footer: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: d.space.md },
    quiet: { flexShrink: 1, marginRight: "auto", color: colors.textSecondary, fontSize: d.type.small },
  });
