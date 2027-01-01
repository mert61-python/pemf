// Author: mertaygn, cglrgrkn
/**
 * AppShell — KABUK DAVRANIŞI: ray · klavye · kısa ekran   [S2/S4/S5/S6, 2026-09-04 denetimi]
 * ==========================================================================================
 * ÖLÇÜLEN DURUM (denetim öncesi):
 *  · Kabuk yalnız `isDesktop` okuyordu: 768 px tablette ve 700 px'lik PC penceresinde 240 px'lik
 *    TAM kenar çubuğu çiziliyor, içeriğe 352 px kalıyordu. Ara kabuk (ikon rayı) yoktu.
 *  · Klavye açılınca alt bar klavyenin üstüne biniyor, ACİL DURDUR düğmesi klavyenin ALTINDA
 *    kalıyordu — hasta güvenliği düğmesi form doldururken erişilemez oluyordu.
 *  · Yatay telefonda (428 px yükseklik) başlık + alt başlık + alt bar ekranın yarısını yiyordu.
 *  · Alt bar etiketi 'Akıllı Teşhis' 5 slotta 320-360 px'te kırpılıyordu (UX-078'den beri menü adı "Yapay zekâ"; UX-072'den beri kısa ad
 *    sözleşmesi araştırmanın alt barındaki "Deney (AI Pro)" → "Deney" ile sınanır). Alt barın varlığı `kabuk-alt-menu` kimliğiyle sınanır
 *    (UX-072: kenar çubuğunda da "Daha Fazla" grubu var — etiket artık alt barın işareti değil).
 *
 * BURADA KİLİTLENEN SÖZLEŞME:
 *  1. shellKind === "rail" → alt bar YOK; kenar çubuğunda simge + KISA ad (UX-108, 22-12 — eskiden metinsizdi), accessibilityLabel TAM ad.
 *  2. Klavye açık + native → alt bar UNMOUNT, ACİL DURDUR klavyenin ÜSTÜNE taşınır (GİZLENMEZ).
 *  3. Web'de klavye bayrağı alt barı kaldırmaz (RNW klavye olayı yaymaz; `isNative` kapısı).
 *  4. isShort → alt başlık gizlenir, ACİL DURDUR kompakt çizilir.
 *  5. Alt barda KISA etiket görünür; ekran okuyucu etiketi TAM kalır.
 *
 * ⚠️ MUTASYON: `desktop = shellKind !== "bottom"` yerine `isDesktop` konursa 1. vaka; `isNative`
 * kapısı silinirse 3. vaka; `bottomOffset` içindeki `klavye.acik` dalı silinirse 2. vaka KIRILIR.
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
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// ACİL DURDUR çizilmek yerine ALDIĞI PROPS kaydedilir: konum/kompaktlık sözleşmesi düğmenin
// kendi testinde değil, KABUĞUN kararında yaşıyor.
const mockGesProps: { bottomOffset?: number; compact?: boolean }[] = [];
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: { bottomOffset?: number; compact?: boolean }) => {
    mockGesProps.push(p);
    return null;
  },
}));

let mockKlavye = { acik: false, yukseklik: 0 };
jest.mock("@/hooks/useKeyboard", () => ({
  useKeyboard: () => mockKlavye,
  KAV_BEHAVIOR_PENCERE: undefined,
}));

let mockKabuk: "bottom" | "rail" | "sidebar" = "bottom";
let mockEkstra: Record<string, unknown> = {};
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    const taban =
      mockKabuk === "sidebar" ? m.sahteMasaustu() : mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
    return { ...taban, ...mockEkstra };
  },
}));

jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: 0,
    reconnect: jest.fn(),
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Keyboard, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { act, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { openWindow } from "@/components/ui/openWindows";

const setup = () =>
  render(
    <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>
  );

/** Kabuğun ACİL DURDUR'a verdiği son props. */
const sonGes = () => mockGesProps[mockGesProps.length - 1];

beforeEach(() => {
  mockGesProps.length = 0;
  mockKlavye = { acik: false, yukseklik: 0 };
  mockKabuk = "bottom";
  mockEkstra = {};
  mockMod = "veterinarian";
});

describe("kabuk türü", () => {
  it("telefon (bottom): alt bar ve 'Daha Fazla' çizilir", () => {
    const u = setup();
    expect(u.getByTestId("kabuk-alt-menu")).toBeTruthy();
    expect(u.getByLabelText("Daha Fazla")).toBeTruthy();
  });

  it("KRİTİK: ray (768 px tablet / dar PC penceresi) alt bar ÇİZMEZ — telefon kabuğu değildir", () => {
    mockKabuk = "rail";
    const u = setup();
    expect(u.queryByTestId("kabuk-alt-menu")).toBeNull();
  });

  it("KRİTİK: rayda ekran okuyucu etiketi TAM kalır (UX-108: görünen ad kısa — AppShell.UX108.railShort.test.tsx)", () => {
    mockKabuk = "rail";
    mockMod = "researcher";
    const u = setup();
    expect(u.getByLabelText("Ana Ekran")).toBeTruthy(); // erişilebilirlik korunur
    expect(u.getByLabelText("Deney (AI Pro)")).toBeTruthy(); // görünen "Deney", sesli okuma tam ad
  });

  it("sidebar (geniş PC): kenar çubuğu METİNLİ, alt bar yok", () => {
    mockKabuk = "sidebar";
    const u = setup();
    expect(within(u.getByTestId("menu-dashboard")).getByText("Ana Ekran")).toBeTruthy();
    expect(u.queryByTestId("kabuk-alt-menu")).toBeNull();
  });
});

describe("HASTA GÜVENLİĞİ — klavye açıkken ACİL DURDUR", () => {
  it("KRİTİK: klavye açılınca alt bar kalkar ama ACİL DURDUR klavyenin ÜSTÜNE taşınır", () => {
    mockKlavye = { acik: true, yukseklik: 320 };
    const u = setup();
    expect(u.queryByTestId("kabuk-alt-menu")).toBeNull(); // alt bar unmount
    expect(sonGes().bottomOffset).toBe(320); // düğme GİZLENMEDİ, klavyenin üstünde
  });

  it("KRİTİK (GE-5): yan çevrik telefonda da klavyenin üstünde; yüzen klavyenin eksi yüksekliği düğmeyi aşağı indirmez", () => {
    mockKabuk = "rail";
    mockKlavye = { acik: true, yukseklik: 210 };
    setup().unmount();
    expect(sonGes().bottomOffset).toBe(210);
    mockKabuk = "bottom";
    mockKlavye = { acik: true, yukseklik: -48 };
    setup();
    expect(sonGes().bottomOffset).toBe(0);
  });

  it("sayfada yazılan kutu: kaydırma alanı odak ve yerleşim haberini alır (T25, hasta formu)", () => {
    const u = setup();
    const area = u.UNSAFE_getAllByType(ScrollView).find((n) => n.props.keyboardShouldPersistTaps === "handled" && n.props.onMomentumScrollEnd)!;
    const visible = jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
    const focused = jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue(null as never);
    act(() => { area.props.onFocus(); });
    expect(focused).not.toHaveBeenCalled(); // alan daralmadan ölçülmez
    act(() => { area.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 280 } } }); });
    expect(focused).toHaveBeenCalledTimes(1);
    visible.mockRestore();
    focused.mockRestore();
  });

  it("KRİTİK (GE-7): pencere açıkken klavye haberi arkadaki sayfayı kaydırmaz; pencere kapanınca yeniden kaydırır", () => {
    jest.useFakeTimers();
    const shown: (() => void)[] = [];
    const add = jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: () => void) => {
      if (name === "keyboardDidShow") shown.push(f);
      return { remove: () => void shown.splice(shown.indexOf(f) >>> 0, 1) };
    }) as never);
    const focused = jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue(null as never);
    const reads = () => { focused.mockClear(); act(() => { [...shown].forEach((f) => f()); jest.advanceTimersByTime(1000); }); return focused.mock.calls.length; };
    try {
      setup();
      expect(reads()).toBe(1);
      let close!: () => void;
      act(() => { close = openWindow({}); });
      expect(reads()).toBe(0);
      act(() => close());
      expect(reads()).toBe(1);
    } finally {
      add.mockRestore();
      focused.mockRestore();
      jest.useRealTimers();
    }
  });

  it("klavye kapalıyken düğme alt barın üstünde durur (ofset > 0)", () => {
    const u = setup();
    expect(u.getByLabelText("Daha Fazla")).toBeTruthy();
    expect(sonGes().bottomOffset).toBeGreaterThan(0);
  });

  it("KRİTİK: WEB'de klavye bayrağı alt barı KALDIRMAZ (RNW klavye olayı yaymaz)", () => {
    mockKlavye = { acik: true, yukseklik: 320 };
    mockEkstra = { isNative: false, isWeb: true };
    const u = setup();
    expect(u.getByLabelText("Daha Fazla")).toBeTruthy();
  });

  it("masaüstünde alt bar yok → ofset 0", () => {
    mockKabuk = "sidebar";
    setup();
    expect(sonGes().bottomOffset).toBe(0);
  });
});

describe("kısa ekran (yatay telefon)", () => {
  it("KRİTİK: isShort → üst çubuk alçalır ve ACİL DURDUR kompakt çizilir; sayfanın adı kalır", () => {
    const yukseklik = (u: ReturnType<typeof setup>) => StyleSheet.flatten(u.getByTestId("kabuk-baslik-satir").props.style).minHeight as number;
    const olagan = setup();
    const once = yukseklik(olagan);
    expect(sonGes().compact).toBe(false);
    olagan.unmount();
    mockEkstra = { isShort: true, isLandscape: true, isLandscapePhone: true };
    const u = setup();
    expect(yukseklik(u)).toBeLessThan(once);
    expect(yukseklik(u)).toBeGreaterThanOrEqual(44);
    expect(sonGes().compact).toBe(true);
    expect(within(u.getByTestId("kabuk-baslik-sol")).getByText("Ana Ekran")).toBeTruthy();
  });
});

describe("alt bar etiketleri", () => {
  it("KRİTİK: görünen metin KISALIR, ekran okuyucu etiketi TAM kalır", () => {
    mockMod = "researcher"; // UX-072: alt barında "Deney (AI Pro)" var (veterinerin adları zaten kısa)
    const u = setup();
    expect(u.getByText("Deney")).toBeTruthy(); // 5 slotta sığan kısa ad
    expect(u.queryByText("Deney (AI Pro)")).toBeNull();
    expect(u.getByLabelText("Deney (AI Pro)")).toBeTruthy(); // sesli okuma tam ad
  });

  it("kısa karşılığı olmayan rota tam adıyla yazılır", () => {
    const u = setup();
    expect(within(u.getByTestId("menu-dashboard")).getByText("Ana Ekran")).toBeTruthy();
  });

  // [S6 adım 3] Alt bar etiketi rf(10) idi: 320 px'te (ölçek 0,85) 9 px'e düşüyor, %125 DPI'lı
  // PC ekranında ve yaşlı gözünde okunmuyordu. Taban 11 px (typography.small).
  it("KRİTİK: alt bar etiketi 14 px (tasarım s. 140), 11 px tabanının altına inmez", () => {
    const u = setup();
    const stil = StyleSheet.flatten(within(u.getByTestId("menu-dashboard")).getByText("Ana Ekran").props.style) as { fontSize: number };
    expect(stil.fontSize).toBe(14);
    expect(stil.fontSize).toBeGreaterThanOrEqual(11);
  });
});
