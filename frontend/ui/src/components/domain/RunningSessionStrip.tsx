// Author: mertaygn, cglrgrkn
/**
 * BG16 — profil seçme ekranında süren seans: sayfa yenilenince profil yeniden sorulur (profil bilerek hatırlanmaz), ama seans sürmektedir.
 * Şerit hastayı ve kalan süreyi yazar; durdurma aynı ekrandaki yüzen ACİL DURDUR'dadır. Kaynak GERÇEK canlı durum (tanıtımın örneği değil).
 * Canlı veri eskiyse / kart bağlı değilse "sürüyor" denmez ve süre yazılmaz (Seans ekranındaki satırla aynı kural).
 */
import { type ReactNode, useEffect, useState } from "react";
import { Radio } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { Notice } from "@/components/ui/Notice";
import { useLiveData } from "@/context/LiveDataContext";
import { inResearchProfile } from "@/services/activeProfile";
import { gecenSn } from "@/services/twinBridge";
import { liveSessionPatient } from "@/utils/liveSession";
import { adVeSahip } from "@/utils/patientIdentity";
import { sessionUnverified } from "@/utils/sessionFreshness";

const TICK_MS = 5000;

export function RunningSessionStrip({ children = null }: {
  /** Süren seans yokken aynı yerde duran satır. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { snapshot, gercekSnapshot, wsConnected, telemetryStale, haveRealData } = useLiveData();
  const live = gercekSnapshot ?? snapshot;
  const session = live.activeTreatment;
  const running = session?.isActive === true;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => tick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, [running]);
  if (!running) return <>{children}</>;

  const stale = telemetryStale || !wsConnected || sessionUnverified(live, haveRealData);
  // Bağlantı yokken ad da eskidir (o arada başka hayvanın seansı başlamış olabilir) → yazılmaz.
  const patient = liveSessionPatient(live);
  const name = wsConnected ? adVeSahip(patient.name, patient.owner, null) : "";
  const sessionTitle = stale
    ? (name ? t("kontrol.ekran.seansSuruyorBayat", { ad: name }) : t("kontrol.ekran.seansSuruyorBayatAdsiz"))
    : (name ? t("kontrol.ekran.seansSuruyor", { ad: name }) : t("kontrol.ekran.seansSuruyorAdsiz"));
  const experimentTitle = stale
    ? (name ? t("kontrol.ekran.seansSuruyorBayatArastirma", { ad: name }) : t("kontrol.ekran.seansSuruyorBayatAdsizArastirma"))
    : (name ? t("kontrol.ekran.seansSuruyorArastirma", { ad: name }) : t("kontrol.ekran.seansSuruyorAdsizArastirma"));
  const elapsed = stale || !(session.durationSec > 0) ? null : gecenSn(session, Date.now() / 1000);
  const remaining = elapsed === null ? "" : `${t("giris.hosGeldin.seansKalan", { dk: Math.ceil((session.durationSec - elapsed) / 60) })} · `;
  return (
    <Notice
      tone={stale ? "warn" : "info"}
      icon={stale ? undefined : <Radio />}
      title={inResearchProfile() ? experimentTitle : sessionTitle}
      text={`${remaining}${t("giris.hosGeldin.seansaDon")}`}
      live="polite"
      testID="karsilama-seans-suruyor"
    />
  );
}
