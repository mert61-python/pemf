// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — TEL-4 + UX-056 (koordinatör, gerçek telefon 22-12; LİSTE UX-056): ev sahibi AI geçmiş ayrıntısında ham alan adı
 * ("fgs_bantlari · 8 alan"), çift olumsuz satır ("Nokta görünürlüğü doğrulanmadı: Evet") ve hekim düğmeleri (Onayla / Reddet / Düzelt)
 * görüyordu. Ev sahibinde YALNIZ sade sonuç + tarih + [Veterinere gönder]; hekim değerlendirmesi ve teknik ayrıntı klinik profilinde AYNEN.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
let mockKip = { userMode: "pet_owner", isExpert: false, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { AiReviewControls } from "@/components/domain/AiReviewControls";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const KAYIT = {
  id: 9, created_at: "2026-12-21T11:53:00", mode: "pet_owner", module_id: "landmark", module_label: "Ağrı Analizi (FGS)",
  patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", confidence: 0.82, result_summary: "Belirgin ağrı işareti yok",
  result_detail: { fgs_bantlari: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 }, nokta_gorunurlugu_dogrulanmadi: true, puan: 1 },
  review_history_count: 0,
};
async function acik(kip: typeof mockKip, kayit: typeof KAYIT = KAYIT) {
  mockKip = kip;
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (String(yol).startsWith("/ai/log") ? { status: "success", data: [kayit] } : fb));
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.gecmis.kayitEtiketi", { ad: kip.userMode === "pet_owner" ? "Ağrı puanı" : "Ağrı Analizi (FGS)", acik: "" }))); });
  return u;
}

describe("TEL-4 / UX-056 — ev sahibinde sade AI geçmiş ayrıntısı", () => {
  it("KRİTİK: ev sahibinde hekim düğmeleri, ham alanlar, girdi / güven satırları YOK; sade sonuç + tarih + 'Veterinere gönder' VAR", async () => {
    const u = await acik({ userMode: "pet_owner", isExpert: false, isResearcher: false });
    expect(u.UNSAFE_queryAllByType(AiReviewControls)).toHaveLength(0);
    const json = JSON.stringify(u.toJSON());
    expect(json).not.toMatch(/fgs_bantlari|fgs bantlari/i);
    expect(u.queryByText(T("ai.gecmis.girdi"))).toBeNull();
    expect(u.queryByText("%82")).toBeNull();
    expect(u.queryByTestId("ai-olcumler-9")).toBeNull();
    expect(u.queryByText(T("ai.ckd.secenek.evet"))).toBeNull(); // çift olumsuz "… doğrulanmadı: Evet" satırı yok
    expect(u.queryByText(T("ai.gecmis.ekDetayYok"))).toBeNull();
    expect(u.queryByText("Belirgin ağrı işareti yok")).not.toBeNull();
    expect(u.queryAllByText(/21\.12\.2026 11:53/).length).toBeGreaterThan(0);
    const gonder = u.getByTestId("ai-paylas-9");
    expect(u.queryByText(T("ai.hayvanSahibi.veterinereGonder"))).not.toBeNull();
    expect(gonder.props.accessibilityLabel).toBe(T("ai.gecmis.paylasEtiketi", { ad: "Ağrı puanı" }));
  });

  it("KARŞIT: veterinerde hekim değerlendirmesi ve teknik ayrıntı AYNEN; paylaş düğmesinin adı AYNEN", async () => {
    const u = await acik({ userMode: "veterinarian", isExpert: true, isResearcher: false });
    expect(u.UNSAFE_queryAllByType(AiReviewControls)).toHaveLength(1);
    expect(u.queryByText("%82")).not.toBeNull();
    expect(u.queryByTestId("ai-olcumler-9")).not.toBeNull();
    expect(u.queryByText(T("ai.gecmis.paylas"))).not.toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.veterinereGonder"))).toBeNull();
    // UX-104 (INC-D-70 TD-6): paylaş ayrıntının ÜSTÜNDE — teknik satırlardan ve hekim değerlendirmesinden önce (962 px kaydırma kusuru)
    const json = JSON.stringify(u.toJSON());
    const [paylas, guven, onayla] = ["ai-paylas-9", "%82", T("ai.pro.degerlendirme.onaylaEtiket")].map((x) => json.indexOf(x));
    expect(paylas).toBeGreaterThan(-1);
    expect(guven).toBeGreaterThan(paylas);
    expect(onayla).toBeGreaterThan(paylas);
  });

  it.each([[0.82, "%82"], [0.004, "%1'in altında"], [0, "%0"]])("KRİTİK H4-2.3: güven %p → %p (%%1'in altı '%%0' diye yazılmaz)", async (confidence, line) => {
    const u = await acik({ userMode: "veterinarian", isExpert: true, isResearcher: false }, { ...KAYIT, confidence });
    expect([u.queryByText(T("ai.pro.metrik.guven")), u.queryByText(line)]).not.toContain(null);
  });
});
