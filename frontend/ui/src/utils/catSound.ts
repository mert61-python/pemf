// Author: mertaygn, cglrgrkn
/** Kedi sesinin sınıfı → günlük dilde adı ve tek cümlelik yorumu. Sonuç kartı ve geçmiş aynı tablodan okur; tanınmayan sınıfta null. */
import i18n from "i18next";

const ADVICE: Readonly<Record<string, () => { title: string; text: string }>> = {
  Happy: () => ({ title: i18n.t("ai.ses.oneri.mutlu.baslik"), text: i18n.t("ai.ses.oneri.mutlu.metin") }),
  Resting: () => ({ title: i18n.t("ai.ses.oneri.sakin.baslik"), text: i18n.t("ai.ses.oneri.sakin.metin") }),
  MotherCall: () => ({ title: i18n.t("ai.ses.oneri.anneCagrisi.baslik"), text: i18n.t("ai.ses.oneri.anneCagrisi.metin") }),
  Mating: () => ({ title: i18n.t("ai.ses.oneri.ciftlesme.baslik"), text: i18n.t("ai.ses.oneri.ciftlesme.metin") }),
  HuntingMind: () => ({ title: i18n.t("ai.ses.oneri.avOyun.baslik"), text: i18n.t("ai.ses.oneri.avOyun.metin") }),
  Warning: () => ({ title: i18n.t("ai.ses.oneri.uyari.baslik"), text: i18n.t("ai.ses.oneri.uyari.metin") }),
  Defence: () => ({ title: i18n.t("ai.ses.oneri.savunma.baslik"), text: i18n.t("ai.ses.oneri.savunma.metin") }),
  Angry: () => ({ title: i18n.t("ai.ses.oneri.kizgin.baslik"), text: i18n.t("ai.ses.oneri.kizgin.metin") }),
  Fighting: () => ({ title: i18n.t("ai.ses.oneri.kavga.baslik"), text: i18n.t("ai.ses.oneri.kavga.metin") }),
  Paining: () => ({ title: i18n.t("ai.ses.oneri.agri.baslik"), text: i18n.t("ai.ses.oneri.agri.metin") }),
};

export const catSoundAdvice = (soundClass: unknown): { title: string; text: string } | null => ADVICE[String(soundClass)]?.() ?? null;
