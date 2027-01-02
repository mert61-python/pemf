// Author: mertaygn, cglrgrkn
/**
 * useSignOut — "Çıkış Yap"ın TEK yolu: kabuk menüleri, Ayarlar ve profil seçme ekranı aynı soruyu sorar (2.4.5 #50: profil ekranındaki
 * düğme sormadan çıkıyordu; kazara dokunuş e-posta ile şifreyi yeniden yazmak demek).
 *  1) HASTA GÜVENLİĞİ: bobinler çalışıyorsa önce onay + durdurma (`useTeardownGuard`); durdurma teyit edilemezse çıkış İPTAL.
 *  2) Boştayken de onay. CH1 · Y151: etiket gerçeği söyler — bu cihazda açık TÜM e-posta hesaplarından çıkılır.
 *  3) Onaydan çıkış bitene dek «Çıkılıyor…» yazar (bilgisayara ulaşılamıyorken ekran saniyelerce bir şey söylemiyordu).
 */
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { closeToast, emitToast } from "@/services/toastBridge";

export function useSignOut(): () => Promise<void> {
  const { t } = useTranslation();
  const { logout, hesaplar } = useAuth();
  const guardTeardown = useTeardownGuard();
  // Açık hesap listesi yoksa tek hesap sayılır.
  const hesapSayisi = hesaplar?.length ?? 1;
  return async () => {
    const cikiliyor = t("kabuk.cikis.cikiliyor");
    const onConfirmed = () => void emitToast(cikiliyor);
    try {
      const ok = await guardTeardown(t("kabuk.cikis.eylemAdi"), {
        confirmWhenIdle: hesapSayisi > 1
          ? { title: t("kabuk.cikis.tumHesaplar"), body: t("kabuk.cikis.tumHesaplarGovde", { hesapSayisi }), confirmLabel: t("kabuk.cikis.tumunden"), onConfirmed }
          : { title: t("kabuk.cikis.baslik"), body: t("kabuk.cikis.govde"), confirmLabel: t("kabuk.cikis.etiket"), onConfirmed },
      });
      if (!ok) return;
      onConfirmed(); // soru saniyeler sürmüş olabilir: yazının süresi çıkış için baştan başlar
      await logout();
    } finally {
      closeToast(cikiliyor);
    }
  };
}
