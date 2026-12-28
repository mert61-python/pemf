// Author: mertaygn, cglrgrkn
/**
 * Y782 — cihaz Wi-Fi'si bazı bilgisayarlarda 100 saniyeden uzun sürede açılıyor. O arada satır "Kapalı" (kırmızı) diyordu; operatör bozuk
 * sanıyordu. Sunucu `hotspotAcilis` gönderir ("aciliyor" · "hala_aciliyor" · null) → satır "Açılıyor…" / "Hâlâ açılıyor" der; uzun sürerse
 * beklemek yettiğini yazar. Eski sunucu alanı göndermez → "Kapalı" AYNEN. GEÇ GELEN VERİ: her yoklamada yeniden seçilir.
 */
import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import { Platform } from "react-native";

const mockGet = jest.fn();
let mockWs = true;
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: mockWs }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const KAPALI = {
  mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: false,
  hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: false, hotspotYabanciSsid: null, hotspotPemfAcmiyor: false,
};
const SATIR = "sistem-durumu-kablosuz";
const NOT = "sistem-durumu-hotspot-hala-aciliyor";

afterEach(async () => {
  mockWs = true;
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const metin = (e: ReturnType<typeof render>) => String(e.getByTestId(SATIR).props.children);

test.each([
  ["tr", "Açılıyor…", "Hâlâ açılıyor", "Cihaz Wi-Fi'sinin açılması uzun sürdü; Windows açmayı sürdürüyor. Bekleyin, açılınca burada “Aktif” yazar."],
  ["en", "Starting…", "Still starting", "The device Wi-Fi is taking a long time to start; Windows is still working on it. Please wait, this will say “Active” once it is on."],
])("KRİTİK Y782: açılırken satır 'Kapalı' DEMEZ; uzun sürerse beklemeyi söyler (%s)", async (dil, aciliyor, hala, not) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValueOnce({ ...KAPALI, hotspotAcilis: "aciliyor" }).mockResolvedValue({ ...KAPALI, hotspotAcilis: "hala_aciliyor" });
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe(aciliyor));
  expect(e.queryByTestId(NOT)).toBeNull();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(8000);
  });
  expect(metin(e)).toBe(hala);
  expect(e.getByTestId(NOT).props.children).toBe(not);
});

test("GEÇ GELEN VERİ: ağ açılınca 'Aktif', açılıştan vazgeçilince 'Kapalı' ve not kalkar", async () => {
  jest.useFakeTimers();
  mockGet
    .mockReset()
    .mockResolvedValueOnce({ ...KAPALI, hotspotAcilis: "hala_aciliyor" })
    .mockResolvedValueOnce({ ...KAPALI, hotspotAcilis: null })
    .mockResolvedValue({ ...KAPALI, hotspotActive: true, hotspotAcilis: "hala_aciliyor" });
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe("Hâlâ açılıyor"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(8000);
  });
  expect(metin(e)).toBe("Kapalı");
  expect(e.queryByTestId(NOT)).toBeNull();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(8000);
  });
  expect(metin(e)).toBe("Aktif");
  expect(e.queryByTestId(NOT)).toBeNull();
});

test("KARŞIT: eski sunucu alanı göndermezse 'Kapalı'; sunucuya bağlantı yokken 'Bilinmiyor' ve not yok", async () => {
  mockGet.mockReset().mockResolvedValue(KAPALI);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  expect(metin(e)).toBe("Kapalı");
  e.unmount();
  mockWs = false;
  mockGet.mockReset().mockResolvedValue({ ...KAPALI, hotspotAcilis: "hala_aciliyor" });
  const k = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => undefined);
  expect(metin(k)).toBe("Bilinmiyor");
  expect(k.queryByTestId(NOT)).toBeNull();
});
