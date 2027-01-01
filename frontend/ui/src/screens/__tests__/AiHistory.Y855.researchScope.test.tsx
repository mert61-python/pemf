// Author: mertaygn, cglrgrkn
/** Y855 (göz R2-18): cihaz ekranında «hepsi»ni silerken onay araştırmacıya da «Kliniğin TÜM yapay zekâ analiz geçmişi» diyordu. Araştırmada «Bu cihazdaki»,
 *  veterinerde metin AYNEN; düğmenin yanındaki ipucu ile onay aynı kapsamı söyler (TR + EN). */
const mockConfirm = jest.fn(async (..._a: unknown[]) => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string, fallback: unknown) => (path.startsWith("/ai/log") ? { status: "success", data: [{
    id: 9, created_at: "2026-12-21T11:53:00", mode: "researcher", module_id: "landmark", module_label: "FGS", patient_name: "Petri 1",
    operator_email: "a@x.com", input_type: "image", confidence: 0.8, result_summary: "x", result_detail: {}, review_history_count: 0,
  }] } : fallback)),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [{ email: "a@x.com" }] }) }));
let mockMode = "researcher";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import en from "@/i18n/en/ai.json";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

it.each([
  ["researcher", "Bu cihazdaki TÜM yapay zekâ analiz geçmişi"],
  ["veterinarian", "Kliniğin TÜM yapay zekâ analiz geçmişi"],
])("KRİTİK (%s): hepsini silme onayı «%s» der, ipucu da", async (mode, scope) => {
  mockMode = mode;
  mockConfirm.mockClear();
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const all = profilSozlugu({ researcher: mode === "researcher" }).tumKapsamKucuk;
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: all }))); });
  const select = u.queryByTestId("ai-secim-kipi");
  if (select) await act(async () => { fireEvent.press(select); });
  expect(u.getByText(new RegExp(scope))).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("ai-gecmisi-sil")); });
  expect(String(mockConfirm.mock.calls[0][1])).toContain(scope);
});

it("İngilizcesi de profile göre", () => {
  const { klinik, klinikArastirma } = en.gecmis.kapsam;
  expect([klinikArastirma, klinikArastirma === klinik]).toEqual(["ALL AI analysis history on this device", false]);
});
