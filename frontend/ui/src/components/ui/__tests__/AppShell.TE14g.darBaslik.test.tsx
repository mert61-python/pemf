// Author: mertaygn, cglrgrkn
/**
 * TE-14 (g) + HU-242.2 (c) (istem 120 R1c · tezgâh 15-12 20:31, `telefon\h5_kontrol_b1.png`): web arayüzü telefonda yatay kayıyordu
 * (sağda boş şerit; eşleştirme rehberinde kod alanına odaklanınca ~60 px). ÖLÇÜLDÜ (başsız Edge, 360 × 800, gerçek arayüz + backend):
 * üst başlığın sağ bloğu (hekim çipi + 4 düğme = 395 px, küçülmez) sayfayı 426 px yapıyor, başlık 0 px'e düşüyor, "Bağlantıyı yenile" ve
 * zil ekran dışında. Düzeltmeden sonra 320 / 360 / 412 px'te 14 ekran + rehber (kod alanı odakta) belge genişliği = görünüm genişliği.
 * jsdom'da düzen motoru yok → burada KURULUŞ kilitlenir: darda çip başlığın sütununda (genişliği aşamaz), sağ blok 320 px'e sığar; dokunma
 * hedefleri 44 px kalır; geniş ekranda düzen AYNEN.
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
    return mockDar ? m.sahteTelefon({ width: 320, contentWidth: 272 }) : m.sahteMasaustu();
  },
}));
const mockYenile = jest.fn();
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: () => mockYenile() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "uzun.bir.eposta.adresi@klinik-ornek.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({
    operators: [], active: { id: "1", display_name: "Dr. Uzun İsimli Veteriner Hekim" }, multiUser: true, lock: jest.fn(),
    kimlikDbOkunamiyor: false, refresh: jest.fn(async () => {}), switchTo: jest.fn(), enroll: jest.fn(),
  }),
  AUTO_LOCK_MS: 600000,
}));

import React from "react";
import { StyleSheet, Text, type ViewStyle } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { touch } from "@/theme/tokens";
import { TR } from "@/i18n/__tests__/kaynakMetni";

const ciz = () =>
  render(
    <AppShell activeRoute="control" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>,
  );
const stil = (e: { props: { style?: unknown } }) => StyleSheet.flatten(e.props.style as ViewStyle) as ViewStyle & { gap?: number };

beforeEach(() => { mockDar = true; });

it("KRİTİK TE-14 (g): dar ekranda hekim çipi SAĞ BLOKTA değil, başlığın altındaki satırda — ad görünür, sütunu aşamaz", () => {
  const u = ciz();
  const sag = within(u.getByTestId("kabuk-baslik-sag"));
  expect(sag.queryByTestId("operator-cipi")).toBeNull();
  const cip = within(u.getByTestId("kabuk-baslik")).getByTestId("operator-cipi");
  expect(stil(cip).maxWidth).toBe("100%");
  expect(within(cip).getByText("Dr. Uzun İsimli Veteriner Hekim").props.numberOfLines).toBe(1);
  expect(within(u.getByTestId("kabuk-baslik-sol")).getByText("Seans")).toBeTruthy();
});

it("KRİTİK TE-14 (g): 320 px'te sağ blok + kenar boşlukları başlığa ≥ 80 px bırakır; düğmeler 44 px KALIR ve ekranda", () => {
  const u = ciz();
  const baslik = stil(u.getByTestId("kabuk-baslik"));
  const sagUc = u.getByTestId("kabuk-baslik-sag");
  const sag = within(sagUc);
  const dugmeler = [TR["kabuk.profil.degistirEtiketi"], TR["kabuk.bildirim.baslik"]].map((ad) => sag.getByLabelText(ad));
  expect(sag.getAllByRole("button")).toHaveLength(2); // Ayarlar "Daha Fazla"da, "Bağlantıyı yenile" ve tanıtımlar profil menüsünde
  dugmeler.forEach((d) => expect(Number(stil(d).minWidth)).toBeGreaterThanOrEqual(touch.min));
  const sagPx = 2 * 48 + Number(stil(sagUc).gap);
  expect(320 - 2 * Number(baslik.paddingHorizontal) - sagPx).toBeGreaterThanOrEqual(80);
});

it("TE-14 (g): dardaki çip de hekim penceresini açar", () => {
  const u = ciz();
  fireEvent.press(u.getByTestId("operator-cipi"));
  expect(u.getByTestId("operator-aciklama")).toBeTruthy();
});

it("KARŞIT TE-14 (g): geniş ekranda çip sağ blokta, bir kez", () => {
  mockDar = false;
  const u = ciz();
  const cip = within(u.getByTestId("kabuk-baslik-sag")).getByTestId("operator-cipi");
  expect(stil(cip).maxWidth).not.toBe("100%");
  expect(u.getAllByTestId("operator-cipi")).toHaveLength(1);
});

it("KRİTİK (telefon): 'Bağlantıyı yenile' profil menüsünde, cihazın durumuyla", () => {
  const u = ciz();
  expect(u.queryByLabelText(TR["kabuk.baglanti.yenile"])).toBeNull();
  fireEvent.press(u.getByLabelText(TR["kabuk.profil.degistirEtiketi"]));
  const satir = u.getByLabelText(TR["kabuk.baglanti.yenile"]);
  expect(within(satir).getByText(/Cihaz/)).toBeTruthy();
  fireEvent.press(satir);
  expect(mockYenile).toHaveBeenCalledTimes(1);
});
