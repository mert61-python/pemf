// Author: mertaygn, cglrgrkn
/**
 * INC-E-8 (E:G4a erken incelemesi PUI-1 · R243 E:G4b) — "Cihaz Wi-Fi'si (PEMF-Gateway)" durum satırı altındaki metinle TUTARLI.
 * Eskiden açık erişim noktası başka adla (R4b-F.1 a — "PEMF'in Wi-Fi'si açılmadı") ya da bu kurulumda PEMF Wi-Fi açmıyorken (b) satır yeşil
 * "Aktif" kalıyordu. Artık: yabancı ağ → "Uyarı" · PEMF açmıyor → "Devre dışı" · PEMF'in ağı → "Aktif" · kapalı → "Kapalı". GEÇ GELEN VERİ:
 * durum yoklamadan yoklamaya değişince satır o an değişir. TR + EN.
 */
import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";

const mockGet = jest.fn();
let mockWs = true;
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: mockWs }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const TEMEL = { mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: true };
const PEMF = { ...TEMEL, hotspotSsid: "PEMF-Gateway", hotspotParola: "kedi-limon-bulut-elma-defne-47", hotspotYabanciSsid: null, hotspotPemfAcmiyor: false };
const YABANCI = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotYabanciSsid: "EVIM", hotspotPemfAcmiyor: false };
const ACMIYOR = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotYabanciSsid: null, hotspotPemfAcmiyor: true };
const KAPALI = { ...TEMEL, hotspotActive: false, hotspotYabanciSsid: null, hotspotPemfAcmiyor: false };
const SATIR = "sistem-durumu-kablosuz";

afterEach(async () => {
  mockWs = true;
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const metin = (e: ReturnType<typeof render>) => String(e.getByTestId(SATIR).props.children);

test.each([
  ["tr", YABANCI, "Uyarı"],
  ["tr", ACMIYOR, "Devre dışı"],
  ["tr", PEMF, "Aktif"],
  ["tr", KAPALI, "Kapalı"],
  ["en", YABANCI, "Warning"],
  ["en", ACMIYOR, "Disabled"],
])("KRİTİK INC-E-8: durum satırı metinle tutarlı (%s)", async (dil, durum, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil as string);
  });
  mockGet.mockReset().mockResolvedValue(durum);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe(beklenen));
});

test("KRİTİK INC-E-8 (geç gelen veri): yoklamada yabancı ağ GELİNCE satır 'Aktif'ten 'Uyarı'ya, PEMF ağı dönünce geri döner", async () => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValueOnce(PEMF).mockResolvedValueOnce(YABANCI).mockResolvedValue(PEMF);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe("Aktif"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15000);
  });
  await waitFor(() => expect(metin(e)).toBe("Uyarı"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15000);
  });
  await waitFor(() => expect(metin(e)).toBe("Aktif"));
});

test("KARŞIT INC-E-8: bağlantı yokken (bayat bilgi) yabancı ağ kaydı olsa da satır 'Bilinmiyor' — yeşil / uyarı iddiası yok", async () => {
  mockWs = false;
  mockGet.mockReset().mockResolvedValue(YABANCI);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe("Bilinmiyor"));
});
