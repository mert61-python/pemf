// Author: mertaygn, cglrgrkn
/**
 * "Eşleştirme kodunu yenile" — LE1 S-LE.3 (sahip 28-11): eski kod hemen geçersiz olur, eşleşmiş telefonlar etkilenmez. Yalnız cihazın kendi
 * ekranında çizilir; sunucu da yalnız oradan kabul eder. Kodun yazdığı panelde durur (tasarım s. 66).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { apiPost, platformConfirm } from "@/services/apiClient";
import { tanitimGecidiAcik } from "@/services/tanitimGecidi";

export function PairingCodeRenewButton({ onRenewed }: { onRenewed: (code: string) => void }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const renew = async () => {
    // DA-39: tanıtımda istek gönderilmez — "yenilenemedi" değil gerçek neden söylenir.
    if (tanitimGecidiAcik()) {
      showToast(t("ogretici.gecit.yapilmaz"), "info");
      return;
    }
    if (!(await platformConfirm(t("ayarlar.eslesmisCihazlar.koduYenileBaslik"), t("ayarlar.eslesmisCihazlar.koduYenileGovde")))) return;
    setBusy(true);
    const r = await apiPost<{ kod?: string } | null>("/auth/eslestirme-kodu/yenile", {}, null, { silent: true });
    setBusy(false);
    if (r?.kod) {
      onRenewed(r.kod);
      showToast(t("ayarlar.eslesmisCihazlar.koduYenilendi", { kod: r.kod }), "success");
    } else {
      showToast(t("ayarlar.eslesmisCihazlar.koduYenilenemedi"), "error");
    }
  };

  return <Button variant="secondary" icon={<RefreshCw />} label={t("ayarlar.eslesmisCihazlar.koduYenile")} onPress={() => void renew()} disabled={busy} testID="eslesme-kodu-yenile" />;
}
