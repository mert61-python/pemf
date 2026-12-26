// Author: mertaygn, cglrgrkn
/**
 * INC-A-62 (9) (TD-3 + TD-4) — `PemfApp.MainRouter` BAĞLARI, GERÇEK AppNavProvider + öğretici sağlayıcısı / katmanı + tanıtım deposuyla:
 *  - TD-3 (INC-A-56 (1), yayını tıkayan madde): `<AppNavProvider profil={userMode}>` — bağ düşerse ev sahibinde kendiliğinden seçilen hayvan
 *    başka profilde seçili kalır ve Başlat kapısı açık gelir (öteki testler `profil`i ELLE verir, bağı ölçmez).
 *  - TD-4: ekranlar tanıtım nesliyle YENİDEN KURULUR — tanıtımda yüklenen örnek liste kapanınca ekranda kalmaz (geç gelen veri).
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import type { Bolum } from "@/ogretici/motor";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

let mockAuth: any;
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuth,
  AuthProvider: ({ children }: any) => children,
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { activeTreatment: { isActive: false }, coils: [] } }),
  LiveDataProvider: ({ children }: any) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: any) => children }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => null,
  OperatorProvider: ({ children }: any) => children,
}));
// Kabuk: profil menüsü (gerçek AppShell'deki `setUserMode(p.mode)` ile AYNI çağrı) + içerik.
jest.mock("@/components/ui/AppShell", () => {
  const R = require("react");
  const { Pressable: P, Text: T, View: V } = require("react-native");
  const { useUserMode } = require("@/context/UserModeContext");
  return {
    AppShell: ({ children }: any) => {
      const { setUserMode } = useUserMode();
      return R.createElement(
        V,
        null,
        R.createElement(P, { onPress: () => setUserMode("researcher"), accessibilityLabel: "Araştırma profiline geç" },
          R.createElement(T, null, "profil-menusu")),
        R.createElement(P, { onPress: () => setUserMode("veterinarian"), accessibilityLabel: "Veteriner profiline geç" },
          R.createElement(T, null, "profil-menusu-vet")),
        children,
      );
    },
  };
});
let mockKurulum = 0;
jest.mock("@/screens/DashboardScreen", () => {
  const R = require("react");
  const { Pressable: P, Text: T, View: V } = require("react-native");
  const { useAppNav } = require("@/context/AppNavContext"); // GERÇEK sağlayıcı
  return {
    DashboardScreen: () => {
      const { selectedPatient, setSelectedPatient } = useAppNav();
      R.useEffect(() => {
        mockKurulum += 1;
      }, []);
      return R.createElement(V, null,
        R.createElement(T, { testID: "secili" }, selectedPatient ? selectedPatient.name : "yok"),
        R.createElement(P, { accessibilityLabel: "Kendiliğinden seç", onPress: () => setSelectedPatient({ id: "u-mia", name: "Mia", species: "Kedi", kendiliginden: "veterinarian" }) }));
    },
  };
});
jest.mock("@/screens/WelcomeScreen", () => {
  const R = require("react");
  const { Pressable: P, Text: T } = require("react-native");
  const { useUserMode } = require("@/context/UserModeContext");
  return {
    WelcomeScreen: () => {
      const { setUserMode } = useUserMode();
      return R.createElement(P, { onPress: () => setUserMode("veterinarian"), accessibilityLabel: "Veteriner seç" },
        R.createElement(T, null, "profil-secimi"));
    },
  };
});
jest.mock("@/screens/AuthScreen", () => {
  const R = require("react");
  const { Text: T } = require("react-native");
  return { AuthScreen: () => R.createElement(T, null, "giris-ekrani") };
});

import { AuthGate } from "@/PemfApp";
import { ToastProvider } from "@/components/ui/ToastProvider"; // üründe app/_layout.tsx en dışta sarar (dil sorusu kullanır)

beforeEach(() => {
  mockKurulum = 0;
  mockAuth = { session: { email: "a@klinik.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
  defteriBosalt();
});

async function veterinerde() {
  const u = render(<ToastProvider><AuthGate /></ToastProvider>);
  fireEvent.press(u.getByLabelText("Veteriner seç"));
  await act(async () => {});
  expect(mockKurulum).toBe(1);
  return u;
}
const secili = (u: ReturnType<typeof render>) => u.getByTestId("secili").props.children;

it("KRİTİK TD-3: kendiliğinden seçilen hasta profil menüsüyle geçilen profilde GEÇERSİZ (PemfApp bağı)", async () => {
  const u = await veterinerde();
  fireEvent.press(u.getByLabelText("Kendiliğinden seç"));
  expect(secili(u)).toBe("Mia");
  fireEvent.press(u.getByLabelText("Araştırma profiline geç"));
  await act(async () => {});
  expect(secili(u)).toBe("yok");
});

it("KRİTİK TD-4: tanıtım açılınca VE kapanınca ekran yeniden kurulur; adım değişince kurulmaz", async () => {
  const bolum: Bolum = {
    id: "deneme", baslik: () => "ogretici.oneri.baslik", ekranlar: [],
    adimlar: [
      { id: "a1", ekran: null, hedef: null, metin: () => "bir", beklenen: "ileri" },
      { id: "a2", ekran: null, hedef: null, metin: () => "iki", beklenen: "ileri" },
    ],
  };
  bolumKaydet("veterinarian", "masaustu", bolum); // jest penceresi dar sayılır (telefon) → iki cihaza da
  bolumKaydet("veterinarian", "telefon", bolum);
  const u = await veterinerde();
  await act(async () => {
    fireEvent.press(u.getByTestId("ogretici-oneri-basla"));
  });
  await act(async () => {
    fireEvent.press(u.getByTestId("ogretici-dil-tr"));
  });
  expect(tanitimDeposu.acikMi()).toBe(true);
  expect(mockKurulum).toBe(2);
  fireEvent.press(u.getByTestId("ogretici-ileri"));
  expect(mockKurulum).toBe(2);
  await act(async () => {
    fireEvent.press(u.getByTestId("ogretici-cik"));
  });
  expect(tanitimDeposu.acikMi()).toBe(false);
  expect(mockKurulum).toBe(3);
});
