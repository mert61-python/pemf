// Author: mertaygn, cglrgrkn
/**
 * UX-100 (istem 134 UX2, kod) — "Geri tuşuna bastım, uygulama kapandı." Uygulama tek rota; ekranlar `useState` ile değişiyor, `BackHandler`
 * HİÇ yoktu → Seans Geçmişi / Ayarlar'da geri = uygulamadan çıkış (Android 12+ arkaya alır, eskilerde kapatır → dönüşte profil seçimi).
 * KARAR (LISTE §2 UX-100): açık pencere → kapanır (RN Modal `onRequestClose` — kabuğun pencereleri zaten bağlı); alt ekran → profilin ANA
 * ekranı (veteriner / araştırma: Ana Ekran, ev sahibi: Yapay zekâ — `varsayilanRota`); ana ekranda ilk basış "Çıkmak için tekrar basın",
 * 2 sn içinde ikinci basış sisteme bırakılır (çıkış). TR + EN.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
const mockTost = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { BackHandler, Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import type { RouteKey } from "@/types/domain";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
let dinleyiciler: (() => boolean | null | undefined)[] = [];
let kayit: jest.SpyInstance;
let saat: jest.SpyInstance;
let simdi = 1_000_000;

beforeEach(() => {
  mockMod = "veterinarian";
  mockTost.mockClear();
  dinleyiciler = [];
  simdi = 1_000_000;
  saat = jest.spyOn(Date, "now").mockImplementation(() => simdi);
  kayit = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_ad, f) => {
    dinleyiciler.push(f as () => boolean);
    return { remove: () => { dinleyiciler = dinleyiciler.filter((x) => x !== f); } };
  });
});
afterEach(async () => {
  kayit.mockRestore();
  saat.mockRestore();
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

const ciz = (rota: RouteKey) => {
  const git = jest.fn();
  const u = render(
    <AppShell activeRoute={rota} title="T" subtitle="S" onRouteChange={git}>
      <Text>içerik</Text>
    </AppShell>,
  );
  return { u, git };
};
/** Sistemin geri olayı: SON kaydolan dinleyiciden başlar (Android sözleşmesi). */
const geri = () => {
  let ele = false;
  act(() => { ele = dinleyiciler.slice().reverse().some((f) => f() === true); });
  return ele;
};

describe("UX-100 — Android geri tuşu", () => {
  it("KRİTİK: alt ekranda (Seans Geçmişi) geri → Ana Ekran; uygulama KAPANMAZ", () => {
    const { git } = ciz("history");
    expect(geri()).toBe(true);
    expect(git).toHaveBeenCalledWith("dashboard");
  });

  it("KRİTİK: ev sahibinde alt ekrandan (Ayarlar) geri → profilin ana ekranı (Yapay zekâ)", () => {
    mockMod = "pet_owner";
    const { git } = ciz("settings");
    expect(geri()).toBe(true);
    expect(git).toHaveBeenCalledWith("ai");
  });

  it("KRİTİK: ana ekranda ilk basış 'Çıkmak için tekrar basın' der, KAPANMAZ; 2 sn içinde ikinci basış sisteme bırakılır", () => {
    const { git } = ciz("dashboard");
    expect(geri()).toBe(true);
    expect(git).not.toHaveBeenCalled();
    expect(mockTost).toHaveBeenCalledWith("Çıkmak için geri tuşuna tekrar basın", "info");
    simdi += 1500;
    expect(geri()).toBe(false);
  });

  it("ana ekranda 2 sn'den sonraki basış yeniden uyarır (yanlışlıkla çıkış yok)", () => {
    ciz("dashboard");
    geri();
    simdi += 2500;
    expect(geri()).toBe(true);
    expect(mockTost).toHaveBeenCalledTimes(2);
  });

  it("İngilizce uyarı", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    ciz("dashboard");
    geri();
    expect(mockTost).toHaveBeenCalledWith("Press back again to exit", "info");
  });

  it("kabuk sökülünce dinleyici kalkar", () => {
    const { u } = ciz("history");
    u.unmount();
    expect(dinleyiciler).toHaveLength(0);
  });
});

// INC-A-8 (erken inceleme A-PLT-5, DÜŞÜK · UX-100): ekranda HATA tostu varken ToastProvider info tostunu yutar (kritik uyarı ezilmez) ama
// kabuk 2 sn'lik çıkış penceresini YİNE açıyordu → uyarı görünmeden ikinci basış uygulamadan çıkıyordu. Uyarı GÖSTERİLMEDİYSE pencere açılmaz.
describe("INC-A-8 — 'tekrar basın' uyarısı görünmediyse çıkış penceresi açılmaz", () => {
  it("KRİTİK: uyarı hata tostunca yutuldu (showToast false) → ikinci basış ÇIKMAZ, uyarı yeniden denenir", () => {
    ciz("dashboard");
    mockTost.mockReturnValueOnce(false);
    expect(geri()).toBe(true);
    expect(geri()).toBe(true); // pencere açılmadı → yine uyarı
    expect(mockTost).toHaveBeenCalledTimes(2);
    expect(geri()).toBe(false); // ikinci uyarı göründü → 2 sn içinde çıkış
  });
});
