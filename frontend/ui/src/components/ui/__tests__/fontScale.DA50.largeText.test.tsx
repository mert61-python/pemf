// Author: mertaygn, cglrgrkn
/**
 * DA-50 (INC-A-80 · TG 55) — büyük yazı: (1) uygulama AÇIKKEN yazı boyu büyütülünce alt menü ve düğme yazıları kesiliyordu ("Hastal", "Geçm"),
 * yeniden açınca düzeliyordu; (2) 1,3'te ev sahibi menüsünde "Hayvanlarım" sözcük ortasından bölünüyordu ("Hayvanları / m").
 * jest ölçü hesaplamaz → sözleşme: yazı boyu değişince yazı düğümü YENİDEN kurulur (yeniden ölçülür), ekranın kendisi kurulmaz; tek sözcük
 * tek satırda küçülerek sığar. Gerçek telefon ölçüsü TELEFONDA-BAK'ta.
 */
let mockScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => ({ width: 360, height: 800, scale: 3, fontScale: mockScale }) }));
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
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
let mockMode = "pet_owner";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Platform } from "react-native";
import { render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { Button } from "@/components/ui/Button";

const mounts = jest.fn();
function Screen() {
  React.useEffect(() => { mounts(); }, []);
  return <Button label="Kaydet" />;
}
const tree = () => (
  <AppShell activeRoute="ai" title="T" subtitle="S" onRouteChange={jest.fn()}>
    <Screen />
  </AppShell>
);
type View = ReturnType<typeof render>;
const label = (u: View, id: string, text: string) => within(u.getByTestId(id)).getByText(text);

beforeEach(() => { mockScale = 1; mockMode = "pet_owner"; mounts.mockClear(); });

it("KRİTİK: yazı boyu uygulama açıkken değişince menü ve düğme yazıları yeniden ölçülür; ekran yeniden kurulmaz", () => {
  mockMode = "veterinarian";
  const u = render(tree());
  const read = () => [label(u, "menu-gecmis", "Geçmiş"), label(u, "menu-daha-fazla", "Daha Fazla"), u.getByText("Kaydet")];
  const before = read();
  u.rerender(tree());
  read().forEach((n, i) => expect(n === before[i]).toBe(true)); // yazı boyu aynıyken yeniden kurulmaz
  mockScale = 1.3;
  u.rerender(tree());
  read().forEach((n, i) => expect(n === before[i]).toBe(false));
  expect(mounts).toHaveBeenCalledTimes(1);
});

it("KRİTİK: alt menüde tek sözcük bölünmez — tek satırda sığana dek küçülür; iki sözcük iki satıra iner", () => {
  const u = render(tree());
  expect(label(u, "menu-patients", "Hayvanlarım").props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 });
  mockMode = "veterinarian";
  u.rerender(tree());
  expect(label(u, "menu-dashboard", "Ana Ekran").props).toMatchObject({ numberOfLines: 2, adjustsFontSizeToFit: false });
});

it("KARŞIT: tarayıcı yazıyı küçültmez → orada tek sözcük de iki satır hakkını korur (üç noktayla kesilmesin)", () => {
  const os = Object.getOwnPropertyDescriptor(Platform, "OS")!;
  Object.defineProperty(Platform, "OS", { value: "web", configurable: true });
  try {
    expect(label(render(tree()), "menu-patients", "Hayvanlarım").props.numberOfLines).toBe(2);
  } finally {
    Object.defineProperty(Platform, "OS", os);
  }
});
