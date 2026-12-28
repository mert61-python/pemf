// Author: mertaygn, cglrgrkn
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { useLiveData } from "@/context/LiveDataContext";
import { platformConfirm } from "@/services/apiClient";

/** Bildirimler başlığındaki düğmeler: okundu say ve temizle; yapacak iş yoksa çizilmez. */
export function NotificationActions() {
  const { t } = useTranslation();
  const { snapshot, unreadCount, markAllRead, clearNotifications } = useLiveData();
  // "Temizle" bütün bildirim geçmişini geri dönülmez siler → önce sorulur.
  const clear = async () => {
    if (await platformConfirm(t("kabuk.bildirim.temizleBaslik"), t("kabuk.bildirim.temizleGovde"), t("ortak.temizle"), { tehlikeli: true })) {
      clearNotifications();
    }
  };
  return (
    <>
      {unreadCount > 0 ? <Button variant="link" size="sm" label={t("kabuk.bildirim.okunduIsaretle")} onPress={markAllRead} /> : null}
      {(snapshot.notifications ?? []).length > 0 ? <Button variant="link" size="sm" label={t("ortak.temizle")} onPress={clear} /> : null}
    </>
  );
}
