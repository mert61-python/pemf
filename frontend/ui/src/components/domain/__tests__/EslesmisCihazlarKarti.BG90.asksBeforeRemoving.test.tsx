// Author: mertaygn, cglrgrkn
/** BG90 — «Kaldır» bir kez SORAR (telefon adıyla); İptal → istek gitmez, liste durur. */
const mockGet = jest.fn();
const mockPost = jest.fn();
let mockAnswer = false;
const mockConfirm = jest.fn(async (..._a: unknown[]) => mockAnswer);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { EslesmisCihazlarKarti } from "@/components/domain/EslesmisCihazlarKarti";
import { laterPress } from "@/components/ui/__tests__/laterPress";

it("KRİTİK: soru telefonun adını taşır ve tehlikelidir; İptal hiçbir şey göndermez, onay gönderir", async () => {
  mockGet.mockResolvedValue({ cihazlar: [{ kimlik: "a1b2", ad: "samsung SM-S918B", tarih: "2026-11-28T01:20:00" }] });
  mockPost.mockResolvedValue({ ok: true });
  const u = render(<EslesmisCihazlarKarti />);
  await u.findByTestId("eslesmis-a1b2");
  const press = async () => act(async () => void fireEvent.press(u.getByTestId("eslesmis-kaldir-a1b2")));
  await press();
  expect(mockConfirm.mock.calls).toEqual([[
    "Eşleştirme kaldırılsın mı?",
    "samsung SM-S918B yeniden kod girene kadar kayıtlara ulaşamaz; kayıtlar silinmez. ACİL DURDUR o cihazdan da çalışmaya devam eder.",
    "Kaldır",
    { tehlikeli: true },
  ]]);
  expect(mockPost).not.toHaveBeenCalled();
  expect(u.getByTestId("eslesmis-a1b2")).toBeTruthy();
  mockAnswer = true;
  laterPress();
  await press();
  expect(mockPost).toHaveBeenCalledWith("/auth/eslesmis-cihazlar/a1b2/kaldir", {}, null, { silent: true });
});
