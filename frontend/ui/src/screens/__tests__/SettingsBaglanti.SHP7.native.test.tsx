/**
 * SHP-7 (sahip 21-12, onaylı) — TELEFON kolu: Ayarlar › bağlantı bölümünde KALIR: eşleştirme kodu girişi + "Cihaza Bağlan" + "Ağı Yeniden
 * Tara"; elle sunucu adresi + "Bağlantıyı Test Et" (+ adresi kaydetme) KAPALI "Gelişmiş" altında (yalnız uzman profilde — eskisi gibi).
 * Web kolu `SettingsBaglanti.SHP7.web.test.tsx`.
 * GERÇEK: SettingsScreen, i18n. Sahte: apiClient (ekran dışı), keşif / eşleştirme servisleri, bağlamlar, Platform.OS = "ios".
 */
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockKip = { isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: false, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(async () => false), discoverBackend: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/health" ? { pairingCode: "", deviceId: "", cloudRegistry: "ok" } : null)),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => false),
}));

import React from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { checkHealth } from "@/services/discovery";
import { apiGet, apiPost } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { laterPress } from "@/components/ui/__tests__/laterPress";

const t = (k: string) => i18n.t(k as never) as unknown as string;
const orijinalOS = Platform.OS;
beforeAll(() => { Object.defineProperty(Platform, "OS", { configurable: true, get: () => "ios" }); });
afterAll(() => { Object.defineProperty(Platform, "OS", { configurable: true, get: () => orijinalOS }); });
beforeEach(() => { mockKip.isExpert = true; mockKip.isResearcher = false; });

async function ciz() {
  const u = render(<SettingsScreen baslangicBolumu="baglanti" />);
  await act(async () => {});
  await act(async () => {});
  return u;
}

it("KRİTİK SHP-7: telefonda kod girişi + 'Cihaza Bağlan' + 'Ağı Yeniden Tara' görünür; elle adres / test / kaydet KAPALI 'Gelişmiş' altında", async () => {
  const u = await ciz();
  expect(u.queryByLabelText(t("ayarlar.eslestirme.uzakBaglanEtiketi"))).toBeTruthy();
  expect(u.queryByText(t("ayarlar.eslestirme.baglan"))).toBeTruthy();
  expect(u.queryByText(t("ayarlar.baglanti.yenidenTara"))).toBeTruthy();
  const g = u.getByTestId("baglanti-gelismis");
  expect(g.props.accessibilityState.expanded).toBe(false);
  expect(u.queryByLabelText(t("ayarlar.baglanti.manuelEtiketi"))).toBeNull();
  expect(u.queryByText(t("ayarlar.baglanti.testEt"))).toBeNull();
  expect(u.queryByText(t("ayarlar.baglanti.adresiKaydet"))).toBeNull();
  fireEvent.press(g);
  expect(u.getByTestId("baglanti-gelismis").props.accessibilityState.expanded).toBe(true);
  expect(u.queryByLabelText(t("ayarlar.baglanti.manuelEtiketi"))).toBeTruthy();
  expect(u.queryByText(t("ayarlar.baglanti.testEt"))).toBeTruthy();
  expect(u.queryByText(t("ayarlar.baglanti.adresiKaydet"))).toBeTruthy();
  laterPress();
  fireEvent.press(u.getByTestId("baglanti-gelismis"));
  expect(u.queryByLabelText(t("ayarlar.baglanti.manuelEtiketi"))).toBeNull(); // yeniden katlanır
});

// UX-057 (E:G5b-5): ev sahibinde bağlantı bölümü hiç yok → KARŞIT araştırma profiliyle (bağlantı var, elle adres yalnız veterinerde).
it("KARŞIT: veteriner OLMAYAN profilde (araştırma) 'Gelişmiş' hiç yok — elle adres eskiden de yalnız veterinerdeydi", async () => {
  mockKip.isExpert = false;
  mockKip.isResearcher = true;
  const u = await ciz();
  expect(u.queryByTestId("baglanti-gelismis")).toBeNull();
  expect(u.queryByText(t("ayarlar.baglanti.yenidenTara"))).toBeTruthy();
});

it("telefonda 'Test Et' kimlik sondası beklenmedik biçimde fırlatırsa: 'Bağlanamadı' + zaman aşımı iletisi, arama kilidi kalkar", async () => {
  (checkHealth as jest.Mock).mockRejectedValueOnce(new Error("ağ yığını çöktü"));
  const u = await ciz();
  fireEvent.press(u.getByTestId("baglanti-gelismis"));
  await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.testEt"))); });
  await act(async () => {});
  expect(mockToast).toHaveBeenCalledWith(t("ayarlar.baglanti.zamanAsimi"), "error");
  expect(u.queryByText(t("ayarlar.baglanti.durumBaglanamadi"))).toBeTruthy();
});

// INC-E-36 (Y682, R4a-12 MET-5): düğme "Adresi kaydet" — kutu BOŞKEN eskiden /settings/ gönderilip "Ayarlar başarıyla kaydedildi." deniyordu
// (hiçbir adres kaydedilmediği hâlde). Artık hiçbir istek gitmez, satır "Önce cihaz adresini yazın." der; dolu adreste sonuç "Adres kaydedildi.".
it("KRİTİK INC-E-36 MET-5: adres kutusu BOŞKEN kaydet → kimlik sondası YOK, istek YOK, taban değişmez; satır 'Önce cihaz adresini yazın.'", async () => {
  (checkHealth as jest.Mock).mockClear();
  (apiPost as jest.Mock).mockClear();
  const u = await ciz();
  const onceTaban = serviceConfig.apiBaseUrl;
  const yaz = AsyncStorage.setItem as unknown as jest.Mock;
  yaz.mockClear();
  fireEvent.press(u.getByTestId("baglanti-gelismis"));
  fireEvent.changeText(u.getByLabelText(t("ayarlar.baglanti.manuelEtiketi")), "   ");
  await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.adresiKaydet"))); });
  await act(async () => {});
  expect(checkHealth).not.toHaveBeenCalled();
  expect((apiPost as jest.Mock).mock.calls.map((c) => c[0])).toEqual([]);
  expect(u.queryByText(t("ayarlar.baglanti.adresBos"))).toBeTruthy();
  // INC-E-38 (2) (Y686, R4a-13 TD-1): eski `ayarlar.kaydedildi` yokluk iddiası hiçbir şey ölçmüyordu (anahtarı çizen dal yok). Başlıktaki
  // "taban değişmez" GERÇEK davranışla: REST tabanı aynı ve kalıcı adres anahtarlarına HİÇ yazılmadı.
  expect(serviceConfig.apiBaseUrl).toBe(onceTaban);
  expect(yaz.mock.calls.map((c) => c[0]).filter((k) => /^@pemf_server_/.test(String(k)))).toEqual([]);
  expect(u.queryByText(t("ayarlar.kaydediliyor"))).toBeNull(); // kilit / "Kaydediliyor…" kalmaz
  // tamamen BOŞ kutu (yalnız boşluk değil) — aynı sonuç
  fireEvent.changeText(u.getByLabelText(t("ayarlar.baglanti.manuelEtiketi")), "");
  laterPress();
  await act(async () => { fireEvent.press(u.getByText(t("ayarlar.baglanti.adresiKaydet"))); });
  await act(async () => {});
  expect([(apiPost as jest.Mock).mock.calls.length, (checkHealth as jest.Mock).mock.calls.length]).toEqual([0, 0]);
  expect(u.queryByText(t("ayarlar.baglanti.adresBos"))).toBeTruthy();
});

// INC-E-34 (1) (Y679, erken inceleme E-G5b-5 PUI-1): telefonda keşif başarılı olana dek taban loopback (`config.ts` getRuntimeBaseUrl —
// yerel uygulamada window.location yok → "http://127.0.0.1:8000"); bölüm adı `backendBuMakinede()`'ye bakınca ilk kurulumda "Telefonlar"
// çıkıyordu — tam bağlanmak için menü aranırken. "Telefonlar" YALNIZ cihazın kendi ekranında (web + backend bu makinede = `cihazEkrani`).
it("KRİTİK INC-E-34 (1): telefonda (ilk kurulum, taban loopback) bağlantı bölümünün adı 'Cihaz bağlantısı' — 'Telefonlar' DEĞİL", async () => {
  const eski = serviceConfig.apiBaseUrl;
  serviceConfig.apiBaseUrl = "http://127.0.0.1:8000";
  try {
    const u = render(<SettingsScreen />);
    await act(async () => {});
    expect(within(u.getByTestId("ayar-bolum-baglanti")).queryByText(t("ayarlar.bolum.baglanti"))).toBeTruthy();
    expect(u.queryByText(t("ayarlar.bolum.telefonlar"))).toBeNull();
  } finally {
    serviceConfig.apiBaseUrl = eski;
  }
});

// INC-E-37 (3) (Y685, erken inceleme E-G5b-5b DG-3): aynı kök neden, bırakılan kardeş yol — "Eşleşmiş cihazlar" kartı hâlâ
// `backendBuMakinede()`'ye bakıyordu: ilk kurulumda telefonda (taban loopback) kart çizilip 5 sn'de bir telefonun KENDİ loopback'ine
// /auth/eslesmis-cihazlar soruyor, "liste alınamadı" + işe yaramayan "Eşleştirme kodunu yenile" gösteriyordu. Kart (LE1) YALNIZ cihazın kendi ekranında.
it("KRİTİK INC-E-37 (3): telefonda (ilk kurulum, taban loopback) 'Eşleşmiş cihazlar' kartı YOK ve liste istenmez", async () => {
  const eski = serviceConfig.apiBaseUrl;
  serviceConfig.apiBaseUrl = "http://127.0.0.1:8000";
  (apiGet as jest.Mock).mockClear();
  try {
    const u = await ciz();
    expect(u.queryByText(t("ayarlar.eslesmisCihazlar.baslik"))).toBeNull();
    expect((apiGet as jest.Mock).mock.calls.map((c) => c[0])).not.toContain("/auth/eslesmis-cihazlar");
    expect(u.queryByLabelText(t("ayarlar.eslestirme.uzakBaglanEtiketi"))).toBeTruthy(); // bölüm çizildi (kod girişi kutusu) — boş ekran değil
  } finally {
    serviceConfig.apiBaseUrl = eski;
  }
});
