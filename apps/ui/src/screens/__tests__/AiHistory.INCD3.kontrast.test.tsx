// Author: mertaygn, cglrgrkn
/**
 * INC-D-3 (K-d3, Y585 · UX-075) — Yapay Zekâ Geçmişi "Analizlerim / Tümü" seçili kip düğmesi beyaz yazıyı #4F8CFF zeminde (3,2 : 1) taşıyordu →
 * UX-075 koyu birincil (`primaryStrong`, ≥ 5,4 : 1). Tarih biçimi kolu `KP3-AiHistory-kollari.test.tsx` "tarih" testinde (tek biçim).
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
import { colors } from "@/theme/tokens";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";

it("KRITIK INC-D-3: seçili kip düğmesi (Analizlerim) koyu birincil zeminde — beyaz yazı okunur", async () => {
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const metin = u.getByText("Benim Analizlerim");
  let d: any = metin.parent;
  while (d && typeof d.props?.onPress !== "function") d = d.parent;
  expect((StyleSheet.flatten(d.props.style) as { backgroundColor?: string }).backgroundColor).toBe(colors.primaryStrong);
});
