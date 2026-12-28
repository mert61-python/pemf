// Author: mertaygn, cglrgrkn
/**
 * R4b-F.1 (R242 R4b bağımsız inceleme → 2.4.3 E:G4a): hotspot'u PEMF AÇMADIYSA ekran "Bu Wi-Fi hâlâ önceki parolasıyla açık … kapatıp
 * yeniden açın" diyordu — sonuç vermeyen talimat. Sunucu artık nedeni makine-okur alanla söyler (`backend/server/tests/test_R4bF1_…`), panel her durum
 * için DOĞRU yolu yazar: (a) `hotspotYabanciSsid` — kullanıcının kendi adıyla açtığı erişim noktası: telefonu o ağa bağla ya da onu kapatıp
 * yeniden aç · (b) `hotspotPemfAcmiyor` — bu kurulumda PEMF Wi-Fi açmıyor: ad / parola Windows ayarlarında. (c) parola ortamdan: sunucu
 * uygulanan parolayı verir (panelde değişiklik yok). İkisinde de PEMF parolası ve R4-A.1 "bekliyor" metni YOK. GEÇ GELEN VERİ: durum
 * yoklamadan yoklamaya değişir → metin o an değişir. Eski backend (alan yok) → hiçbiri. TR + EN.
 */
import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";

const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: true }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const TEMEL = { mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: true };
const YABANCI = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: false, hotspotYabanciSsid: "EVIM", hotspotPemfAcmiyor: false };
const PEMF_ACMIYOR = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: false, hotspotYabanciSsid: null, hotspotPemfAcmiyor: true };
const BEKLIYOR = { ...TEMEL, hotspotSsid: null, hotspotParola: null, hotspotParolaBekliyor: true, hotspotYabanciSsid: null, hotspotPemfAcmiyor: false };
const YABANCI_ID = "sistem-durumu-hotspot-yabanci";
const ACMIYOR_ID = "sistem-durumu-hotspot-pemf-acmiyor";
const BEKLIYOR_ID = "sistem-durumu-hotspot-parola-bekliyor";

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

test.each([
  [
    "tr",
    "Bu bilgisayarda başka bir Wi-Fi erişim noktası açık (EVIM); PEMF'in Wi-Fi'si açılmadı. Telefonu o ağa bağlayın ya da önce o erişim noktasını Windows ayarlarından kapatın, sonra PEMF Vet Client'ı kapatıp yeniden açın.",
  ],
  [
    "en",
    "This computer is already sharing another Wi-Fi hotspot (EVIM), so PEMF's Wi-Fi was not started. Connect the phone to that network, or first turn that hotspot off in Windows settings, then close PEMF Vet Client and open it again.",
  ],
])("KRİTİK R4b-F.1 (a): başka adla açık erişim noktası → o ağın adı + doğru yol; PEMF parolası / bekliyor YOK (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockGet.mockReset().mockResolvedValue(YABANCI);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.getByTestId(YABANCI_ID)).toBeTruthy();
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
  expect(ekran.queryByTestId(ACMIYOR_ID)).toBeNull();
});

test.each([
  [
    "tr",
    "Bu kurulumda cihaz Wi-Fi'sini PEMF açmıyor; açık erişim noktasının adı ve parolası Windows ayarlarındadır (Ağ ve internet › Mobil etkin nokta).",
  ],
  [
    "en",
    "In this setup PEMF does not start the device Wi-Fi; the open hotspot's name and password are in Windows settings (Network & internet › Mobile hotspot).",
  ],
])("KRİTİK R4b-F.1 (b): PEMF_HOTSPOT=0 → PEMF açmıyor + ad / parolanın yeri; bekliyor YOK (%s)", async (dil, beklenen) => {
  await act(async () => {
    await i18n.changeLanguage(dil);
  });
  mockGet.mockReset().mockResolvedValue(PEMF_ACMIYOR);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(ekran.queryByText(beklenen)).not.toBeNull());
  expect(ekran.getByTestId(ACMIYOR_ID)).toBeTruthy();
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
  expect(ekran.queryByTestId(YABANCI_ID)).toBeNull();
});

test("R4b-F.1 GEÇ GELEN VERİ: bekliyor → başka ad → PEMF kapalı → hotspot kapandı: her yoklamada metin DEĞİŞİR", async () => {
  jest.useFakeTimers();
  mockGet
    .mockReset()
    .mockResolvedValueOnce(BEKLIYOR)
    .mockResolvedValueOnce(YABANCI)
    .mockResolvedValueOnce(PEMF_ACMIYOR)
    .mockResolvedValue({ ...TEMEL, hotspotActive: false });
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {});
  const yokla = () =>
    act(async () => {
      jest.advanceTimersByTime(8000);
      await Promise.resolve();
    });
  expect(ekran.queryByTestId(BEKLIYOR_ID)).not.toBeNull();
  await yokla();
  expect(ekran.queryByTestId(BEKLIYOR_ID)).toBeNull();
  expect(ekran.queryByTestId(YABANCI_ID)).not.toBeNull();
  expect(ekran.queryByText(/\(EVIM\)/)).not.toBeNull();
  await yokla();
  expect(ekran.queryByTestId(YABANCI_ID)).toBeNull();
  expect(ekran.queryByTestId(ACMIYOR_ID)).not.toBeNull();
  await yokla();
  expect(ekran.queryByTestId(ACMIYOR_ID)).toBeNull();
  expect(ekran.queryByTestId(YABANCI_ID)).toBeNull();
});

test("KARŞIT R4b-F.1: eski backend (alan yok) ya da alanlar boş → iki metin de YOK", async () => {
  mockGet.mockReset().mockResolvedValue({ ...TEMEL, hotspotYabanciSsid: null, hotspotPemfAcmiyor: false });
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => {});
  expect(ekran.queryByTestId(YABANCI_ID)).toBeNull();
  expect(ekran.queryByTestId(ACMIYOR_ID)).toBeNull();
});
