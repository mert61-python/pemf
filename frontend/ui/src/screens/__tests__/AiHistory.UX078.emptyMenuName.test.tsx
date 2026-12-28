// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — UX-078 kolu (A:G5-K K5 → D:G5b-4b; R4a2-TD-4 / B-G5-AI2 PL-1): boş AI geçmişi "Akıllı Teşhis'ten bir analiz çalıştırın"
 * diyordu — menüde o ad YOK (UX-078 / UX-072: veteriner "Yapay zekâ", araştırma "Analizler", ev sahibi "Kedim"). İleti profilin menüsündeki
 * GERÇEK adı söyler (AppShell `ai` öğesinin etiketiyle aynı anahtarlar).
 */
const mockApiGet = jest.fn(async () => ({ status: "success", data: [] }));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => (mockApiGet as (...x: unknown[]) => Promise<unknown>)(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
let mockKip = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));

import { act, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

describe("UX-078 — boş AI geçmişi menüdeki gerçek adı söyler", () => {
  it.each([
    ["veterinarian", { userMode: "veterinarian", isExpert: true, isResearcher: false }, "kabuk.menu.yapayZeka"],
    ["researcher", { userMode: "researcher", isExpert: false, isResearcher: true }, "kabuk.menu.analizler"],
    ["pet_owner", { userMode: "pet_owner", isExpert: false, isResearcher: false }, "kabuk.menu.kedim"],
  ])("KRİTİK %s: ileti profilin menü adını taşır, 'Akıllı Teşhis' DEMEZ", async (_ad, kip, menu) => {
    mockKip = kip;
    const u = render(<AiHistoryScreen />);
    await act(async () => {});
    const beklenen = T("ai.gecmis.kayitYok", { ekran: T(menu) });
    expect(u.queryByText(beklenen)).not.toBeNull();
    expect(beklenen).toContain(T(menu));
    expect(beklenen).not.toMatch(/Akıllı Teşhis|Smart Diagnosis/);
  });
});
