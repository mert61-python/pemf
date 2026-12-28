// Author: mertaygn, cglrgrkn
/**
 * LE1 b (istem 68 · Y329) — cihaz ekranında "Eşleşmiş cihazlar" listesi + Kaldır (eşleştirmeyi iptal yolu).
 * SÖZLEŞME: liste `/auth/eslesmis-cihazlar`tan gelir (ad yoksa "adı bilinmeyen"), Kaldır `…/{kimlik}/kaldir`a JSON gönderir, sonuç eylem
 * söyleyen bildirimle duyurulur ve liste tazelenir; liste alınamazsa sessiz kalınmaz. Metin ACİL DURDUR'un her cihazdan çalıştığını söyler.
 */
const mockGet = jest.fn();
const mockPost = jest.fn();
const mockToast = jest.fn();
let mockOnay = true;
const mockConfirm = jest.fn(async (..._a: unknown[]) => mockOnay);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { EslesmisCihazlarKarti } from "@/components/domain/EslesmisCihazlarKarti";
import { PairingCodeRenewButton } from "@/components/domain/PairingCodeRenewButton";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

const A = { kimlik: "a1b2", ad: "Android 14 · SM-S918B", tarih: "2026-11-28T01:20:00" };
const B = { kimlik: "c3d4", ad: "", tarih: "2026-11-28T01:21:00" };

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockToast.mockReset();
  mockConfirm.mockClear();
  mockOnay = true;
});

it("KRITIK: listeyi gösterir, Kaldır JSON POST eder, bildirir ve listeyi tazeler", async () => {
  mockGet.mockResolvedValueOnce({ cihazlar: [A, B] }).mockResolvedValueOnce({ cihazlar: [B] });
  mockPost.mockResolvedValue({ ok: true, kimlik: "a1b2" });
  const u = render(<EslesmisCihazlarKarti />);
  expect(await u.findByText("Android 14 · SM-S918B")).toBeTruthy();
  expect(u.getByText("Adı bilinmeyen cihaz")).toBeTruthy();
  expect(u.queryByText("Eşleştirildi: 28.11.2026 01:20")).toBeTruthy(); // INC-D-6: tek tarih biçimi (UX-077)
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

it.each([
  ["Kaldır", "eslesmis-kaldir-a1b2", <EslesmisCihazlarKarti key="k" />],
  ["kodu yenile", "eslesme-kodu-yenile", <PairingCodeRenewButton key="y" onRenewed={jest.fn()} />],
])("KRİTİK (DA-39): tanıtımda %s → 'Tanıtımda bu işlem yapılmaz' — onay sorulmaz, istek gitmez, 'yeniden deneyin' denmez; tanıtım kapanınca gider", async (_ad, dugme, kart) => {
  mockGet.mockResolvedValue({ cihazlar: [A] });
  mockPost.mockResolvedValue({ ok: true, kod: "N3W8K0DX" });
  const birak = tanitimDeposu.seridiBagla();
  const u = render(kart);
  const dokun = async () => {
    laterPress();
    const d = await u.findByTestId(dugme);
    await act(async () => void fireEvent.press(d));
  };
  await u.findByTestId(dugme);
  act(() => void tanitimDeposu.ac(null));
  try {
    await dokun();
    expect([mockToast.mock.calls, mockConfirm.mock.calls.length, mockPost.mock.calls.length]).toEqual([[["Tanıtımda bu işlem yapılmaz; gerçek cihaz ve kayıtlar değişmez.", "info"]], 0, 0]);
  } finally {
    act(() => {
      tanitimDeposu.kapat("kullanici");
      birak();
    });
  }
  await dokun();
  await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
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

// ── LE1 S-LE.3 (sahip 28-11): cihaz ekranında "Eşleştirme kodunu yenile" ─────────────────────────────────────────────────────

it("KRITIK S-LE.3: onaydan sonra kod yenilenir, ekrandaki kod güncellenir, bildirim yeni kodu söyler", async () => {
  mockPost.mockResolvedValue({ kod: "N3W8K0DX" });
  const yenilendi = jest.fn();
  const u = render(<PairingCodeRenewButton onRenewed={yenilendi} />);
  fireEvent.press(await u.findByTestId("eslesme-kodu-yenile"));
  await waitFor(() => expect(mockPost).toHaveBeenCalledWith("/auth/eslestirme-kodu/yenile", {}, null, { silent: true }));
  await waitFor(() => expect(yenilendi).toHaveBeenCalledWith("N3W8K0DX"));
  expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("N3W8K0DX"), "success");
});

it("KARSIT S-LE.3: onay verilmezse istek GİTMEZ; yenileme düşerse eylem söyleyen hata", async () => {
  mockOnay = false;
  const yenilendi = jest.fn();
  const u = render(<PairingCodeRenewButton onRenewed={yenilendi} />);
  fireEvent.press(await u.findByTestId("eslesme-kodu-yenile"));
  // ⚠️ e3e mutantı (onaysız yenileme) YAŞIYORDU: `waitFor(not.toHaveBeenCalled)` ilk denemede, onay sözü çözülmeden geçiyordu.
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve(); // reddedilen onay sözü çözülsün — istek ancak bundan sonra gidebilirdi
  });
  expect(mockPost).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  mockOnay = true;
  mockPost.mockResolvedValue(null);
  laterPress();
  fireEvent.press(u.getByTestId("eslesme-kodu-yenile"));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("eski kod geçerli"), "error"));
  expect(yenilendi).not.toHaveBeenCalled();
});
