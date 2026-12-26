// Author: mertaygn, cglrgrkn
/**
 * INC-D-76 (1) (Y719 · K-d55, D:G6b) — telefon bildirimi kancası uygulamaya TAKILI mı: canlı bağlantıdan gelen `cihaz_bildirimi` iletisi
 * GERÇEK kanca + süzgeç + köprü üzerinden telefonun bildirim modülüne ulaşır (yalnız en alttaki expo modülü sahte). Kanca hiçbir ekrana
 * takılı değilken Ayarlar › Bildirimler vardı ama telefon HİÇ bildirim göstermiyordu; kancanın kendi testleri bunu göremez.
 */
import { Platform, Text } from "react-native";

jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
const mockWs: { ileti?: (m: unknown) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (ileti: (m: unknown) => void) => {
    mockWs.ileti = ileti;
    return () => undefined;
  },
}));
let mockAppStateBozuk = false;
jest.mock("@/hooks/useSayfaGorunur", () => ({
  useSayfaGorunur: () => {
    if (mockAppStateBozuk) throw new Error("kanca bozuk");
    return false;
  },
}));
const mockZamanla = jest.fn(async (..._a: unknown[]) => "x");
jest.mock("expo-notifications", () => ({
  AndroidImportance: { HIGH: 6, DEFAULT: 5, LOW: 4 },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: async () => null,
  scheduleNotificationAsync: (...a: unknown[]) => mockZamanla(...a),
  cancelScheduledNotificationAsync: async () => undefined,
  dismissNotificationAsync: async () => undefined,
  getPermissionsAsync: async () => ({ granted: true, status: "granted" }),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import { __koprusuSifirla } from "@/services/bildirimKoprusu";

const asilOS = Platform.OS;
const platform = (os: string) => Object.defineProperty(Platform, "OS", { value: os, configurable: true });

let profilSec: (m: UserMode) => void = () => undefined;
function ProfilSecici() {
  const { setUserMode, userMode } = useUserMode();
  profilSec = setUserMode;
  return <Text testID="uygulama-icerigi">{userMode ?? "profil yok"}</Text>; // ekranların + ACİL DURDUR'un yerini tutar
}
/** Uygulamadaki sıra: canlı veri sağlayıcısı EN DIŞTA, profil sağlayıcısı onun içinde (`PemfApp`). */
const uygulama = () =>
  render(
    <LiveDataProvider>
      <UserModeProvider>
        <ProfilSecici />
      </UserModeProvider>
    </LiveDataProvider>,
  );
const bekle = () => act(async () => undefined);
const acilDurdur = (kimlik: string) => ({
  type: "cihaz_bildirimi",
  data: { kimlik, tur: "ACIL-DURDUR", kanal: "guvenlik", mesajlar: { tr: "Acil durdurma uygulandı", en: "Emergency stop applied" }, tekrar: 1 },
});
const gelen = async (m: unknown) => {
  await act(async () => mockWs.ileti?.(m));
  await bekle();
};

beforeEach(async () => {
  await AsyncStorage.clear();
  mockWs.ileti = undefined;
  mockZamanla.mockClear();
  mockAppStateBozuk = false;
  __koprusuSifirla();
});
afterEach(() => platform(asilOS));

it("KRİTİK: Android uygulamasında canlı bağlantıdan gelen güvenlik haberi telefon bildirimine dönüşür", async () => {
  platform("android");
  const h = uygulama();
  await bekle();
  act(() => profilSec("veterinarian"));
  await gelen(acilDurdur("k-1"));
  expect(mockZamanla).toHaveBeenCalledTimes(1);
  expect(mockZamanla.mock.calls[0][0]).toMatchObject({
    identifier: "pemf-k-1",
    content: { body: "Acil durdurma uygulandı" },
    trigger: { channelId: "pemf-guvenlik" },
  });
  h.unmount();
});

it("KRİTİK (BLD-K, geç gelen profil): profil seçilmeden ve ev sahibinde GİTMEZ; sonradan seçilen profil hemen geçerli", async () => {
  platform("android");
  const h = uygulama();
  await bekle();
  await gelen(acilDurdur("k-1")); // karşılama ekranı: profil yok
  act(() => profilSec("pet_owner"));
  await gelen(acilDurdur("k-2"));
  expect(mockZamanla).not.toHaveBeenCalled();
  act(() => profilSec("researcher"));
  await gelen(acilDurdur("k-3"));
  act(() => profilSec("pet_owner"));
  await gelen(acilDurdur("k-4"));
  expect(mockZamanla.mock.calls.map(([i]) => (i as { identifier: string }).identifier)).toEqual(["pemf-k-3"]);
  h.unmount();
});

it("tarayıcıda / masaüstünde kanca TAKILMAZ (zil aynen)", async () => {
  platform("web");
  mockAppStateBozuk = true; // kanca çizilseydi düşer ve günlüğe yazardı
  const hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const h = uygulama();
  await bekle();
  act(() => profilSec("veterinarian"));
  await gelen(acilDurdur("k-1"));
  expect(mockZamanla).not.toHaveBeenCalled();
  expect(hata).not.toHaveBeenCalledWith(expect.stringContaining("telefon bildirimi kancası düştü"), expect.anything());
  hata.mockRestore();
  h.unmount();
});

it("KRİTİK: bildirim kancası düşerse uygulama (ekranlar + ACİL DURDUR) AYAKTA kalır, yalnız telefon bildirimi susar", async () => {
  platform("android");
  mockAppStateBozuk = true;
  const hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
  let h!: ReturnType<typeof uygulama>;
  expect(() => { h = uygulama(); }).not.toThrow();
  await bekle();
  expect(h.queryByTestId("uygulama-icerigi")?.props.children).toBe("profil yok"); // INC-D-81 (6) TD-2: içerik gerçekten ÇİZİLİ
  act(() => profilSec("veterinarian"));
  expect(h.queryByTestId("uygulama-icerigi")?.props.children).toBe("veterinarian"); // ve canlı (yeniden çiziliyor)
  await gelen(acilDurdur("k-1"));
  expect(mockZamanla).not.toHaveBeenCalled();
  expect(hata).toHaveBeenCalledWith(expect.stringContaining("telefon bildirimi kancası düştü"), expect.any(Error));
  hata.mockRestore();
  h.unmount();
});
