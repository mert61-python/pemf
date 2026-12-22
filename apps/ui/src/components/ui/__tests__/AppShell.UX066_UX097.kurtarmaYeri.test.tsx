// Author: mertaygn, cglrgrkn
/**
 * UX-066 / UX-096 / UX-097 (Y562 karar 7, istem 136 G5-K) — KABUĞUN kurtarma bandı yerleşim kararı.
 * ÖLÇÜLEN (istem 134 UX2): telefonda bant içerik kaydırıcısının DIŞINDA, her ekranda 270 px (%33); klavye açılınca (300 px) içerik ~110 px'e
 * iniyor, belirti formunda "Yaş" / yeni hasta formunda "Hasta Adı" kutusu görünmüyordu (UX-097).
 * SÖZLEŞME:
 *  1. Cihazın kendi ekranında (backend bu makinede) bant içeriğin ÜSTÜNDE kalır ("bilgisayarda AYNEN"), kabuk etkin rotayı verir
 *     (bant yalnız Ana Ekran + Ayarlar'da çizilir — bileşen kapısı RecoveryCodeBanner.UX066…).
 *  2. Telefon / LAN ekranında bant İÇERİĞİN içinde (kaydırmayla gider); kabuk klavye durumunu verir — profil VERMEZ (INC-A-3: satır
 *     HER PROFİLDE, Y562 karar 7 (a)).
 *  3. UX-097 KAPISI: klavye açıkken (yerel uygulama) alt menü YOK ve telefon satırı gizli — kutu + alanlar görünür kalır.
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
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockYerel = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockYerel }));
type BantProps = { rota?: string; evSahibi?: unknown; klavyeAcik?: boolean };
const mockBant: BantProps[] = [];
jest.mock("@/components/domain/RecoveryCodeBanner", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    RecoveryCodeBanner: (p: BantProps) => {
      mockBant.push(p);
      return <Text testID="kurtarma-bant">bant</Text>;
    },
  };
});
let mockKlavye = { acik: false, yukseklik: 0 };
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => mockKlavye, KAV_BEHAVIOR_PENCERE: undefined, KAV_BEHAVIOR_MODAL: undefined }));
let mockMasaustu = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockMasaustu ? m.sahteMasaustu() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { ScrollView, Text } from "react-native";
import { render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const ciz = () =>
  render(
    <AppShell activeRoute="patients" title="T" subtitle="S" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>,
  );
/** Kabuğun içerik kaydırıcısı (ekran içeriğini taşıyan ScrollView). */
const icerik = (u: ReturnType<typeof render>) =>
  u.UNSAFE_getAllByType(ScrollView).find((s) => within(s).queryByText("içerik") !== null)!;
const son = () => mockBant[mockBant.length - 1];

beforeEach(() => {
  mockBant.length = 0;
  mockYerel = true;
  mockMasaustu = true;
  mockMod = "veterinarian";
  mockKlavye = { acik: false, yukseklik: 0 };
});

describe("UX-066 — cihazın kendi ekranında bant içeriğin ÜSTÜNDE, rota verilir", () => {
  it("KRİTİK: bant içerik kaydırıcısının DIŞINDA ve etkin rotayı alır", () => {
    const u = ciz();
    expect(u.queryAllByTestId("kurtarma-bant")).toHaveLength(1);
    expect(within(icerik(u)).queryByTestId("kurtarma-bant")).toBeNull();
    expect(son().rota).toBe("patients");
  });
});

describe("UX-096 — telefon / LAN ekranında bant İÇERİKTE (kaydırmayla gider)", () => {
  it("KRİTİK: bant içerik kaydırıcısının İÇİNDE, tek örnek; klavye bilgisi verilir, ev sahibine gizleme YOK (INC-A-3)", () => {
    mockYerel = false;
    mockMasaustu = false;
    mockMod = "pet_owner";
    const u = ciz();
    expect(u.queryAllByTestId("kurtarma-bant")).toHaveLength(1);
    expect(within(icerik(u)).queryByTestId("kurtarma-bant")).not.toBeNull();
    expect(son()).toEqual(expect.objectContaining({ rota: "patients", klavyeAcik: false }));
    expect(son()?.evSahibi).toBeUndefined();
  });
});

describe("UX-097 KAPISI — klavye açıkken kutu görünür kalır", () => {
  it("KRİTİK: klavye açıkken (yerel uygulama, telefon) alt menü YOK ve banda klavye bilgisi gider", () => {
    mockYerel = false;
    mockMasaustu = false;
    mockKlavye = { acik: true, yukseklik: 300 };
    const u = ciz();
    expect(u.queryByLabelText("Daha Fazla")).toBeNull();
    expect(son().klavyeAcik).toBe(true);
  });
});
