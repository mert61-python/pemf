// Author: mertaygn, cglrgrkn
/**
 * BG81 — oturum İSTEM DIŞI bitince (yenileme reddedildi / şifre başka yerde değişti) giriş ekranı nedenini yazar; aynı hesap girip aynı profili
 * seçince yarım kalan hasta formu bıraktığı gibi açılır. Bilerek çıkışta neden yazmaz, form saklanmaz. GERÇEK: AuthProvider, AuthGate +
 * MainRouter, UserModeProvider, AppNavProvider, PatientScreen. SAHTE: Supabase olayları, ağ, operatör, öteki ekranlar.
 */
type Olay = (event: string, s: unknown) => void;
let mockOlay: Olay = () => {};
const mockSignOut = jest.fn(async () => { mockOlay("SIGNED_OUT", null); });
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: { onAuthStateChange: (f: Olay) => { mockOlay = f; return { data: { subscription: { unsubscribe: jest.fn() } } }; } } },
  getCurrentSession: jest.fn(async () => mockSaved),
  signOutUser: () => mockSignOut(),
}));
let mockSaved: unknown = null;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => false, clearDesktopSession: jest.fn(async () => {}), pushDesktopSession: jest.fn() }));
jest.mock("@/services/accountHop", () => ({ etkinOturum: jest.fn(), hesabaGec: jest.fn(), hesapKimliginiDusur: jest.fn(), parkHesabindanCik: jest.fn(), tumParkHesaplardanCik: jest.fn(async () => {}) }));
jest.mock("@/services/accountBox", () => ({ epostaAnahtari: (e?: string) => (e || "").trim().toLowerCase(), parkEt: jest.fn(), parkHesaplari: jest.fn(async () => []), parktanCikar: jest.fn(async () => {}) }));
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/patients" ? { status: "success", data: [{ id: "h1", name: "Mia", species: "Kedi", weight: "4", operator_email: "a@x.com" }] } : null)),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: jest.fn(async () => false), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})), setProfilBasligi: jest.fn(),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api" } }));
let mockOperator: string | null = null; // null → operatörsüz klinik: kimlik hesabın kendisi
jest.mock("@/context/OperatorContext", () => ({
  OperatorProvider: ({ children }: { children: unknown }) => children,
  useOperatorOptional: () => ({ operatorEmail: mockOperator ?? mockHesap, operators: mockOperator === null ? [] : [{ email: "a@x.com" }, { email: "b@x.com" }], kimlikDbOkunamiyor: false }),
}));
let mockHesap = "a@x.com";
jest.mock("@/context/LiveDataContext", () => ({ LiveDataProvider: ({ children }: { children: unknown }) => children, useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true }) }));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/components/ui/ToastProvider", () => ({ ToastProvider: ({ children }: { children: unknown }) => children, useToast: () => ({ showToast: jest.fn() }) }));
let mockGit: (r: string) => void = () => {};
let mockRota = "";
let mockCikis: () => Promise<void> = async () => {};
jest.mock("@/components/ui/AppShell", () => ({
  AppShell: ({ children, activeRoute, onRouteChange }: { children: unknown; activeRoute: string; onRouteChange: (r: string) => void }) => {
    mockRota = activeRoute;
    mockGit = onRouteChange;
    mockCikis = require("@/context/AuthContext").useAuth().logout;
    return children;
  },
}));
// jest `import()` çalıştıramaz → tembel ekranlar eşzamanlı yüklenir (KP3-PemfApp-router ile aynı yöntem).
jest.mock("react", () => {
  const R = jest.requireActual("react");
  const lazy = (f: () => unknown) => {
    const kaynak = String(f);
    const yol = /import\(["']([^"']+)["']\)/.exec(kaynak)?.[1];
    const ad = /default:\s*\w+\.(\w+)/.exec(kaynak)?.[1];
    return (p: object) => R.createElement(require(yol!)[ad!], p);
  };
  return { ...R, lazy, default: { ...R, lazy } };
});
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
let mockAddFromHome: () => void = () => {};
jest.mock("@/screens/DashboardScreen", () => ({
  DashboardScreen: () => { mockAddFromHome = require("@/hooks/useOpenNewRecord").useOpenNewRecord(true); return null; },
}));
jest.mock("@/screens/AiHubScreen", () => ({ AiHubScreen: () => null }));
jest.mock("@/hooks/useSessionEndNotice", () => ({ useSessionEndNotice: () => {} }));
jest.mock("@/hooks/useNoticeTap", () => ({ useNoticeTap: () => {} }));
jest.mock("@/tutorial/TutorialContext", () => ({ OgreticiProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/tutorial/TutorialLayer", () => ({ TutorialLayer: ({ children }: { children: unknown }) => children }));
jest.mock("@/tutorial/TourRecommend", () => ({ TourRecommend: () => null }));
jest.mock("@/components/domain/FirstLoginForm", () => ({ FirstLoginForm: () => null, adKlinikSorulsunMu: () => false, adKlinikAtlandiMi: async () => true }));
jest.mock("@/screens/WelcomeScreen", () => ({
  WelcomeScreen: () => {
    const R = require("react"); const { Pressable } = require("react-native"); const { useUserMode } = require("@/context/UserModeContext");
    const { setUserMode } = useUserMode();
    return R.createElement(R.Fragment, null, ...["veterinarian", "pet_owner"].map((m) => R.createElement(Pressable, { key: m, testID: `profil-${m}`, onPress: () => setUserMode(m) })));
  },
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AuthProvider } from "@/context/AuthContext";
import { AuthGate } from "@/PemfApp";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { dropHeldForm } from "@/utils/heldPatientForm";
import { openPatient } from "../screens/__tests__/patientSheet";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const NEDEN = "giris-oturum-bitti";
type Ekran = ReturnType<typeof render>;
const oturum = (email: string) => ({ user: { email, user_metadata: {} }, access_token: `t-${email}`, refresh_token: "r" });
const olay = (ad: string, s: unknown) => act(async () => { mockOlay(ad, s); });
const bas = (u: Ekran, id: string) => act(async () => void fireEvent.press(u.getByTestId(id)));
const gir = async (u: Ekran, email = "a@x.com", profil = "veterinarian") => { mockHesap = email; await olay("SIGNED_IN", oturum(email)); await bas(u, `profil-${profil}`); };
const kutu = (u: Ekran, k = "hasta.form.adEtiketi") => u.queryByLabelText(T(k))?.props.value;
const form = (u: Ekran) => [kutu(u), kutu(u, "hasta.form.sahipEtiketi")];
const Agac = () => <AuthProvider><AuthGate /></AuthProvider>;
const kur = async () => { const u = render(<Agac />); await act(async () => {}); return u; };
/** Veterinerin Hastalar ekranında yarım form: Mia düzenleniyor, sahibi yazıldı. */
const yarimForm = async (u: Ekran) => {
  await gir(u);
  await act(async () => { mockGit("patients"); });
  await openPatient(u, "Mia");
  await act(async () => void fireEvent.press(u.getByLabelText(T("hasta.liste.duzenleEtiketi", { name: "Mia" }))));
  act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.form.sahipEtiketi")), "Ayşe"));
  expect(form(u)).toEqual(["Mia", "Ayşe"]);
};
const kaydet = (u: Ekran) => act(async () => void fireEvent.press(u.getByText(T("guncelleme.guncelle"))));

beforeEach(() => {
  mockSaved = null; mockOperator = null; mockHesap = "a@x.com"; mockRota = "";
  dropHeldForm();
  mockSignOut.mockClear();
  mockPost.mockReset().mockResolvedValue({ status: "success" });
});
afterEach(() => jest.restoreAllMocks());

it("KRİTİK SIRA: oturum biter → giriş ekranı nedenini yazar; aynı hesap + aynı profil → Hastalar açılır, form bıraktığı gibi; yalnız değişen gider", async () => {
  const u = await kur();
  expect(u.queryByTestId(NEDEN)).toBeNull(); // ilk açılışta neden yazmaz
  await yarimForm(u);
  await olay("SIGNED_OUT", null);
  expect(u.getByTestId(NEDEN)).toBeTruthy();
  expect(u.getByText(T("giris.oturumBitti"))).toBeTruthy();
  expect(form(u)).toEqual([undefined, undefined]); // hasta bilgisi giriş ekranında yok
  await gir(u);
  expect(mockRota).toBe("patients");
  expect(form(u)).toEqual(["Mia", "Ayşe"]);
  await kaydet(u);
  expect(mockPost.mock.calls.filter((c) => c[0] === "/patients").map((c) => c[1])).toEqual([{ id: "h1", owner: "Ayşe" }]);
  expect(mockRota).toBe("patients"); // kayıttan sonra yerinde kalır
  await olay("SIGNED_OUT", null);
  await gir(u);
  expect([mockRota, form(u)]).toEqual(["dashboard", [undefined, undefined]]); // bir kez açılır
});

it("KRİTİK: yaş birimi (ay) ve 'Diğer' tür seçimi de bıraktığı gibi açılır — 4 aylık yavru 4 yaşında kaydedilmez", async () => {
  const u = await kur();
  await gir(u);
  await act(async () => { mockGit("patients"); });
  await act(async () => void fireEvent.press(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit"))));
  await bas(u, "hasta-yas-birimi-ay");
  await bas(u, "hasta-tur-diger");
  act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.form.adEtiketi")), "Limon"));
  const secili = (id: string) => u.getByTestId(id).props.accessibilityState?.selected;
  const cipler = () => ["hasta-yas-birimi-ay", "hasta-yas-birimi-yil", "hasta-tur-diger"].map(secili);
  expect(cipler()).toEqual([true, false, true]);
  await olay("SIGNED_OUT", null);
  await gir(u);
  expect(kutu(u)).toBe("Limon");
  expect(cipler()).toEqual([true, false, true]);
});

it("KRİTİK: bilerek çıkışta neden YAZMAZ, form SAKLANMAZ", async () => {
  const u = await kur();
  await yarimForm(u);
  await act(async () => { await mockCikis(); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(u.queryByTestId(NEDEN)).toBeNull();
  await gir(u);
  expect(mockRota).toBe("dashboard");
  await olay("SIGNED_OUT", null); // çıkıştan sonraki istem dışı bitiş yine yazar
  expect(u.getByTestId(NEDEN)).toBeTruthy();
});

it("KRİTİK SIRA: form tutulurken başka profille girilip bilerek çıkılırsa ne eski neden yazar ne form geri açılır", async () => {
  const u = await kur();
  await yarimForm(u);
  await olay("SIGNED_OUT", null);
  expect(u.getByTestId(NEDEN)).toBeTruthy();
  await gir(u, "a@x.com", "pet_owner"); // form hâlâ tutuluyor
  await act(async () => { await mockCikis(); });
  expect(u.queryByTestId(NEDEN)).toBeNull();
  await gir(u);
  expect([mockRota, form(u)]).toEqual(["dashboard", [undefined, undefined]]);
});

it("KRİTİK SIRA: başka profil → form açılmaz, sonra doğru profil de seçilse Ana Ekran'dan çıkarılmaz; başka hesap girerse form silinir", async () => {
  const u = await kur();
  await yarimForm(u);
  await olay("SIGNED_OUT", null);
  await gir(u, "a@x.com", "pet_owner");
  expect(mockRota).not.toBe("patients");
  await olay("SIGNED_OUT", null); // form açık değildi → tutulan form durur
  await gir(u);
  expect(form(u)).toEqual(["Mia", "Ayşe"]);
  await olay("SIGNED_OUT", null);
  await gir(u, "b@x.com");
  expect(mockRota).toBe("dashboard");
  await olay("SIGNED_OUT", null);
  await gir(u);
  expect(mockRota).toBe("dashboard");
});

it.each([["önce kilitlenip sonra oturum bitti", true], ["form açıkken oturum bitti", false]])(
  "KRİTİK SIRA (operatörlü cihaz, %s): form yalnız yazan hekim PIN'le girince görünür; önce başka hekim girerse hiç açılmaz", async (_ad, kilit) => {
    mockOperator = "a@x.com";
    const u = await kur();
    await yarimForm(u);
    const hekim = async (e: string) => { mockOperator = e; u.rerender(<Agac />); await act(async () => { mockGit("patients"); }); };
    const bit = async () => { if (kilit) await hekim(""); mockOperator = ""; await olay("SIGNED_OUT", null); await gir(u); };
    await bit();
    expect([mockRota, form(u)]).toEqual(["patients", [undefined, undefined]]);
    await hekim("a@x.com");
    expect(form(u)).toEqual(["Mia", "Ayşe"]);
    await bit();
    await hekim("b@x.com");
    await hekim("a@x.com");
    expect(form(u)).toEqual([undefined, undefined]);
  });

it("KRİTİK SIRA: oturum biterken giden kayıt SONRADAN tamamlanırsa form geri açılmaz (ikinci kez kaydedilmez)", async () => {
  const u = await kur();
  await yarimForm(u);
  let ver!: (v: unknown) => void;
  mockPost.mockImplementationOnce(() => new Promise((c) => { ver = c; }));
  await kaydet(u);
  await olay("SIGNED_OUT", null);
  await act(async () => ver({ status: "success" }));
  await gir(u);
  expect(mockRota).toBe("dashboard");
});

it("tanıtımdaki örnek form saklanmaz; form kapalıyken biten oturum bir şey saklamaz", async () => {
  const u = await kur();
  await yarimForm(u);
  jest.spyOn(tanitimDeposu, "durum").mockReturnValue({ ...tanitimDeposu.durum(), acik: true, nesil: 3 });
  await olay("SIGNED_OUT", null);
  jest.restoreAllMocks();
  await gir(u);
  expect(mockRota).toBe("dashboard");
  await act(async () => { mockGit("patients"); });
  await olay("SIGNED_OUT", null);
  await gir(u);
  expect(mockRota).toBe("dashboard");
});

it("kayıtlı oturum açılışta reddedilirse de neden yazar; ileti iki dilde", async () => {
  const u = await kur();
  await olay("SIGNED_OUT", null);
  expect(u.getByText("Oturumunuz sona erdi, yeniden giriş yapın.")).toBeTruthy();
  expect(T("giris.oturumBitti", { lng: "en" })).toBe("Your session has ended. Please sign in again.");
  await olay("SIGNED_IN", oturum("a@x.com"));
  await act(async () => { await mockSignOut(); });
  expect(u.getByTestId(NEDEN)).toBeTruthy();
});

describe("YE-1: menüden başka bölüme geçince", () => {
  const go = (route: string) => act(async () => { mockGit(route); });

  it("KRİTİK SIRA: yarım form dönünce olduğu gibi açılır, bir kez; kaydedilince ya da boşsa geri gelmez", async () => {
    const u = await kur();
    await yarimForm(u);
    await go("dashboard");
    expect(kutu(u)).toBeUndefined();
    await go("patients");
    expect(form(u)).toEqual(["Mia", "Ayşe"]);
    await kaydet(u);
    expect(mockPost).toHaveBeenCalledWith("/patients", expect.objectContaining({ id: "h1", owner: "Ayşe" }), expect.anything(), expect.anything());
    await go("dashboard");
    await go("patients");
    expect(kutu(u)).toBeUndefined();
    await act(async () => void fireEvent.press(u.getByText("Yeni Hasta Kayıt"))); // açıldı, hiçbir şey yazılmadı
    expect(kutu(u)).toBe("");
    await go("dashboard");
    await go("patients");
    expect(kutu(u)).toBeUndefined();
  });

  it("KRİTİK: başka ekrandan «Hasta ekle» → kaydedince o ekrana dönülür; kaydedilen form Hastalar'da yeniden açılmaz", async () => {
    mockPost.mockResolvedValue({ status: "success", id: "h2" });
    const u = await kur();
    await gir(u);
    await act(async () => { mockAddFromHome(); });
    act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.form.adEtiketi")), "Boncuk"));
    await bas(u, "hasta-tur-kedi");
    await act(async () => void fireEvent.press(u.getByText(T("ayarlar.kaydet"))));
    expect([mockPost.mock.calls.length, mockRota]).toEqual([1, "dashboard"]);
    await go("patients");
    expect(kutu(u)).toBeUndefined();
  });

  it("KRİTİK SIRA: yarım DÜZENLEME varken başka ekrandan «Hasta ekle» boş yeni form açar; düzenleme kaybolmaz, sonraki gelişte açılır", async () => {
    mockPost.mockResolvedValue({ status: "success", id: "h2" });
    const u = await kur();
    await yarimForm(u);
    await go("dashboard");
    await act(async () => { mockAddFromHome(); });
    expect(kutu(u)).toBe("");
    act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.form.adEtiketi")), "Boncuk"));
    await bas(u, "hasta-tur-kedi");
    await act(async () => void fireEvent.press(u.getByText(T("ayarlar.kaydet"))));
    expect(mockPost).toHaveBeenCalledWith("/patients", expect.objectContaining({ name: "Boncuk" }), expect.anything(), expect.anything());
    await go("patients");
    expect(form(u)).toEqual(["Mia", "Ayşe"]);
  });

  it("KRİTİK: form ekrandayken bilerek çıkılırsa saklanmaz; aynı hesap yeniden girince boş", async () => {
    const u = await kur();
    await yarimForm(u);
    await act(async () => { await mockCikis(); });
    await gir(u);
    await go("patients");
    expect(kutu(u)).toBeUndefined();
  });
});
