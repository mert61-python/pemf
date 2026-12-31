// Author: mertaygn, cglrgrkn
/**
 * Tek bir analizin kilidi (2.4.5 · Y839). Kapalı analizde yeni iş başlatılamaz; geçmiş, sonuçlar ve PDF açık kalır. Başlatan düğmeler
 * (`useAnalysisLock`) kilidi buradan okur; durduran düğme ve süren değerlendirme okumaz.
 */
import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react-native";
import { Notice } from "@/components/ui/Notice";
import { useLock, type LockedItem } from "@/hooks/useLock";

const AnalysisLockContext = createContext<LockedItem | null>(null);

/** Açık analizin kilidi; kilit yoksa `null`. */
export const useAnalysisLock = (): LockedItem | null => useContext(AnalysisLockContext);

/** Analizin ekranı: kilitliyse en üstte neden, altında aynı ekran. Kilit sonradan gelirse ekran yeniden kurulmaz (seçilen görüntü durur). */
export function AnalysisPart({ part, children }: { part: string; children: ReactNode }) {
  const { t } = useTranslation();
  const locked = useLock()({ part, permission: "analysis.run" });
  return (
    <AnalysisLockContext.Provider value={locked}>
      {locked ? <Notice icon={<Lock />} title={t("module.lock.readOnly")} text={locked.text} testID="analiz-salt-okunur" /> : null}
      {children}
    </AnalysisLockContext.Provider>
  );
}
