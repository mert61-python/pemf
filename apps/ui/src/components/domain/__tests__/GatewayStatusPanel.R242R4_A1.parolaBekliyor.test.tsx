// Author: mertaygn, cglrgrkn
/**
 * R4-A.1 = R4-C.5 (istem 120 R4 bağımsız inceleme, Y545): uygulama açıkken güncellenince PEMF-Gateway ÖNCEKİ parolasıyla açık kalır; betik
 * artık açık hotspot'a uygulanmayacak parola ÜRETMEZ → cihaz ekranında parola satırı yok. Satır sessizce boş kalmasın (sürüm notu kullanıcıyı
 * buraya yolluyor): sunucu `hotspotParolaBekliyor` der, panel nedeni ve yapılacağı yazar. GEÇ GELEN VERİ: parola üretilince metin KALKAR,
 * parola satırı gelir; hotspot kapanınca da kalkar. Sunucu alanı yalnız cihazın kendi ekranına true yollar (LAN / eski backend: yok).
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
const BEKLIYOR = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: true };
const PAROLALI = { ...TEMEL, hotspotSsid: "PEMF-Gateway", hotspotParola: "Kx7mQ2vR9tLp4Wn8", hotspotParolaBekliyor: false };
const BEKLIYOR_ID = "sistem-durumu-hotspot-parola-bekliyor";
const PAROLA_ID = "sistem-durumu-hotspot-parola";

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

test.each([
  ["tr", "Bu Wi-Fi hâlâ önceki parolasıyla açık. Bu cihaza özel yeni parola için PEMF Vet Client'ı kapatıp yeniden açın; sonra burada “Telefonu bu Wi-Fi'ye bağla” düğmesi çıkar."], // INC-E-10: SHP-4'ten beri parola satırı yok — düğmeyi söyler
  ["en", "This Wi-Fi is still on with its previous password. For the new password unique to this device, close PEMF Vet Client and open it again; a “Connect a phone to this Wi-Fi” button then appears here."],
])("KRİTİK R4-A.1: parola henüz üretilmediyse neden + eylem yazar, parola satırı YOK (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockGet.mockResolvedValue(BEKLIYOR);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.queryByTestId(PAROLA_ID)).toBeNull();
});

test("KRİTİK R4-A.1 GEÇ GELEN VERİ: yeniden açılınca parola gelir → bekleme metni KALKAR; hotspot kapalıyken ikisi de yok", async () => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValueOnce(BEKLIYOR).mockResolvedValueOnce(PAROLALI).mockResolvedValue({ ...TEMEL, hotspotActive: false, hotspotParolaBekliyor: false });
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {});
  expect(ekran.queryByTestId(BEKLIYOR_ID)).not.toBeNull();
  const yokla = () =>
    act(async () => {
      jest.advanceTimersByTime(8000);
      await Promise.resolve();
    });
  await yokla();
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
  // SHP-4: parola "Telefonu bu Wi-Fi'ye bağla" düğmesinin arkasında
  await act(async () => {
    fireEvent.press(ekran.getByTestId("sistem-durumu-wifi-bagla"));
  });
  expect(ekran.queryByText(/parola Kx7mQ2vR9tLp4Wn8/)).not.toBeNull();
  await yokla();
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
  expect(ekran.queryByTestId(PAROLA_ID)).toBeNull();
  expect(ekran.queryByTestId("sistem-durumu-wifi-bagla")).toBeNull();
});

test("KARŞIT R4-A.1: LAN / eski backend (alan yok) → bekleme metni YOK", async () => {
  mockGet.mockReset().mockResolvedValue({ ...TEMEL });
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => {});
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
});
