// Author: mertaygn, cglrgrkn
/**
 * Hastalık adının günlük dilde tek satırlık açıklaması (BG47) — yalnız ev sahibinin belirti sonucunda; hekim ekranında ad yeter.
 * Anahtar sunucunun hastalık adıdır (`degerAdi` ile aynı küçük harfli biçim). Tanınmayan ad → "" (satır çizilmez).
 */
import i18n from "i18next";

const ACIKLAMA: Readonly<Record<string, () => string>> = {
  conjunctivitis: () => i18n.t("ai.hastalik.aciklama.konjonktivit"),
  feline_asthma: () => i18n.t("ai.hastalik.aciklama.astim"),
  feline_calicivirus: () => i18n.t("ai.hastalik.aciklama.kalisivirus"),
  feline_chlamydiosis: () => i18n.t("ai.hastalik.aciklama.klamidyoz"),
  feline_herpesvirus: () => i18n.t("ai.hastalik.aciklama.herpesvirus"),
  feline_immunodeficiency_virus: () => i18n.t("ai.hastalik.aciklama.fiv"),
  feline_infectious_peritonitis: () => i18n.t("ai.hastalik.aciklama.fip"),
  feline_leukemia_virus: () => i18n.t("ai.hastalik.aciklama.felv"),
  feline_panleukopenia: () => i18n.t("ai.hastalik.aciklama.panlokopeni"),
  feline_renal_disease: () => i18n.t("ai.hastalik.aciklama.bobrek"),
  fungal_infection: () => i18n.t("ai.hastalik.aciklama.mantar"),
  gastroenteritis: () => i18n.t("ai.hastalik.aciklama.gastroenterit"),
  hyperthyroidism: () => i18n.t("ai.hastalik.aciklama.hipertiroidi"),
  inflammatory_bowel_disease: () => i18n.t("ai.hastalik.aciklama.ibd"),
  intestinal_parasites: () => i18n.t("ai.hastalik.aciklama.parazit"),
  pancreatitis: () => i18n.t("ai.hastalik.aciklama.pankreatit"),
  ringworm: () => i18n.t("ai.hastalik.aciklama.sackiran"),
  upper_respiratory_infection: () => i18n.t("ai.hastalik.aciklama.ustSolunum"),
};

export const hastalikAciklamasi = (ad: string): string => ACIKLAMA[ad.trim().toLowerCase().replace(/[\s-]+/g, "_")]?.() ?? "";
