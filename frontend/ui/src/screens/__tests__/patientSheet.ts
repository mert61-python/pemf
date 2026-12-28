// Author: mertaygn, cglrgrkn
/** Düzenle · Sil · Seans başlat hastanın SAYFASINDADIR (TG2e): önce listedeki satıra basılır. Web testleri: `patientSheetWeb`. */
import { act, fireEvent, type RenderResult } from "@testing-library/react-native";
import i18n from "i18next";

/** Satırın erişilebilirlik adı profile göre iki biçimde (ev sahibinde "son seanslar" geçmez). */
export async function openPatient(u: Pick<RenderResult, "queryByLabelText" | "getByLabelText">, name: string): Promise<void> {
  const row = u.queryByLabelText(i18n.t("hasta.sayfa.acEtiketi", { name })) ?? u.getByLabelText(i18n.t("hasta.sayfa.acEtiketiSeanssiz", { name }));
  await act(async () => void fireEvent.press(row));
}
