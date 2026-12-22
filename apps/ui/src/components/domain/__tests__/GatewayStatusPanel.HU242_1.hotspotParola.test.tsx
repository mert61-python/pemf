// Author: mertaygn, cglrgrkn
/**
 * HU-242.1 · Y538 (sahip 17-12, güvenlik) — PC hotspot parolası artık CİHAZ BAŞINA (kurulumda üretilir; kodda açık değer yok). Telefon
 * bu Wi-Fi'ye bağlanmak için parolayı CİHAZ EKRANINDAN okur: sunucu (`/api/gateway/status`) SSID + parolayı YALNIZ cihazın kendi ekranına
 * yollar; panel satırı gösterir (seçilebilir). LAN / tünel / eski backend → alan yok → satır YOK. GEÇ GELEN VERİ: parola ilk yoklamada
 * yokken (hotspot betiği henüz üretmemiş) sonraki yoklamada gelir → satır o an çizilir. TR + EN. Düzen `GatewayStatusPanel.BE3b…` ile aynı.
 * SHP-4 (2.4.3): parola SÜREKLİ yazılı durmaz — "Telefonu bu Wi-Fi'ye bağla" düğmesine basınca görünür (`GatewayStatusPanel.SHP4…`).
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";

const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: true }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const TEMEL = { mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: false, hotspotActive: true };

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

test.each([
  ["tr", "Elle yazmak için: ağ PEMF-Gateway · parola Kx7mQ2vR9tLp4Wn8 (bu cihaza özel)"],
  ["en", "To type it by hand: network PEMF-Gateway · password Kx7mQ2vR9tLp4Wn8 (unique to this device)"],
])("KRİTİK HU-242.1: cihaz ekranında SSID + cihaza özel parola (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockGet.mockResolvedValue({ ...TEMEL, hotspotSsid: "PEMF-Gateway", hotspotParola: "Kx7mQ2vR9tLp4Wn8" });
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByTestId("sistem-durumu-wifi-bagla")).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId("sistem-durumu-wifi-bagla"));
  });
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.getByTestId("sistem-durumu-hotspot-parola").props.selectable).toBe(true);
});

test("HU-242.1 GEÇ GELEN VERİ: parola sonraki yoklamada gelir → satır çizilir; SSID yoksa varsayılan ad", async () => {
  jest.useFakeTimers();
  mockGet.mockResolvedValueOnce({ ...TEMEL, hotspotSsid: null, hotspotParola: null }).mockResolvedValue({ ...TEMEL, hotspotParola: "Pq3RsT8uVw2XyZ4a" });
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(ekran.queryByTestId("sistem-durumu-hotspot-parola")).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(30000);
    await Promise.resolve();
  });
  await waitFor(() => expect(ekran.queryByTestId("sistem-durumu-wifi-bagla")).not.toBeNull());
  await act(async () => {
    fireEvent.press(ekran.getByTestId("sistem-durumu-wifi-bagla"));
  });
  expect(ekran.queryByText(/ağ PEMF-Gateway · parola Pq3RsT8uVw2XyZ4a/)).not.toBeNull();
});

test("KARŞIT HU-242.1: LAN / tünel / eski backend (alan yok ya da null) → parola satırı YOK", async () => {
  mockGet.mockResolvedValue({ ...TEMEL });
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  expect(ekran.queryByTestId("sistem-durumu-hotspot-parola")).toBeNull();
  expect(ekran.queryByTestId("sistem-durumu-wifi-bagla")).toBeNull();
});
