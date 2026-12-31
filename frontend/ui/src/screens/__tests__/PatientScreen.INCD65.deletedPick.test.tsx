// Author: mertaygn, cglrgrkn
/**
 * R243 D:G6a2 — INC-D-65 (Y701, R4a16-BUT-2): SİLİNEN HAYVAN SEÇİLİ KALMAZ.
 * KUSUR: silme (tekil · seçilenler · tümü) seçili hastaya dokunmuyordu → sonraki analiz / seans SİLİNMİŞ kimliğe yazılıyor, kalan aynı adlı
 * hayvanın kartında hiç görünmüyordu; ev sahibinde kalan tek hayvan da kendiliğinden seçilmiyordu (PatientGate `seciliAd` doluyken döner).
 * KURAL: silinen (ya da sunucunun "zaten yok" dediği) kimlik seçiliyse seçim düşer; silinmeyen / başka hastanın seçimi AYNEN kalır.
 * GERÇEK: ekran + AppNavProvider (seçim durumu). SAHTE: ağ sınırı, bildirim, oturum / operatör / profil girdileri.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { PatientScreen } from "@/screens/PatientScreen";
import { refuse } from "@/services/__tests__/httpRefusal";
import { HASTA } from "./patientScreenRig";

const T = (k: string) => i18n.t(k as never) as unknown as string;
let nav: ReturnType<typeof useAppNav>;
function Gozcu() {
  nav = useAppNav();
  return null;
}
const LISTE = [HASTA("mia-1", "Mia"), HASTA("mia-2", "Mia"), HASTA("boncuk", "Boncuk"), { ...HASTA("", "Eski"), id: undefined }];
const sec = (id: string | undefined, name: string) => act(async () => { nav.setSelectedPatient({ id, name, species: "Kedi" }); });

async function ekran() {
  mockApiGet.mockImplementation(async (yol: string) => ({ status: "success", data: yol.split("?")[0] === "/patients" ? LISTE : [] }));
  const u = render(<AppNavProvider navigateTo={jest.fn()}><Gozcu /><PatientScreen /></AppNavProvider>);
  await act(async () => {});
  return u;
}
type Ekran = Awaited<ReturnType<typeof ekran>>;
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });
async function sayfadanSil(u: Ekran, id: string) {
  await bas(u.getByTestId(`hasta-kart-${id}`));
  await bas(u.getByTestId("hasta-sayfasi-sil"));
}
const ciftDokunusPayi = () => act(async () => { await new Promise((c) => setTimeout(c, 450)); }); // Button aynı düğmeyi hemen ikinci kez almaz
async function secilenleriSil(u: Ekran, idler: string[]) {
  await ciftDokunusPayi();
  const secDugmesi = u.queryByText(T("hasta.liste.sec")); // başarılı silmeden sonra seçim kipi AÇIK kalır
  if (secDugmesi) await bas(secDugmesi);
  for (const id of idler) await bas(u.getByTestId(`hasta-secim-${id}`));
  await bas(u.getByTestId("hasta-secim-cubugu-sil"));
}

beforeEach(() => {
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success" });
  mockConfirm.mockReset();
  mockConfirm.mockResolvedValue(true);
});

describe("INC-D-65 — silinen hayvan seçili kalmaz", () => {
  it("KRİTİK tekil silme: silinen seçiliyse seçim düşer; aynı adlı öteki hayvan silinirse seçim KALIR (kimlikle)", async () => {
    const u = await ekran();
    await sec("mia-2", "Mia");
    await sayfadanSil(u, "mia-1");
    expect(nav.selectedPatient?.id).toBe("mia-2");
    await sayfadanSil(u, "mia-2");
    expect(nav.selectedPatient).toBeNull();
  });

  it("KRİTİK 'zaten silinmiş' (404): seçim yine düşer; gerçek hata (500) ve reddedilen onay seçime DOKUNMAZ", async () => {
    const u = await ekran();
    await sec("boncuk", "Boncuk");
    const hatayla = (durum: number) => mockApiPost.mockImplementationOnce(async (_y: string, _g: unknown, yedek: unknown, s: Parameters<typeof refuse>[0]) => {
      refuse(s, durum, "Hasta bulunamadı.");
      return yedek;
    });
    hatayla(500);
    await sayfadanSil(u, "boncuk");
    expect(nav.selectedPatient?.id).toBe("boncuk");
    mockConfirm.mockResolvedValueOnce(false);
    await sayfadanSil(u, "boncuk");
    expect(nav.selectedPatient?.id).toBe("boncuk");
    hatayla(404);
    await sayfadanSil(u, "boncuk");
    expect(nav.selectedPatient).toBeNull();
  });

  it("KRİTİK seçilenleri silme: silinenler içindeyse seçim düşer, değilse KALIR; başarısızsa KALIR", async () => {
    const u = await ekran();
    await sec("boncuk", "Boncuk");
    mockApiPost.mockResolvedValueOnce({ status: "error" });
    await secilenleriSil(u, ["boncuk"]);
    expect(nav.selectedPatient?.id).toBe("boncuk");
    await bas(u.getByTestId("hasta-secim-cubugu-vazgec"));
    await secilenleriSil(u, ["mia-1", "mia-2"]);
    expect(nav.selectedPatient?.id).toBe("boncuk");
    await secilenleriSil(u, ["mia-1", "boncuk"]);
    expect(nav.selectedPatient).toBeNull();
    await sec(undefined, "Eski"); // kimliksiz eski kayıt: anahtarı adı
    await secilenleriSil(u, ["Eski"]);
    expect(nav.selectedPatient).toBeNull();
  });

  it("KRİTİK tümünü silme: seçim düşer (kimliksiz eski seçim dahil); başarısızsa KALIR", async () => {
    const u = await ekran();
    await sec(undefined, "Mia");
    await bas(u.getByText(T("hasta.liste.sec")));
    mockApiPost.mockResolvedValueOnce({ status: "error" });
    await bas(u.getByText(T("hasta.sil.tumunuSil")));
    expect(nav.selectedPatient?.name).toBe("Mia");
    await ciftDokunusPayi();
    await bas(u.getByText(T("hasta.sil.tumunuSil")));
    expect(nav.selectedPatient).toBeNull();
  });

  it("GEÇ GELEN: silme isteği sürerken başka hasta seçilirse YENİ seçim düşmez (bayat kapanış değil, o anki seçim)", async () => {
    const u = await ekran();
    await sec("boncuk", "Boncuk");
    let bitir: (v: unknown) => void = () => {};
    mockApiPost.mockImplementationOnce(() => new Promise((c) => { bitir = c; }));
    await sayfadanSil(u, "boncuk");
    await sec("mia-1", "Mia");
    await act(async () => { bitir({ status: "success" }); });
    expect(nav.selectedPatient?.id).toBe("mia-1");
  });
});
