// Author: mertaygn, cglrgrkn
/**
 * INC-A-58 (2) — kabukta "?" ve profil menüsünde "Tanıtımlar". GERÇEK: AppShell + öğretici sağlayıcısı + depo. Sahte: ağ, canlı veri, oturum.
 * Dar ekranda (telefon) "?" başlık satırının SAĞINDA (alttaki düğme satırı dolu), genişte sağ blokta — her ikisinde TEK örnek.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockDar = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockDar ? m.sahteTelefon({ width: 360, contentWidth: 312 }) : m.sahteMasaustu({ width: 1366, height: 768 });
  },
}));
let mockMandal = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false }, estopMandali: { aktif: mockMandal } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "a@b.com" } }) }));
let mockOp: Record<string, unknown> | null = null;
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp, AUTO_LOCK_MS: 600000 }));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import type { RouteKey } from "@/types/domain";

let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const ciz = async (rota: RouteKey = "dashboard") => {
  const u = render(
    <OgreticiProvider>
      <AppShell activeRoute={rota} onRouteChange={jest.fn()}>
        <Text>içerik</Text>
      </AppShell>
      <Yakala />
    </OgreticiProvider>,
  );
  await act(async () => {});
  return u;
};
const bolum = (id: string, ekranlar: RouteKey[]) => {
  for (const cihaz of ["telefon", "masaustu"] as const)
    bolumKaydet("veterinarian", cihaz, { id, baslik: () => `Bölüm ${id}`, ekranlar, adimlar: [{ id: `${id}.1`, ekran: null, hedef: null, metin: () => "x", beklenen: "ileri" }] });
};
const menuyuAc = (u: Awaited<ReturnType<typeof ciz>>) => act(async () => void fireEvent.press(u.getByLabelText("Profil değiştir")));

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  mockDar = true;
  mockMandal = false;
  defteriBosalt();
  bolum("v1", ["dashboard"]);
  bolum("v2", ["patients"]);
});
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("bilgisayar: '?' bir kez, sağ blokta; basınca bu ekranın bölümü oynar", async () => {
  mockDar = false;
  const u = await ciz();
  expect(u.queryAllByTestId("ogretici-soru")).toHaveLength(1);
  expect(within(u.getByTestId("kabuk-baslik-sag")).queryAllByTestId("ogretici-soru")).toHaveLength(1);
  await act(async () => void fireEvent.press(u.getByTestId("ogretici-soru")));
  expect(o!.durum.bolum?.id).toBe("v1");
  expect(u.queryAllByTestId("ogretici-soru")).toHaveLength(0);
});

// Onaylı tasarım (s. 140): telefonun üst çubuğunda "?" yok → DA-38'in şikâyeti ("'?' sayfa adını bölüyor") kökünden kalkar; bu ekranın
// tanıtımı profil menüsündeki "Tanıtımlar"da kalır.
it.each([
  ["tek kullanıcılı", null],
  ["hekim çipi başlıkta", { operators: [], active: { id: "1", display_name: "Dr. Ayşe" }, multiUser: true, kimlikDbOkunamiyor: false, lock: jest.fn(), refresh: jest.fn(async () => {}), switchTo: jest.fn(), enroll: jest.fn() }],
])("DA-38 (telefon, %s): üst çubukta '?' yok; bu ekranın tanıtımı profil menüsünden açılır", async (_ad, op) => {
  mockOp = op;
  try {
    const u = await ciz();
    expect(u.queryAllByTestId("ogretici-soru")).toHaveLength(0);
    expect(within(u.getByTestId("kabuk-baslik")).queryAllByTestId("operator-cipi")).toHaveLength(op ? 1 : 0);
    await menuyuAc(u);
    await act(async () => void fireEvent.press(u.getByTestId("profil-menu-tanitimlar")));
    await act(async () => void fireEvent.press(u.getByTestId("ogretici-liste-v1")));
    expect(o!.durum.bolum?.id).toBe("v1");
  } finally {
    mockOp = null;
  }
});

it("bölümü olmayan ekranda '?' listeyi açar; Kapat kapatır", async () => {
  mockDar = false;
  const u = await ciz("gecmis");
  expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(0);
  await act(async () => void fireEvent.press(u.getByTestId("ogretici-soru")));
  expect(u.queryAllByTestId("ogretici-liste-v2")).toHaveLength(1);
  await act(async () => void fireEvent.press(u.getByTestId("ogretici-liste-kapat")));
  expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(0);
});

it("profil menüsü → 'Tanıtımlar': menü kapanır, liste açılır; tanıtım sürerken satır yok", async () => {
  const u = await ciz();
  await menuyuAc(u);
  await act(async () => void fireEvent.press(u.getByTestId("profil-menu-tanitimlar")));
  expect(u.queryAllByTestId("profil-menu-kart")).toHaveLength(0);
  await act(async () => void fireEvent.press(u.getByTestId("ogretici-liste-v2")));
  expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(0);
  expect(o!.durum.bolum?.id).toBe("v2");
  await menuyuAc(u);
  expect(u.queryAllByTestId("profil-menu-tanitimlar")).toHaveLength(0);
});

it("KRİTİK: ACİL DURDUR kilidi kuruluyken menü satırı kapalı ve nedeni yazılı", async () => {
  mockMandal = true;
  const u = await ciz();
  await menuyuAc(u);
  expect(u.queryAllByText("Tanıtımlar · ACİL DURDUR kilidi açılınca açılır")).toHaveLength(1);
  const satir = u.getByTestId("profil-menu-tanitimlar");
  expect(satir.props.accessibilityState).toEqual({ disabled: true });
  await act(async () => void fireEvent.press(satir));
  expect(u.queryAllByTestId("ogretici-liste")).toHaveLength(0);
});

it("bölüm yoksa ne '?' ne menü satırı", async () => {
  defteriBosalt();
  const u = await ciz();
  await menuyuAc(u);
  expect(u.queryAllByTestId("ogretici-soru")).toHaveLength(0);
  expect(u.queryAllByTestId("profil-menu-tanitimlar")).toHaveLength(0);
});
