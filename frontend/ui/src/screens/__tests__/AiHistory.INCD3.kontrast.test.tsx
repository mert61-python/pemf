// Author: mertaygn, cglrgrkn
/**
 * INC-D-3 (K-d3, Y585 · UX-075) — Yapay Zekâ Geçmişi "Analizlerim / Tümü" seçili kip düğmesi beyaz yazıyı #4F8CFF zeminde (3,2 : 1) taşıyordu →
 * yazı ile zemin arasında ≥ 4,5 : 1 (seçili ve seçilmemiş). Tarih biçimi kolu `KP3-AiHistory-kollari.test.tsx` "tarih" testinde (tek biçim).
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ status: "success", items: [] })),
  apiPost: jest.fn(async () => null),
  apiDelete: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));

import React from "react";
import { StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { colors } from "@/theme/tokens";
import { kontrast } from "./hastaEkraniAparati";

it.each([["Benim Analizlerim", "ai-kapsam-mine"], ["Tüm Klinik", "ai-kapsam-all"]])("KRITIK INC-D-3: kapsam sekmesi (%s) okunur", async (label, id) => {
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const text = StyleSheet.flatten(u.getByText(label).props.style) as { color: string };
  const ground = StyleSheet.flatten(u.getByTestId(id).props.style) as { backgroundColor?: string };
  expect(kontrast(text.color, ground.backgroundColor ?? colors.surface)).toBeGreaterThanOrEqual(4.5);
});
