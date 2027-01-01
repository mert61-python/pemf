/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** 2.4.5 göz turu 3 (P3-10): aynı kişi seansta adıyla, yapay zekâ analizinde e-postasıyla yazıyordu. Cihaza kaydolmamış kişinin kendi kaydında hesabındaki ad yazar. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(), authHeaders: () => ({}),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
let mockProfile: object | undefined;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "A@x.com", profile: mockProfile } }) }));
let mockOperators: object[] = [];
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: mockOperators }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: jest.fn() }));

import React from "react";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { ekranEni, Sahne } from "../../context/__tests__/operatorRig";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(() => s.sok());
async function detail(email: string) {
  const row = { id: 4, created_at: "2026-12-26T17:10:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Mia",
    operator_email: email, input_type: "image", result_summary: "x", result_detail: {}, confidence: null, review_status: "" };
  mockApiGet.mockImplementation(async (path: string, fallback: unknown) => (path.startsWith("/ai/log?") ? { status: "success", data: [row] } : fallback));
  ekranEni(1280, 800);
  await s.ciz(<AiHistoryScreen />);
  await s.bosalt(5);
  if (email === "b@x.com") { await s.testIdTikla("ai-kapsam-all"); await s.testIdTikla("ai-satir-4"); }
  return document.querySelector('[data-testid="ai-ayrinti-4"]')?.textContent ?? "";
}

it.each([
  ["hesaptaki tam ad", { full_name: "Dr. Deneme Bir" }, [], "a@x.com", "Dr. Deneme Bir"],
  ["ad ve soyad ayrı", { first_name: "Deneme", last_name: "Bir" }, [], "a@x.com", "Deneme Bir"],
  ["cihazda kayıtlı ad önce gelir", { full_name: "Hesap Adı" }, [{ email: "a@x.com", display_name: "Cihaz Adı" }], "a@x.com", "Cihaz Adı"],
  ["hesapta ad yok", undefined, [], "a@x.com", "a@x.com"],
  ["KARŞIT: başkasının kaydına kendi adı yazılmaz", { full_name: "Dr. Deneme Bir" }, [], "b@x.com", "b@x.com"],
  ["KARŞIT: sahipsiz kayıtta ad uydurulmaz", { full_name: "Dr. Deneme Bir" }, [], "", ""],
] as const)("KRİTİK (%s)", async (_ad, profile, operators, email, shown) => {
  mockProfile = profile; mockOperators = [...operators];
  const text = await detail(email);
  expect(text).toContain("Mia");
  expect(text).toContain(shown);
  if (shown !== "Dr. Deneme Bir") expect(text).not.toContain("Dr. Deneme Bir");
});
