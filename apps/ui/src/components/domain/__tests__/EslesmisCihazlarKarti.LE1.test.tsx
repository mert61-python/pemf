// Author: mertaygn, cglrgrkn
/**
 * LE1 b (istem 68 · Y329) — cihaz ekranında "Eşleşmiş cihazlar" listesi + Kaldır (eşleştirmeyi iptal yolu).
 * SÖZLEŞME: liste `/auth/eslesmis-cihazlar`tan gelir (ad yoksa "adı bilinmeyen"), Kaldır `…/{kimlik}/kaldir`a JSON gönderir, sonuç eylem
 * söyleyen bildirimle duyurulur ve liste tazelenir; liste alınamazsa sessiz kalınmaz. Metin ACİL DURDUR'un her cihazdan çalıştığını söyler.
 */
const mockGet = jest.fn();
const mockPost = jest.fn();
const mockToast = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));

import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { EslesmisCihazlarKarti } from "@/components/domain/EslesmisCihazlarKarti";

const A = { kimlik: "a1b2", ad: "Android 14 · SM-S918B", tarih: "2026-11-28T01:20:00" };
const B = { kimlik: "c3d4", ad: "", tarih: "2026-11-28T01:21:00" };

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockToast.mockReset();
});

it("KRITIK: listeyi gösterir, Kaldır JSON POST eder, bildirir ve listeyi tazeler", async () => {
  mockGet.mockResolvedValueOnce({ cihazlar: [A, B] }).mockResolvedValueOnce({ cihazlar: [B] });
  mockPost.mockResolvedValue({ ok: true, kimlik: "a1b2" });
  const u = render(<EslesmisCihazlarKarti />);
  expect(await u.findByText("Android 14 · SM-S918B")).toBeTruthy();
  expect(u.getByText("Adı bilinmeyen cihaz")).toBeTruthy();
  expect(u.getByText("Eşleştirildi: 2026-11-28 01:20:00")).toBeTruthy();
  expect(u.getByText(/ACİL DURDUR her cihazdan/)).toBeTruthy();
  fireEvent.press(u.getByTestId("eslesmis-kaldir-a1b2"));
  await waitFor(() => expect(mockPost).toHaveBeenCalledWith("/auth/eslesmis-cihazlar/a1b2/kaldir", {}, null, { silent: true }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("Eşleştirme kaldırıldı"), "success"));
  await waitFor(() => expect(u.queryByTestId("eslesmis-a1b2")).toBeNull());
  expect(mockGet).toHaveBeenCalledTimes(2);
});

it("KARSIT: kaldırma düşerse hata bildirimi eylem söyler", async () => {
  mockGet.mockResolvedValue({ cihazlar: [A] });
  mockPost.mockResolvedValue(null);
  const u = render(<EslesmisCihazlarKarti />);
  fireEvent.press(await u.findByTestId("eslesmis-kaldir-a1b2"));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("yeniden deneyin"), "error"));
});

it("KARSIT: liste alınamazsa sessiz kalmaz; boş liste ayrı söylenir", async () => {
  mockGet.mockResolvedValue(null);
  const u = render(<EslesmisCihazlarKarti />);
  expect(await u.findByTestId("eslesmis-hata")).toBeTruthy();
  mockGet.mockReset();
  mockGet.mockResolvedValue({ cihazlar: [] });
  const b = render(<EslesmisCihazlarKarti />);
  expect(await b.findByTestId("eslesmis-bos")).toBeTruthy();
});
