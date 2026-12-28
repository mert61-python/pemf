// Author: mertaygn, cglrgrkn
/** AI Pro'nun adım çizgisi: Hedef › Hazırlık › Öneri › Seans. */
import { useTranslation } from "react-i18next";
import { StepBar } from "@/components/ui/StepBar";

export type AiProStep = 1 | 2 | 3 | 4;

export function AiProSteps({ current }: { current: AiProStep }) {
  const { t } = useTranslation();
  const names = [t("ai.pro.adim.hedef"), t("ai.pro.adim.hazirlik"), t("ai.pro.adim.oneri"), t("ai.pro.adim.seans")];
  return (
    <StepBar names={names} current={current} label={t("ai.pro.adim.etiket", { sira: current, toplam: names.length, ad: names[current - 1] })} testID="ai-pro-adimlar" />
  );
}
