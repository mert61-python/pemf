// Author: mertaygn, cglrgrkn
/**
 * UX-104 (geçmiş kolu) + SHP-14 e (istem 136B G5b-4a):
 *  - UX-104: geçmiş kaydı açılınca "Sonucu paylaş (PDF)" ayrıntının ÜSTÜNDE (962 px kaydırma); hemen altındaki aynı boyda kırmızı
 *    "Bu kaydı sil" artık "⋯ Diğer işlemler"in İÇİNDE — geri alınamaz silme onayı AYNEN (platformConfirm).
 *  - SHP-14 e: eski kayıt özeti "FGS null/10 (Kedi yüzü tespit edilemedi)" → "Kedi yüzü bulunamadı" (etkin dilde); öteki özetler AYNEN.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as unknown);
const mockOnay = jest.fn(async () => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: () => mockOnay(),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "pet_owner", isExpert: false, isResearcher: false }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const kayit = (id: number, ek: Record<string, unknown> = {}) => ({
  id, created_at: "2026-12-21T11:53:00", mode: "pet_owner", module_id: "landmark", module_label: "Ağrı Analizi (FGS)",
  patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", result_summary: `özet-${id}`, ...ek,
});

async function ekran(data: unknown[]) {
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (String(yol).startsWith("/ai/log") ? { status: "success", data } : fb));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiPost.mockClear();
  mockOnay.mockClear();
});

it("KRİTİK SHP-14 e: eski 'FGS null/10 (Kedi yüzü tespit edilemedi)' özeti 'Kedi yüzü bulunamadı' — öteki özet AYNEN", async () => {
  const u = await ekran([
    kayit(1, { result_summary: "FGS null/10 (Kedi yüzü tespit edilemedi)" }),
    kayit(2, { result_summary: "6 kuyu (1 kanser)", module_id: "em_petri", module_label: "Petri" }),
  ]);
  expect(u.queryByText(/null\/10/)).toBeNull();
  expect(u.queryByText(T("ai.sonucOzeti.yuzBulunamadi"))).not.toBeNull();
  expect(u.queryByText("6 kuyu (1 kanser)")).not.toBeNull();
});

it("KRİTİK UX-104: açılan kayıtta paylaş ÜSTTE; 'Bu kaydı sil' '⋯' açılmadan YOK, açılınca onaylı siler", async () => {
  const u = await ekran([kayit(7)]);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: "Ağrı Analizi (FGS)", acik: "" }))); });
  const sil = () => u.queryByLabelText(T("ai.gecmis.kaydiSilEtiketi", { ad: "Ağrı Analizi (FGS)" }));
  expect(u.queryByTestId("ai-paylas-7")).not.toBeNull();
  expect(sil()).toBeNull();
  // paylaş ayrıntının en üstünde; TEL-4 (R243 D:G5b-4b): ev sahibinde teknik ayrıntı satırları (girdi tipi vb.) hiç YOK
  const json = JSON.stringify(u.toJSON());
  expect(json.indexOf("ai-paylas-7")).toBeGreaterThan(-1);
  expect(json.indexOf("Girdi tipi")).toBe(-1);
  const diger = u.getByTestId("ai-diger-7");
  expect(diger.props.accessibilityLabel).toBe(T("ai.sonucKarti.digerIslemler"));
  await act(async () => { fireEvent.press(diger); });
  expect(sil()).not.toBeNull();
  await act(async () => { fireEvent.press(sil()!); });
  expect(mockOnay).toHaveBeenCalledTimes(1);
  expect(mockApiPost).toHaveBeenCalledWith("/ai/log/delete", { id: 7, operator_email: "a@x.com" }, null);
  expect(u.queryByText("özet-7")).toBeNull();
});

it("UX-104: '⋯' ikinci basışta kapanır (sil yine gizli)", async () => {
  const u = await ekran([kayit(8)]);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: "Ağrı Analizi (FGS)", acik: "" }))); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-diger-8")); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-diger-8")); });
  expect(u.queryByLabelText(T("ai.gecmis.kaydiSilEtiketi", { ad: "Ağrı Analizi (FGS)" }))).toBeNull();
});

/** INC-B-48 (6) (Y737): eski kayıtta modül adı yok → ekran okuyucu "undefined kaydını sil" değil, modülün kimliğini okur; silinen O kayıttır. */
it.each([["alan yok", undefined], ["null", null], ["boş", ""]])("KRİTİK: modül adı olmayan kayıtta (%s) paylaş ve sil düğmeleri modül kimliğiyle adlanır", async (_ad, module_label) => {
  const u = await ekran([kayit(9, { module_label })]);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: "landmark", acik: "" }))); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-diger-9")); });
  expect(u.getByTestId("ai-paylas-9").props.accessibilityLabel).toBe("landmark sonucunu paylaş");
  const sil = u.queryByLabelText("landmark kaydını sil");
  expect(sil).not.toBeNull();
  await act(async () => { fireEvent.press(sil!); });
  expect(mockApiPost).toHaveBeenCalledWith("/ai/log/delete", { id: 9, operator_email: "a@x.com" }, null);
});
