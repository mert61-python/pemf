// Author: mertaygn, cglrgrkn
/**
 * DS-09 (K-e27) — telefonda "Cihaz Wi-Fi'si: Aktif" yalancı yeşili. Açık erişim noktası PEMF'in değilse sunucu ağın adını yalnız cihazın
 * kendi ekranına yollar; telefona yalnız EVET / HAYIR gider (`hotspotYabanciAcik`). Panel bu alanı okumadığı için telefonda satır yeşil kalıyordu.
 * Artık: alan doğruysa satır "Uyarı" ve nedeni yazar. Eski sunucu alanı göndermez → bugünkü davranış. GEÇ GELEN VERİ: yoklamada gelince değişir.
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

const TEMEL = {
  mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: true,
  hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: false, hotspotYabanciSsid: null, hotspotPemfAcmiyor: false,
};
const TELEFONDA_YABANCI = { ...TEMEL, hotspotYabanciAcik: true };
const TELEFONDA_PEMF = { ...TEMEL, hotspotYabanciAcik: false };
const SATIR = "sistem-durumu-kablosuz";
const NEDEN = "sistem-durumu-hotspot-yabanci-adsiz";

afterEach(async () => {
  mockWs = true;
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const metin = (e: ReturnType<typeof render>) => String(e.getByTestId(SATIR).props.children);

test.each([
  ["tr", "Uyarı", "Cihazda şu an başka bir Wi-Fi ağı açık; PEMF'in Wi-Fi'si açılmadı. Ne yapılacağı cihazın kendi ekranında, Ayarlar sayfasında yazar."],
  ["en", "Warning", "The device is currently sharing a different Wi-Fi network, so PEMF's Wi-Fi was not started. The Settings page on the device's own screen explains what to do."],
])("KRİTİK DS-09: telefonda yabancı ağ açıkken satır 'Aktif' DEMEZ, nedeni yazar (%s)", async (dil, durum, neden) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockGet.mockReset().mockResolvedValue(TELEFONDA_YABANCI);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe(durum));
  expect(e.getByTestId(NEDEN).props.children).toBe(neden);
});

test("KRİTİK DS-09 (geç gelen veri): yoklamada yabancı ağ gelince 'Uyarı', PEMF'in ağı dönünce 'Aktif' ve neden kalkar", async () => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValueOnce(TELEFONDA_PEMF).mockResolvedValueOnce(TELEFONDA_YABANCI).mockResolvedValue(TELEFONDA_PEMF);
  const e = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(e)).toBe("Aktif"));
  expect(e.queryByTestId(NEDEN)).toBeNull();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(8000);
  });
  await waitFor(() => expect(metin(e)).toBe("Uyarı"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(8000);
  });
  await waitFor(() => expect(metin(e)).toBe("Aktif"));
  expect(e.queryByTestId(NEDEN)).toBeNull();
});

test("KARŞIT DS-09: cihazın kendi ekranında ad / 'PEMF açmıyor' nedeni öncelikli — adsız metin çizilmez", async () => {
  mockGet.mockReset().mockResolvedValue({ ...TELEFONDA_YABANCI, hotspotYabanciSsid: "EVIM" });
  const adli = render(<GatewayStatusPanel />);
  await waitFor(() => expect(adli.getByTestId("sistem-durumu-hotspot-yabanci")).toBeTruthy());
  expect(adli.queryByTestId(NEDEN)).toBeNull();
  expect(metin(adli)).toBe("Uyarı");
  adli.unmount();
  mockGet.mockReset().mockResolvedValue({ ...TELEFONDA_YABANCI, hotspotPemfAcmiyor: true });
  const acmiyor = render(<GatewayStatusPanel />);
  await waitFor(() => expect(acmiyor.getByTestId("sistem-durumu-hotspot-pemf-acmiyor")).toBeTruthy());
  expect(acmiyor.queryByTestId(NEDEN)).toBeNull();
  expect(metin(acmiyor)).toBe("Devre dışı");
});

test("KARŞIT DS-09: bağlantı yokken satır 'Bilinmiyor'; Wi-Fi kapalıyken 'Kapalı' ve neden yok; eski sunucuda (alan yok) 'Aktif'", async () => {
  mockWs = false;
  mockGet.mockReset().mockResolvedValue(TELEFONDA_YABANCI);
  const kopuk = render(<GatewayStatusPanel />);
  await waitFor(() => expect(kopuk.getByTestId(NEDEN)).toBeTruthy());
  expect(metin(kopuk)).toBe("Bilinmiyor");
  kopuk.unmount();
  mockWs = true;
  mockGet.mockReset().mockResolvedValue({ ...TEMEL, hotspotActive: false, hotspotYabanciAcik: false });
  const kapali = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(kapali)).toBe("Kapalı"));
  expect(kapali.queryByTestId(NEDEN)).toBeNull();
  kapali.unmount();
  mockGet.mockReset().mockResolvedValue(TEMEL);
  const eski = render(<GatewayStatusPanel />);
  await waitFor(() => expect(metin(eski)).toBe("Aktif"));
  if (Platform.OS !== "web") expect(eski.getByTestId("sistem-durumu-wifi-telefon-bagli")).toBeTruthy();
});
