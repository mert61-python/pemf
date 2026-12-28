// Author: mertaygn, cglrgrkn
import i18n from "@/i18n";

/**
 * BG61 — kayıt silme penceresinin ve iletilerinin dili profile göre: araştırmada "örnek", ev sahibinde "hayvan", veterinerde "hasta".
 * Yıkıcı işlem → nötr "kayıt" yazılmaz, neyin silindiği söylenir. "Tümünü Sil" yalnız veterinerdedir (`PatientScreen`), burada yok.
 */
export interface DeletionWording {
  title: string;
  /** `name`: silinen kayıt (sahibiyle, `adVeSahip`) — BG12: neyin silindiği ve geri alınamayacağı yazar. */
  question: (name: string) => string;
  done: string;
  failed: string;
  alreadyDeleted: string;
  selectedTitle: string;
  selectedQuestion: (count: number, note: string) => string;
  doneCount: (count: number) => string;
  donePartly: (n: number, total: number) => string;
}

export function deletionWording({ petOwner, researcher }: { petOwner: boolean; researcher: boolean }): DeletionWording {
  if (researcher) {
    return {
      title: i18n.t("hasta.silArastirma.baslik"), question: (ad) => i18n.t("hasta.silArastirma.govde", { ad }), done: i18n.t("hasta.silArastirma.silindi"),
      failed: i18n.t("hasta.silArastirma.silinemedi"), alreadyDeleted: i18n.t("hasta.silArastirma.zatenSilinmis"),
      selectedTitle: i18n.t("hasta.silArastirma.seciliBaslik"),
      selectedQuestion: (count, not) => i18n.t("hasta.silArastirma.topluGovde", { count, not }),
      doneCount: (count) => i18n.t("hasta.silArastirma.silindiSayi", { count }),
      donePartly: (n, toplam) => i18n.t("hasta.silArastirma.kismenSilindi", { n, toplam }),
    };
  }
  if (petOwner) {
    return {
      title: i18n.t("hasta.silSahip.baslik"), question: (ad) => i18n.t("hasta.silSahip.govde", { ad }), done: i18n.t("hasta.silSahip.silindi"),
      failed: i18n.t("hasta.silSahip.silinemedi"), alreadyDeleted: i18n.t("hasta.silSahip.zatenSilinmis"),
      selectedTitle: i18n.t("hasta.silSahip.seciliBaslik"),
      selectedQuestion: (count, not) => i18n.t("hasta.silSahip.topluGovde", { count, not }),
      doneCount: (count) => i18n.t("hasta.silSahip.silindiSayi", { count }),
      donePartly: (n, toplam) => i18n.t("hasta.silSahip.kismenSilindi", { n, toplam }),
    };
  }
  return {
    title: i18n.t("hasta.sil.baslik"), question: (ad) => i18n.t("hasta.sil.govde", { ad }), done: i18n.t("hasta.sil.silindi"),
    failed: i18n.t("hasta.sil.silinemedi"), alreadyDeleted: i18n.t("hasta.silme.zatenSilinmis"),
    selectedTitle: i18n.t("hasta.sil.seciliBaslik"),
    selectedQuestion: (count, not) => i18n.t("hasta.sil.topluGovde", { count, not }),
    doneCount: (count) => i18n.t("hasta.sil.silindiSayi", { count }),
    donePartly: (n, toplam) => i18n.t("hasta.sil.kismenSilindi", { n, toplam }),
  };
}
