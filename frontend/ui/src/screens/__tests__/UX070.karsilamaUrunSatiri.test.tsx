// Author: mertaygn, cglrgrkn
/**
 * UX-070 (Y562, LİSTE-243-TAMAM) — profil (karşılama) ekranı ürünün NE olduğunu söyler ve internetsizken korkutmaz.
 * ÖLÇÜLEN KUSUR (istem 134 V-acilis-01-profil-sec): yalnız "PEMF Sistemine Hoş Geldiniz" — ürün tanımı yok; internet yokken rozet
 * "Abonelik doğrulanamadı (internet yok)" (ödeme yüzeyi uykudayken, Y58'in yazısı). Öneri (sahip onaylı): alt başlık "Hayvanlar için
 * manyetik alan seans cihazı ve yapay zekâ ön değerlendirmesi"; çevrimdışı rozet yalnız "İnternet yok — çalışmaya devam eder".
 * Y58'in ÖZÜ KORUNUR: hak doğrulanamadıysa yer tutucu "Başlangıç" / deneme, "Gerçek-zamanlı" ve "eklenti gerektirir" iddiası YOK.
 * ⚠️ MUTASYON: ürün satırı silinirse, çevrimdışı rozet yeniden "abonelik" derse ya da yer tutucu hak görünürse KIRMIZI.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "govde",
}));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopMandalBandi", () => ({ EstopMandalBandi: () => null }));
// Y184: Karşılama'daki dil seçici `useToast` kullanır (uygulamada `app/_layout.tsx` ToastProvider her rotayı sarar).
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
let mockHak: Record<string, unknown> = {};
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => mockHak }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const YER_TUTUCU = { tier: "baslangic", trialing: true, trialDaysLeft: 14, realtime: true, research: false };
const depo = { setItem: async () => undefined };
afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("UX-070 — ürün satırı + çevrimdışı rozet", () => {
  it("KRİTİK: ürün ne — alt başlık her zaman görünür (TR)", () => {
    mockHak = { ...YER_TUTUCU, dogrulanamadi: false };
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("Hayvanlar için manyetik alan seans cihazı ve yapay zekâ ön değerlendirmesi")).toHaveLength(1);
  });

  it("KRİTİK: internet yokken rozet 'İnternet yok — çalışmaya devam eder' — 'Abonelik doğrulanamadı' ve yer tutucu hak YOK (Y58 özü)", () => {
    mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: "ag" }; // INC-D-14: internetsiz senaryo
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("İnternet yok — çalışmaya devam eder")).toHaveLength(1);
    expect(u.queryByText(/Abonelik doğrulanamadı/)).toBeNull();
    expect(u.queryByText(/Deneme · |Başlangıç/)).toBeNull();
    expect(u.queryByText("Analizler sıra beklemeden yapılır")).toBeNull();
    expect(u.queryByText("Araştırma eklentisi gerektirir")).toBeNull();
  });

  it("KARŞIT: hak biliniyorsa rozet bugünkü gibi (deneme) — internet satırı YOK", () => {
    mockHak = { ...YER_TUTUCU, dogrulanamadi: false };
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("Deneme · 14 gün kaldı")).toHaveLength(1);
    expect(u.queryByText("İnternet yok — çalışmaya devam eder")).toBeNull();
  });

  it("EN: ürün satırı ve çevrimdışı rozet İngilizce", async () => {
    await act(async () => {
      await dilSec("en", depo);
    });
    mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: "ag" }; // INC-D-14: internetsiz senaryo
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("Magnetic field session device for animals, with AI preliminary assessment")).toHaveLength(1);
    expect(u.queryAllByText("No internet — keeps working")).toHaveLength(1);
  });
});
