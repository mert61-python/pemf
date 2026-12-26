// Author: mertaygn, cglrgrkn
/**
 * SHP-13 a + SHP-14 a + SHP-13 h (kabuk) + SHP-20 (başlık) — istem 136 G5-K, sahip 21-12 ekran turu.
 * ÖLÇÜLEN (tara.py, Veteriner, TR, 360 × 800): sayfa başlığı 9 / 10 ekranda kesik ("Hoş G…", başlığa 113 px kalıyor); e-posta rozeti
 * (tek kullanıcılı kurulumda hekim çipi yalnız e-postayı gösterir) 29 px dokunma hedefi, HER boyutta (yan telefon 197 × 29, tablet, dizüstü);
 * yan telefon / tablette rozet sağ blokta başlığı da kesiyordu ("Seans Kontrol Merkezi" 219 / 289). Gerçek telefonda başlık 7 / 10 ekranda
 * kesik (SHP-14 a), büyük yazıda (1,3) daha da kısa (SHP-20).
 * KARAR (SURUM-243 SHP-13 a): "e-posta profil menüsüne, başlık tam".
 * SÖZLEŞME:
 *  1. Çip yalnız e-postayı gösterecekse (operatör yok, çok kullanıcılı değil, kimlik DB arızası yok) TELEFON genişliğinde (dar / yan telefon)
 *     başlıkta ÇİZİLMEZ — profil menüsünde (e-posta satırının altında; operatör kaydı / hesap yolu kaybolmaz). Y578: geniş ekranda başlıkta.
 *  2. Aktif operatör / çok kullanıcılı / kimlik DB arızası → çip başlıkta KALIR (kayıt kimin adına — Y103, KVKK).
 *  3. Dar ekranda başlık KENDİ SATIRINDA tam genişlikte, iki satıra iner (kesilmez); düğmeler altındaki satırda (44 px).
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
let mockRay = false;
let mockYanTelefon = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    if (mockRay && mockYanTelefon) {
      return m.sahteRay({ width: 800, height: 360, layout: "phone", isTablet: false, isShort: true, isLandscape: true, isLandscapePhone: true, contentWidth: 680 });
    }
    if (mockRay) return m.sahteRay({ width: 768, height: 1024 });
    return mockDar ? m.sahteTelefon({ width: 360, contentWidth: 312 }) : m.sahteMasaustu({ width: 1366, height: 768 });
  },
}));
let mockOkunmamis = 0;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: mockOkunmamis,
    reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ logout: jest.fn(), session: { email: "aygun.ornek@klinik-ornek.com" } }),
}));
type Op = { active: { id: string; display_name: string } | null; multiUser: boolean; kimlikDbOkunamiyor: boolean };
let mockOp: Op = { active: null, multiUser: false, kimlikDbOkunamiyor: false };
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({
    operators: [], lock: jest.fn(), refresh: jest.fn(async () => {}), switchTo: jest.fn(), enroll: jest.fn(), ...mockOp,
  }),
  AUTO_LOCK_MS: 600000,
}));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const ciz = (title = "Seans Kontrol Merkezi") =>
  render(
    <AppShell activeRoute="control" title={title} subtitle="ALT-BASLIK" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>,
  );

beforeEach(() => {
  mockOkunmamis = 0;
  mockDar = true;
  mockRay = false;
  mockYanTelefon = false;
  mockOp = { active: null, multiUser: false, kimlikDbOkunamiyor: false };
});

describe("SHP-13 a / h — e-posta rozeti başlıktan profil menüsüne", () => {
  it("KRİTİK: tek kullanıcılı kurulumda (çip yalnız e-posta) başlıkta çip YOK — telefon", () => {
    const u = ciz();
    expect(within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi")).toBeNull();
    expect(u.queryByText("aygun.ornek@klinik-ornek.com")).toBeNull();
  });

  it("KRİTİK: e-posta ve hekim penceresi profil menüsünde — operatör kaydı / hesap yolu kaybolmaz", () => {
    const u = ciz();
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    expect(u.queryByTestId("profil-menu-hesaplar")).not.toBeNull();
    expect(u.queryAllByText(/aygun\.ornek@klinik-ornek\.com/).length).toBeGreaterThan(0);
    expect(within(u.getByTestId("profil-menu-kart")).queryByTestId("operator-cipi")).not.toBeNull();
  });

  it.each([
    ["aktif operatör", { active: { id: "1", display_name: "Dr. Ayşe" }, multiUser: true, kimlikDbOkunamiyor: false }],
    ["çok kullanıcılı (seçilmemiş)", { active: null, multiUser: true, kimlikDbOkunamiyor: false }],
    ["kimlik DB okunamıyor", { active: null, multiUser: false, kimlikDbOkunamiyor: true }],
  ])("KARŞIT (Y103): %s → çip başlıkta KALIR", (_ad, op) => {
    mockOp = op as Op;
    const u = ciz();
    expect(within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi")).not.toBeNull();
  });
});

// Y578 (sahip 22-12, Y576'yı düzeltir): GENİŞ ekranda (masaüstü / dizüstü / tablet) yalnız-e-posta çipi BAŞLIKTA kalır — hekim penceresi
// 1 dokunuş (Y556); yalnız TELEFON genişliğinde (dar ya da yan telefon) profil menüsüne iner. Çip tek yerde (başlıkta ise profil menüsünde YOK).
describe("Y578 — e-posta rozeti geniş ekranda başlıkta, yalnız telefonda profil menüsünde", () => {
  const yanTelefon = () => { mockRay = true; mockYanTelefon = true; };
  it.each([
    ["dizüstü 1366 × 768", () => { mockDar = false; }],
    ["tablet ray 768 × 1024", () => { mockRay = true; }],
  ])("KRİTİK: %s · tek kullanıcılı kurulum → çip BAŞLIKTA, TEK dokunuşta hekim penceresi; profil menüsünde ikinci çip YOK", (_ad, kur) => {
    kur();
    const u = ciz();
    const cip = within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi");
    expect(cip).not.toBeNull();
    expect(u.queryAllByTestId("operator-aciklama")).toHaveLength(0);
    fireEvent.press(cip!); // 1 dokunuş
    expect(u.queryAllByTestId("operator-aciklama").length).toBeGreaterThan(0);
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    expect(within(u.getByTestId("profil-menu-kart")).queryByTestId("operator-cipi")).toBeNull();
    expect(u.queryByTestId("profil-menu-hesaplar")).not.toBeNull(); // e-posta hesapları satırı profil menüsünde AYNEN
  });

  it("KRİTİK: yan telefon (800 × 360, kısa + yatay) → çip başlıkta YOK, profil menüsünde VAR (SHP-13 a başlık kesilmesi)", () => {
    yanTelefon();
    const u = ciz();
    expect(within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi")).toBeNull();
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    expect(within(u.getByTestId("profil-menu-kart")).queryByTestId("operator-cipi")).not.toBeNull();
  });

  it("KARŞIT (Y103): yan telefonda da aktif operatör çipi başlıkta KALIR", () => {
    yanTelefon();
    mockOp = { active: { id: "1", display_name: "Dr. Ayşe" }, multiUser: false, kimlikDbOkunamiyor: false };
    const u = ciz();
    expect(within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi")).not.toBeNull();
  });
});

describe("SHP-13 a / SHP-14 a / SHP-20 — dar ekranda başlık tam", () => {
  it("KRİTİK: başlık kendi satırında (düğmelerle aynı satırda değil) ve iki satıra iner", () => {
    const u = ciz("Yapay zekâ ile ön değerlendirme");
    const satir = u.getByTestId("kabuk-baslik-satir");
    const baslik = within(satir).getByText("Yapay zekâ ile ön değerlendirme");
    expect(baslik.props.numberOfLines).toBe(2);
    expect(within(satir).queryByTestId("kabuk-baslik-sag")).toBeNull();
  });

  it("KARŞIT: geniş ekranda başlık düğmelerle aynı satırda (düzen aynen); uzun başlık yine kesilmez (en çok iki satır)", () => {
    mockDar = false;
    const u = ciz();
    const satir = u.getByTestId("kabuk-baslik-satir");
    expect(within(satir).getByText("Seans Kontrol Merkezi").props.numberOfLines).toBe(2);
    expect(within(satir).queryByTestId("kabuk-baslik-sag")).not.toBeNull();
  });

  it("KRİTİK (SESSİZ ölçü 22-12, tablet 768 × 1024 rayda: 'Yapay zekâ ile ön değerlendirme' 397 / 416 px KESİKTİ): iki satıra iner", () => {
    mockRay = true;
    const u = ciz("Yapay zekâ ile ön değerlendirme");
    expect(u.getByText("Yapay zekâ ile ön değerlendirme").props.numberOfLines).toBe(2);
  });

  // G5b-1a gerçek ekran (23-12, iki tarama koşusu): Y578 e-posta çipi tablette başlığa dönünce sağ blok (çip 179 px + profil + bağlantı + zil)
  // başlığa ~200 px bıraktı → "Yapay zekâ ile ön …" üç satır isteyip KESİLDİ (62 / 93 px). jsdom yerleşim ölçmez → yapısal karşılık:
  // geniş düzende satır SARAR ve başlık bloğu en az BASLIK_EN_AZ px'te kalır (yer yetmezse sağ blok alt satıra, sağa yaslı iner).
  it.each([
    ["tablet ray 768 × 1024", () => { mockRay = true; }],
    ["dizüstü 1366 × 768", () => { mockDar = false; }],
  ])("KRİTİK: %s — başlık satırı sarar, başlık bloğu en az 280 px (çip başlıkta kalır — Y578)", (_ad, kur) => {
    kur();
    const u = ciz("Yapay zekâ ile ön değerlendirme");
    const satir = u.getByTestId("kabuk-baslik-satir");
    expect(StyleSheet.flatten(satir.props.style).flexWrap).toBe("wrap");
    const sol = within(satir).getByTestId("kabuk-baslik-sol");
    expect(StyleSheet.flatten(sol.props.style).minWidth).toBeGreaterThanOrEqual(280);
    const sag = within(satir).getByTestId("kabuk-baslik-sag");
    expect(StyleSheet.flatten(sag.props.style).marginLeft).toBe("auto"); // alt satıra inince de sağda
    expect(within(sag).queryByTestId("operator-cipi")).not.toBeNull();
  });

  it("KARŞIT: dar ekranda başlık bloğuna en az genişlik VERİLMEZ (320 px telefonda yatay taşma olurdu)", () => {
    const u = ciz("Yapay zekâ ile ön değerlendirme");
    const satir = u.getByTestId("kabuk-baslik-satir");
    const sol = within(satir).getByTestId("kabuk-baslik-sol");
    expect(StyleSheet.flatten(sol.props.style).minWidth).toBe(0);
  });
});

describe("dar ekranda düğme satırı — zil rozeti taşınan blokta AYNEN", () => {
  it.each([
    [5, "5"],
    [150, "99+"],
  ])("okunmamış %s → rozet '%s' (düğme satırında)", (n, metin) => {
    mockOkunmamis = n as number;
    const u = ciz();
    expect(within(u.getByTestId("kabuk-baslik-sag")).queryByText(metin as string)).not.toBeNull();
  });
});
