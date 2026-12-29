// Author: mertaygn, cglrgrkn
/**
 * UpgradeModal — gated bir özelliğe (real-time / research / üst-plan) dokununca gösterilen
 * BİLGİLENDİRİCİ modal. A1 + Apple 3.1.1: uygulama İÇİNDE satın-alma linki/CTA YOK — yalnız
 * "bu özellik X plan gerektirir, hesabınızdan yönetebilirsiniz" der. Satış web'de.
 */
import type { ReactNode } from "react";
import { StyleSheet, Text } from "react-native";
import { FlaskConical, Sparkles, Zap } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useEntitlement } from "@/context/EntitlementContext";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { tierEtiketi } from "@/config/entitlement";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

export type UpgradeFeature = "realtime" | "research" | "tier";

const kopya = (t: TFunction): Record<UpgradeFeature, { title: string; desc: string; icon: ReactNode }> => ({
  realtime: {
    title: t("kabuk.planModal.gercekZamanli.baslik"),
    desc: t("kabuk.planModal.gercekZamanli.aciklama"),
    icon: <Zap />,
  },
  research: {
    title: t("kabuk.mod.arastirma"),
    desc: t("kabuk.planModal.arastirma.aciklama"),
    icon: <FlaskConical />,
  },
  tier: {
    title: t("kabuk.planModal.ustPlan"),
    desc: t("kabuk.planModal.otomatikAcilir"),
    icon: <Sparkles />,
  },
});

export function UpgradeModal({
  visible,
  onClose,
  feature = "tier",
}: {
  visible: boolean;
  onClose: () => void;
  feature?: UpgradeFeature;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { tier } = useEntitlement();
  const { title, desc, icon } = kopya(t)[feature];
  const cizilir = useCloseDialogOnDrive(visible, onClose); // DA-35 (K-d53)

  return (
    // Ortak kart: kısa ekranda gövde kayar, "Anladım" gövdenin dışında sabit kalır; perdeye dokununca da kapanır.
    <ScrollableModalCard
      visible={cizilir}
      onRequestClose={onClose}
      onBackdropPress={onClose}
      onClose={onClose}
      title={title}
      icon={icon}
      testID="upgrade-modal"
      accessibilityLabel={t("kabuk.planModal.bilgiEtiketi")}
      footer={<ModalActions><Button label={t("kabuk.planModal.anladim")} onPress={onClose} /></ModalActions>}
    >
      <Text style={s.text}>{desc}</Text>
      <ValueRow label={t("kabuk.planModal.mevcutPlan")} value={tierEtiketi(tier)} />
      {/* A1 / Apple 3.1.1 uyumu: satın-alma linki/CTA YOK. */}
      <Text style={s.note}>{t("kabuk.planModal.abonelikYonet")}</Text>
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    text: { color: colors.text, fontSize: d.type.body },
    note: { color: colors.textSecondary, fontSize: d.type.small },
  });
