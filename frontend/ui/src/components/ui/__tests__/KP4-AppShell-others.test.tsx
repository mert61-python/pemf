/**
 * KP-4 B1 · src/components/ui/AppShell.tsx — KP-3'ten kalan kollar (KP3-AppShell-paths düzeneğinin aynısı; her test bir davranış):
 *  - Telefonda alt bardaki sekme o rotaya götürür.
 *  - "Daha Fazla" sayfası ve bildirim sayfası: geri tuşu (onRequestClose) ve boşluğa dokunma ikisini de KAPATIR.
 *  - Profil menüsü boşluğa dokununca kapanır.
 *  - Bağlantı yokken şerit eşleştirme rehberini açar; rehber kapatılınca kapanır.
 *  - İçerik genişliği ölçülür ve iki yan iç boşluk düşülerek ekranlara taşınır (ilk ölçümden önce `null`).
 *  - Ev Sahibi tek-kullanıcı operatör penceresindeki "E-posta hesapları" hesap menüsünü açar.
 *  - INC-A-24: BAŞLIKTAKİ hekim çipinin (aktif operatör / çok kullanıcılı / kimlik DB arızası — Y103) penceresindeki "E-posta hesapları" da açar.
 * SAHTE: canlı veri, servisler, kabuk süsleri (KP-3 ile aynı); operatör bağlamı yalnız son testlerde (sağlayıcı değeri girdi).
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/hooks/useKeyboard", () => ({
  useKeyboard: () => ({ acik: false, yukseklik: 0 }),
  KAV_BEHAVIOR_PENCERE: undefined,
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
let mockBaglanti: "live" | "offline" = "live";
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: mockBaglanti,
    unreadCount: 0,
    reconnect: jest.fn(),
  }),
}));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ logout: jest.fn(), session: { email: "ev@x.com" }, hesaplar: ["ev@x.com"] }),
}));
let mockOperator: Record<string, unknown> | null = null;
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => mockOperator,
  useOperator: () => mockOperator ?? { operatorEmail: "" },
}));

import React from "react";
import { Modal, ScrollView, Text } from "react-native";
import { act, fireEvent, render, within, type RenderResult } from "@testing-library/react-native";
import i18n from "i18next";
import { AppShell } from "@/components/ui/AppShell";
import { useShellLayout } from "@/context/ShellLayoutContext";
import { getDesign } from "@/theme/design";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

function Olcer() {
  const w = useShellLayout();
  return <Text testID="icerik-genisligi">{String(w)}</Text>;
}

async function kur(git = jest.fn()) {
  const u = render(
    <AppShell activeRoute="dashboard" onRouteChange={git}>
      <Olcer />
    </AppShell>,
  );
  await act(async () => {});
  return { u, git };
}
type Dugum = ReturnType<RenderResult["UNSAFE_getAllByType"]>[number];
/** Geri tuşu da basıştır: pencere çift basış koruması kadar yerinde kalır (YT-27). */
const guardOver = () => act(async () => { await new Promise((done) => setTimeout(done, TAP_GUARD_MS)); });
const acikModaller = (u: RenderResult) => u.UNSAFE_getAllByType(Modal).filter((m) => m.props.visible);
/** Modalın perdesi (en dıştaki basılabilir öğe). */
const bosluk = (m: Dugum) => m.findAll((n: Dugum) => typeof n.props?.onPress === "function")[0];
/** `metin`i içeren GÖRÜNÜR modal. */
function modalIcinde(u: RenderResult, metin: string) {
  const m = acikModaller(u).find((x) => x.findAll((n: Dugum) => n.props?.children === metin).length > 0);
  if (!m) throw new Error(`"${metin}" iceren acik modal yok`);
  return m;
}

beforeEach(() => {
  mockBaglanti = "live";
  mockKip = "veterinarian";
  mockOperator = null;
});

it("telefonda alt bar sekmesi o rotaya götürür", async () => {
  const { u, git } = await kur();
  // UX-072 / UX-111 / Y806: alt barda "Seans" (Kontrol ekranı) ve "Yapay zekâ"; Geçmiş "Daha Fazla"da.
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.menu.seans"))); });
  expect(git).toHaveBeenLastCalledWith("control");
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.menu.yapayZeka"))); });
  expect(git).toHaveBeenLastCalledWith("ai");
});

it("KRİTİK: 'Daha Fazla' sayfası geri tuşuyla da, boşluğa dokununca da KAPANIR (rota değişmeden)", async () => {
  const { u, git } = await kur();
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.menu.dahaFazlaEtiketi"))); });
  let m = modalIcinde(u, T("kabuk.menu.raporlar"));
  await act(async () => { m.props.onRequestClose(); });
  await guardOver();
  expect(u.queryByText(T("kabuk.menu.raporlar"))).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.menu.dahaFazlaEtiketi"))); });
  m = modalIcinde(u, T("kabuk.menu.raporlar"));
  await act(async () => { fireEvent.press(bosluk(m)); });
  expect(u.queryByText(T("kabuk.menu.raporlar"))).toBeNull();
  expect(git).not.toHaveBeenCalled();
});

it("KRİTİK: bildirim sayfası geri tuşuyla da, boşluğa dokununca da KAPANIR", async () => {
  const { u } = await kur();
  const once = acikModaller(u).length;
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.bildirim.baslik"))); });
  expect(acikModaller(u).length).toBe(once + 1);
  const bildirim = () => { const t = u.UNSAFE_getAllByType(Modal); return t[t.length - 1]; }; // ağaçta SON modal
  await act(async () => { bildirim().props.onRequestClose(); });
  await guardOver();
  expect(acikModaller(u).length).toBe(once);
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.bildirim.baslik"))); });
  expect(acikModaller(u).length).toBe(once + 1);
  await act(async () => { fireEvent.press(bosluk(bildirim())); });
  expect(acikModaller(u).length).toBe(once);
});

// KP-7 B (işlev ölçüsü): KARŞIT — kartın / sayfanın İÇİNE (satır dışı boşluk, başlık) dokunmak menüyü KAPATMAZ; yalnız perde kapatır.
// Kartın kendi boş `onPress`i dokunuşu yutar (düz View yutmazdı → kart içi dokunuş perdeye kabarcıklanıp menüyü kapatıyordu).
it("KARŞIT: profil menüsü / 'Daha Fazla' / bildirim — kartın İÇİNE dokunmak KAPATMAZ", async () => {
  const { u, git } = await kur();
  const kart = (m: Dugum) => m.findAll((n: Dugum) => typeof n.props?.onPress === "function")[1];
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.profil.degistirEtiketi"))); });
  await act(async () => { fireEvent.press(kart(modalIcinde(u, T("kabuk.profil.degistir")))); });
  expect(u.queryByText(T("kabuk.profil.degistir"))).not.toBeNull();
  await act(async () => { fireEvent.press(bosluk(modalIcinde(u, T("kabuk.profil.degistir")))); });
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.menu.dahaFazlaEtiketi"))); });
  await act(async () => { fireEvent.press(kart(modalIcinde(u, T("kabuk.menu.raporlar")))); });
  expect(u.queryByText(T("kabuk.menu.raporlar"))).not.toBeNull();
  await act(async () => { fireEvent.press(bosluk(modalIcinde(u, T("kabuk.menu.raporlar")))); });
  const once = acikModaller(u).length;
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.bildirim.baslik"))); });
  const bildirim = () => { const t = u.UNSAFE_getAllByType(Modal); return t[t.length - 1]; };
  await act(async () => { fireEvent.press(kart(bildirim())); });
  expect(acikModaller(u).length).toBe(once + 1);
  expect(git).not.toHaveBeenCalled();
});

// KP-7 B (işlev ölçüsü): yatay sürükleme İPTAL edilirse (dokunuşu başka bir bileşen aldı) sekme DEĞİŞMEZ — yarım hareket geçiş sayılmaz.
it("sekme sürüklemesi iptal edilirse rota değişmez", async () => {
  const { u, git } = await kur();
  const surukleme = u.UNSAFE_root.findAll(
    (n: Dugum) => typeof n.props?.onMoveShouldSetResponderCapture === "function" && typeof n.props?.onResponderTerminate === "function",
  )[0];
  expect(surukleme).toBeTruthy();
  await act(async () => {
    surukleme.props.onResponderTerminate({ nativeEvent: { touches: [], changedTouches: [] }, touchHistory: { touchBank: [] } });
  });
  expect(git).not.toHaveBeenCalled();
});

it("profil menüsü boşluğa dokununca kapanır (profil değişmez)", async () => {
  const { u } = await kur();
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.profil.degistirEtiketi"))); });
  const m = modalIcinde(u, T("kabuk.profil.degistir"));
  await act(async () => { fireEvent.press(bosluk(m)); });
  expect(u.queryByText(T("kabuk.profil.degistir"))).toBeNull();
});

it("KRİTİK: bağlantı yokken şerit eşleştirme rehberini açar; rehber kapatılınca kapanır", async () => {
  mockBaglanti = "offline";
  const { u } = await kur();
  const once = acikModaller(u).length;
  await act(async () => { fireEvent.press(u.getByTestId("conn-banner")); });
  expect(acikModaller(u).length).toBe(once + 1);
  const rehber = acikModaller(u)[acikModaller(u).length - 1];
  await act(async () => { fireEvent.press(rehber.findByProps({ accessibilityLabel: T("ortak.kapat") })); });
  expect(acikModaller(u).length).toBe(once);
});

it("KRİTİK: içerik genişliği ölçülür, iki yan iç boşluk düşülerek ekrana taşınır (ölçümden önce null)", async () => {
  const { u } = await kur();
  expect(u.getByTestId("icerik-genisligi").props.children).toBe("null");
  const kaydirici = u.UNSAFE_getAllByType(ScrollView).find((s) => typeof s.props.onLayout === "function")!;
  await act(async () => { fireEvent(kaydirici, "layout", { nativeEvent: { layout: { width: 800, height: 600 } } }); });
  expect(u.getByTestId("icerik-genisligi").props.children).toBe(String(800 - 2 * getDesign({ phone: true, owner: false, large: false }).layout.edge));
  await act(async () => { fireEvent(kaydirici, "layout", { nativeEvent: { layout: { width: 10, height: 600 } } }); });
  expect(u.getByTestId("icerik-genisligi").props.children).toBe("0"); // negatif genişlik olmaz
});

it("KRİTİK: tek kullanıcılı kurulumda hekim penceresindeki 'E-posta hesapları' hesap menüsünü açar; Ev Sahibi'nde o satır yok, yol menünün kendi satırı", async () => {
  mockKip = "pet_owner";
  mockOperator = { operators: [], active: null, multiUser: false, lock: jest.fn(), kimlikDbOkunamiyor: false,
    refresh: jest.fn(async () => undefined), operatorEmail: "" };
  const { u } = await kur();
  expect(u.queryByTestId("hesap-menusu-aciklama")).toBeNull();
  // SHP-13 a (22-12): tek kullanıcılı kurulumda hekim çipi başlıkta değil, profil menüsünde.
  await act(async () => { fireEvent.press(u.getByLabelText(T("kabuk.profil.degistirEtiketi"))); });
  // Göz R1-31: ev sahibinde ikinci satır aynı e-postayı yineliyordu.
  expect(u.queryByTestId("operator-cipi") === null).toBe(true);
  await act(async () => { fireEvent.press(u.getByTestId("profil-menu-hesaplar")); });
  expect(u.getByTestId("hesap-menusu-aciklama")).toBeTruthy();
  u.unmount();

  mockKip = "veterinarian";
  const { u: v } = await kur();
  await act(async () => { fireEvent.press(v.getByLabelText(T("kabuk.profil.degistirEtiketi"))); });
  await act(async () => { fireEvent.press(v.getByTestId("operator-cipi")); });
  // profil menüsünün kendi "E-posta hesapları" satırı da açık (testID profil-menu-hesaplar) → operatör penceresindeki bağlantı seçilir
  const pencereBaglantisi = v.getAllByLabelText(T("kabuk.profil.epostaHesaplari")).find((e) => e.props.testID !== "profil-menu-hesaplar");
  await act(async () => { fireEvent.press(pencereBaglantisi!); });
  expect(v.getByTestId("hesap-menusu-aciklama")).toBeTruthy();
});

// INC-A-24 (Bİ-3c 22-12, jest işlev kapsamı %99,96): SHP-13 a'dan sonra hekim çipi başlıkta YALNIZ aktif operatör / çok kullanıcılı / kimlik DB
// arızasında kalır (Y103); o çipin `onBaskaHesap` geri çağrısını (AppShell `hekimCipi`) hiçbir test tetiklemiyordu — yukarıdaki test profil menüsü yolunu sınar.
// INC-A-25 (erken inceleme A:G5-K3): üç durum Y103 koşulunun üç kolunu AYRI AYRI sınar — her durumda yalnız BİR kol doğru. "aktif operatör" eskiden
// `multiUser: true` ile kuruluyordu → `op.active != null` kolunu silen değişiklik yeşil kalıyordu (tek kullanıcılı cihazda ilk kayıttan sonra
// `operators` boş kalabilir: OperatorContext `enroll` → `refresh` ağ hatasında erken döner). "Profil menüsü açılmadı" ölçüsü BAĞLANTIYA basıldıktan
// SONRA alınır (geri çağrı profil menüsünü açsaydı yakalanır; önceden alınması hiçbir şey ölçmüyordu).
it.each([
  ["çok kullanıcılı (operatör seçilmemiş)", { active: null, multiUser: true, kimlikDbOkunamiyor: false }],
  ["aktif operatör (tek kullanıcılı cihaz)", { active: { email: "ayse@x.com", display_name: "Dr. Ayşe" }, multiUser: false, kimlikDbOkunamiyor: false }],
  ["kimlik DB okunamıyor", { active: null, multiUser: false, kimlikDbOkunamiyor: true }],
])("KRİTİK (INC-A-24 / INC-A-25): %s → BAŞLIKTAKİ hekim çipinin penceresindeki 'E-posta hesapları' hesap menüsünü açar (profil menüsü açılmadan)", async (_ad, op) => {
  mockOperator = { operators: [], lock: jest.fn(), refresh: jest.fn(async () => undefined), operatorEmail: "", ...op };
  const { u } = await kur();
  expect(u.queryByTestId("hesap-menusu-aciklama")).toBeNull();
  // Çip BAŞLIKTA (assert ile — kol silinince çip profil menüsüne taşınır, burada bulunmaz).
  const cip = within(u.getByTestId("kabuk-baslik")).queryByTestId("operator-cipi");
  expect(cip).not.toBeNull();
  await act(async () => { fireEvent.press(cip!); });
  // Bağlantı ve pencere assert ile aranır (getBy… istisnası "kırmızı" sayılmaz — mutant yalnız assert'le öldürülür).
  const baglanti = u.queryByLabelText(T("kabuk.profil.epostaHesaplari"));
  expect(baglanti).not.toBeNull();
  await act(async () => { fireEvent.press(baglanti!); });
  expect(u.queryByTestId("hesap-menusu-aciklama")).not.toBeNull();
  expect(u.queryByTestId("profil-menu-kart")).toBeNull(); // yol profil menüsünden GEÇMEDİ (geri çağrı hesap menüsünü açar, profil menüsünü değil)
});
