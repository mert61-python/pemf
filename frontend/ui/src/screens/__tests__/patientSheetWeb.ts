// Author: mertaygn, cglrgrkn
/** `patientSheet`in web karşılığı. Ayrı dosya: testing-library'nin kendi temizliği sahte saatli web testlerini 20 sn bekletiyor. */
import i18n from "i18next";
import type { Sahne } from "../../context/__tests__/operatorAparati";

export async function openPatientWeb(s: Sahne, name: string | undefined): Promise<void> {
  const clinic = i18n.t("hasta.sayfa.acEtiketi", { name });
  await s.tikla(s.varMi(clinic) ? clinic : i18n.t("hasta.sayfa.acEtiketiSeanssiz", { name }));
}
