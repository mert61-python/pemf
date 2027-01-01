// Author: mertaygn, cglrgrkn
/**
 * AYARLAR → UZAK CİHAZA BAĞLAN: kod reddi metni bağlantı durumuna göre (Y42, 2026-10-01).
 *
 * A-52 ("bağlantı önceki cihazda kaldı") Ayarlar'dan bir cihaza BAĞLIYKEN başka cihazın kodu girilince doğrudur;
 * uygulama çevrimdışıyken aynı cümle var olmayan bir bağlantıyı iddia eder. Ekran `eslesmeMesaji`'na GERÇEK
 * bağlantı durumunu (`wsConnected`) geçmeli. Metnin kendisi `services/__tests__/pairingRejectTextY42.test.ts`'te.
 */
const mockCihazaBaglan = jest.fn();
const mockMesaj = jest.fn((..._a: unknown[]) => "mesaj");
let mockWsBagli = true;
let mockGercekBagli: boolean | undefined;
const mockToast = jest.fn();
const asla = () => new Promise(() => {}); // ekranın açılış istekleri bu testin konusu değil → hiç çözülmez

jest.mock("@/services/pairing", () => ({
  cihazaBaglan: (...a: unknown[]) => mockCihazaBaglan(...a),
  eslesmeMesaji: (...a: unknown[]) => mockMesaj(...a),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ reconnect: jest.fn(), wsConnected: mockWsBagli, gercekWsConnected: mockGercekBagli, snapshot: {} }),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(() => asla()),
  apiPost: jest.fn(() => asla()),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(),
}));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(() => asla()), discoverBackend: jest.fn(() => asla()) }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));

import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";

import { SettingsScreen } from "@/screens/SettingsScreen";

const KOD_ALANI = "Uzak cihaza bağlan: eşleştirme kodu veya cihaz kimliği";

async function kodReddet() {
  mockCihazaBaglan.mockResolvedValue({ durum: "kod_reddedildi" });
  // B5 (E:G5b-5): Ayarlar bölümlü — bu dosyanın sınadığı kart "baglanti" bölümünde (derin bağlantı `baslangicBolumu`).
  const u = render(<SettingsScreen baslangicBolumu="baglanti" />);
  await act(async () => {});
  fireEvent.changeText(u.getByLabelText(KOD_ALANI), "MVPDDN");
  fireEvent.press(u.getByText("Bağlan"));
  // B1: neden kutunun altında yazar; balon sonraki başarı iletisini de bastırıyordu.
  await waitFor(() => expect(within(u.getByTestId("uzak-baglan-hata")).getByText("mesaj")).toBeTruthy());
  expect(mockToast).not.toHaveBeenCalled();
  return u;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWsBagli = true;
  mockGercekBagli = undefined;
});

describe("Y42 — Ayarlar'da kod reddi", () => {
  it("B1: yeni kod yazılınca neden silinir", async () => {
    const u = await kodReddet();
    fireEvent.changeText(u.getByLabelText(KOD_ALANI), "MVPDDX");
    expect(u.queryAllByTestId("uzak-baglan-hata")).toHaveLength(0);
  });

  it("KRİTİK: bir cihaza BAĞLIYKEN A-52 bağlamı geçilir (bağlantı önceki cihazda kaldı)", async () => {
    await kodReddet();
    expect(mockMesaj).toHaveBeenCalledWith({ durum: "kod_reddedildi" }, { oncekiCihazaBagli: true, changingDevice: true });
  });

  it.each([true, false])("KRİTİK (DA-37): tanıtımda gerçek bağlantı (%s) söylenir, örnek kartınki değil", async (gercek) => {
    mockGercekBagli = gercek;
    await kodReddet();
    expect(mockMesaj).toHaveBeenCalledWith({ durum: "kod_reddedildi" }, { oncekiCihazaBagli: gercek, changingDevice: true });
  });

  it("KRİTİK: ÇEVRİMDIŞIYKEN 'önceki cihaz' bağlamı geçilmez", async () => {
    mockWsBagli = false;
    await kodReddet();
    expect(mockMesaj).toHaveBeenCalledWith({ durum: "kod_reddedildi" }, { oncekiCihazaBagli: false, changingDevice: true });
  });
});
