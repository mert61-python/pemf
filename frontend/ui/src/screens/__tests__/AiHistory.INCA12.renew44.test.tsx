// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — INC-A-12 (Y583, A:G5-K SHP-13 h kalanı): AI Geçmişi "Yenile" düğmesi ölçüde 16 px yüksekliğindeydi (simge + yazı, dolgu
 * yok) → dokunma hedefi ≥ 44 px (`touch.min`); yazı dikey ortalı.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true),
}));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { touch } from "@/theme/tokens";
import { stil } from "./patientScreenRig";

it("KRİTİK INC-A-12: 'Yenile' ≥ 44 px (yükseklik ve genişlik tabanı), dikey ortalı; basınca liste yeniden okunur", async () => {
  mockApiGet.mockResolvedValue({ status: "success", data: [] });
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const d = u.getByLabelText(i18n.t("ai.gecmis.yenileEtiketi"));
  const s = stil(d as never);
  expect(Number(s.minHeight)).toBeGreaterThanOrEqual(touch.min);
  expect(Number(s.minWidth)).toBeGreaterThanOrEqual(touch.min);
  expect(s.justifyContent).toBe("center");
  const once = mockApiGet.mock.calls.length;
  await act(async () => { fireEvent.press(d); });
  expect(mockApiGet.mock.calls.length).toBeGreaterThan(once);
  // YE-6: liste aynı kalınca basıldığı anlaşılmıyordu; okunamazsa «güncellendi» denmez, nedenini liste yazar.
  expect(mockToast.mock.calls).toEqual([["Geçmiş yenilendi.", "success"]]);
  mockApiGet.mockResolvedValue({ status: "error", data: [] });
  await act(async () => { await new Promise((r) => setTimeout(r, 420)); }); // düğme 0,4 sn içindeki ikinci basışı saymaz
  await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.gecmis.yenileEtiketi"))); });
  expect(mockApiGet.mock.calls.length).toBe(once + 2);
  expect(mockToast).toHaveBeenCalledTimes(1);
});
