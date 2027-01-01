/**
 * KP-3 C · PatientScreen silmenin KİMLİK kapıları (hasta kaydı) — her test bir DAVRANIŞ iddiası:
 *  (Kart silmenin kimliksiz kapısı arayüzden ULAŞILAMAZ: kimlik yokken / düşünce liste kayıt göstermez — KP-4 notu.)
 *  - "Tümünü sil" onayı REDDEDİLİRSE istek gitmez.
 *  - Kayıtlı operatörlü klinikte "Tümünü seç" yalnız BAŞKA hekimin hastalarını kapsıyorsa toplu silme istek göndermez, onay sormaz ve
 *    "başka hekimin kaydı silinemez" denir (D2.72 · Y92).
 * SAHTE: apiClient (ağ sınırı) · bildirim · bağlamlar (oturum / operatör / profil / gezinme — girdi) · masaüstü ana makine kararı.
 * GERÇEK: ekran + silinebilir kuralı (utils/patientScope) + çoklu seçim kancası. ⚠️ Ürün kodu DEĞİŞMEDİ — yalnız test.
 */
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
let mockProfil = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockProfil, isExpert: mockProfil === "veterinarian", isResearcher: mockProfil === "researcher" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "klinik@ortak.com" } }) }));
let mockOp: Record<string, unknown> | null = null;
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
// Y349: arayüz cihaz DIŞINDA (telefon / LAN) — başkasının kaydı yalnız cihazın kendi ekranından silinir (girdi).
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => false }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { PatientScreen } from "@/screens/PatientScreen";
import { profilSozlugu } from "@/utils/profileTerms";
import { baskaHekimSilmeMetni } from "@/utils/patientScope";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SK = profilSozlugu({ petOwner: false, researcher: false });
const OPERATORLER = [{ email: "v@x.com" }, { email: "baska@x.com" }];
const hasta = (id: string, ad: string, eposta: string) => ({
  id, name: ad, species: "Kedi", breed: "", age: "3", weight: "4", owner: "", vet_contact: "", owner_email: "", operator_email: eposta,
});

async function ekran(liste: unknown[]) {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: liste } : { status: "success", data: [] }));
  const u = render(<PatientScreen />);
  await act(async () => {});
  await act(async () => {
    // Kimlik yokken kapsam düğmesi ÇİZİLMEZ → varsa basılır.
    const tum = u.queryByLabelText(T("hasta.liste.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk, kayitlarAd: SK.kayitlarAd }));
    if (tum) fireEvent.press(tum);
  });
  return u;
}

beforeEach(() => {
  mockConfirm.mockReset();
  mockConfirm.mockImplementation(async () => true);
  mockApiGet.mockReset();
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success" });
  mockToast.mockReset();
});

describe("BG61 — silme penceresi ve iletileri profilin diliyle", () => {
  afterEach(() => { mockProfil = "veterinarian"; });
  const PROFILLER = [
    ["researcher", "Örneği Sil", "Fantom A adlı örneğin kaydı KALICI olarak silinecek. Bu işlem geri alınamaz. Seansları ve analizleri silinmez, Geçmiş'te kalır.", "Örnek silindi.", "Seçili Örnekleri Sil", /^2 örnek kaydı KALICI/, "2 örnek silindi."],
    ["pet_owner", "Hayvanı Sil", "Fantom A adlı hayvanın kaydı KALICI olarak silinecek. Bu işlem geri alınamaz. Analizleri silinmez, Geçmiş'te kalır.", "Hayvan silindi.", "Seçili Hayvanları Sil", /^2 hayvan kaydı KALICI/, "2 hayvan silindi."],
    ["veterinarian", "Hasta Sil", "Fantom A adlı hastanın kaydı KALICI olarak silinecek. Bu işlem geri alınamaz. Seansları ve analizleri silinmez, Geçmiş'te kalır.", "Hasta silindi.", "Seçili Hastaları Sil", /^2 hasta kaydı KALICI/, "2 hasta silindi."],
  ] as const;

  it.each(PROFILLER)("KRİTİK: %s — toplu silme", async (profil, _b, _s, _t, baslik, govde, sonuc) => {
    mockProfil = profil;
    mockOp = { operatorEmail: "v@x.com", operators: OPERATORLER, kimlikDbOkunamiyor: false };
    const u = await ekran([hasta("p1", "Fantom A", "v@x.com"), hasta("p2", "Fantom B", "v@x.com")]);
    await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-tumunu")); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-sil")); });
    expect(mockConfirm).toHaveBeenCalledWith(baslik, expect.stringMatching(govde), T("ortak.sil"), { tehlikeli: true });
    expect(mockToast).toHaveBeenLastCalledWith(sonuc, "success");
  });

  it.each([["researcher", "1/2 örnek silindi."], ["pet_owner", "1/2 hayvan silindi."], ["veterinarian", "1/2 hasta silindi."]])("%s — sunucu yalnız birini silebildiyse iletide yazar", async (profil, sonuc) => {
    mockProfil = profil;
    mockOp = { operatorEmail: "v@x.com", operators: OPERATORLER, kimlikDbOkunamiyor: false };
    mockApiPost.mockResolvedValue({ status: "success", silinen: 1 });
    const u = await ekran([hasta("p1", "Fantom A", "v@x.com"), hasta("p2", "Fantom B", "v@x.com")]);
    await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-tumunu")); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-sil")); });
    expect(mockToast).toHaveBeenLastCalledWith(sonuc, "success");
  });

  it.each(PROFILLER)("KRİTİK: %s — hasta sayfasından tek silme", async (profil, baslik, soru, sonuc) => {
    mockProfil = profil;
    mockOp = { operatorEmail: "v@x.com", operators: OPERATORLER, kimlikDbOkunamiyor: false };
    const u = await ekran([hasta("p1", "Fantom A", "v@x.com")]);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-kart-p1")); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-sil")); });
    expect(mockConfirm).toHaveBeenCalledWith(baslik, soru, T("ortak.sil"), { tehlikeli: true });
    expect(mockToast).toHaveBeenLastCalledWith(sonuc, "success");
  });
});

it("'Tümünü sil' onayı reddedilirse istek gitmez", async () => {
  mockOp = { operatorEmail: "v@x.com", operators: OPERATORLER, kimlikDbOkunamiyor: false };
  const u = await ekran([hasta("p1", "Boncuk", "v@x.com")]);
  mockConfirm.mockImplementationOnce(async () => false);
  await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); }); // SHP-12 d (R243 E:G5-H): "Tüm Hastaları Sil" artık "Seç" kipinin İÇİNDE
  await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  expect(mockApiPost).not.toHaveBeenCalled();
});

it("yalnız başka hekimin hastaları seçiliyse toplu silme istek göndermez, onay sormaz; 'başka hekim' denir", async () => {
  mockOp = { operatorEmail: "v@x.com", operators: OPERATORLER, kimlikDbOkunamiyor: false };
  const u = await ekran([hasta("p2", "Pamuk", "baska@x.com"), hasta("p3", "Zeytin", "baska@x.com")]);
  await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); });
  await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-tumunu")); });
  await act(async () => { fireEvent.press(u.getByTestId("hasta-secim-cubugu-sil")); });
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(mockApiPost).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenLastCalledWith(baskaHekimSilmeMetni(), "error");
});
