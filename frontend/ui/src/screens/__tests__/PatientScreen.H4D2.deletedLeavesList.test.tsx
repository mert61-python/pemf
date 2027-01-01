// Author: mertaygn, cglrgrkn
/**
 * H4-D.2 — silinen hasta, liste yenilenemese de listeden ve sayfasından düşer.
 * KUSUR: silme 200 döndükten sonra `GET /patients` düşerse ekran eski listeyi tutuyordu; silinen hastanın sayfası "Seans başlat" ile açık kalıyordu.
 * GERÇEK: ekran + geniş pencerede yan sayfa. SAHTE: ağ sınırı, bildirim, oturum / operatör / profil girdileri, pencere ölçüsü.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => true }));
jest.mock("@/hooks/useSidePanel", () => ({ ...jest.requireActual("@/hooks/useSidePanel"), useSidePanel: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { AppNavProvider } from "@/context/AppNavContext";
import { PatientScreen } from "@/screens/PatientScreen";
import { refuse } from "@/services/__tests__/httpRefusal";
import { profilSozlugu } from "@/utils/profileTerms";
import { ciftTikPayi, HASTA } from "./patientScreenRig";

const T = (k: string) => i18n.t(k as never) as unknown as string;
const LIST = [HASTA("mia", "Mia"), HASTA("boncuk", "Boncuk"), { ...HASTA("", "Eski"), id: undefined }];
let listFails: boolean;

async function open() {
  listFails = false;
  mockApiGet.mockImplementation(async (path: string, fallback: unknown) =>
    path.split("?")[0] !== "/patients" ? { status: "success", data: [] } : listFails ? fallback : { status: "success", data: LIST });
  const u = render(<AppNavProvider navigateTo={jest.fn()}><PatientScreen /></AppNavProvider>);
  await act(async () => {});
  listFails = true; // bundan sonraki her yenileme düşer
  return u;
}
type Screen = Awaited<ReturnType<typeof open>>;
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });
const row = (u: Screen, key: string) => u.queryByTestId(`hasta-kart-${key}`);
const page = (u: Screen) => u.queryByTestId("hasta-sayfasi-sil");
const fails = (code: number) => async (_p: string, _b: unknown, fallback: unknown, o: Parameters<typeof refuse>[0]) => {
  refuse(o, code, "Hasta bulunamadı.");
  return fallback;
};

beforeEach(() => { mockApiPost.mockReset().mockResolvedValue({ status: "success" }); });

it.each([
  ["silindi", () => mockApiPost.mockResolvedValueOnce({ status: "success" })],
  ["zaten silinmiş (404)", () => mockApiPost.mockImplementationOnce(fails(404))],
])("KRİTİK tekil silme (%s), liste yenilenemiyor: sayfa kapanır, satır düşer, ötekiler kalır", async (_ad, answer) => {
  const u = await open();
  answer();
  await press(row(u, "mia")!);
  expect(!!page(u)).toBe(true);
  await press(page(u)!);
  // Düğüm değil mantıksal değer: düşen sınama bütün ağacı basmaya kalkıp belleği taşırıyordu.
  expect({ page: !!page(u), start: !!u.queryByText(T("hasta.sayfa.seansBaslat")) }).toEqual({ page: false, start: false });
});

it("KARŞIT: silinemedi (500) → sayfa açık, satır yerinde", async () => {
  const u = await open();
  mockApiPost.mockImplementationOnce(fails(500));
  await press(row(u, "mia")!);
  await press(page(u)!);
  expect([!!page(u), !!row(u, "mia")]).toEqual([true, true]);
});

/** Liste yenilenirken satırların yerinde iskelet durur; ekranın bildiği kayıtlar sekmedeki sayıdan okunur. */
const total = (u: Screen) => { const w = profilSozlugu({}); return u.queryByText(new RegExp(`^${w.tumKapsam}`))?.props.children as string | undefined; };
async function selecting() {
  const u = await open();
  expect(total(u)).toMatch(/\(3\)$/);
  mockApiGet.mockImplementation((path: string) => (path.split("?")[0] === "/patients" ? new Promise(() => {}) : Promise.resolve({ status: "success", data: [] })));
  await press(u.getByText(T("hasta.liste.sec")));
  return u;
}

it("KRİTİK seçilenleri silme: silinenler (kimliksiz eski kayıt dahil) yeni liste gelmeden düşer, öteki kalır", async () => {
  const u = await selecting();
  await press(u.getByTestId("hasta-secim-mia"));
  await press(u.getByTestId("hasta-secim-Eski"));
  await press(u.getByTestId("hasta-secim-cubugu-sil"));
  await press(u.getByTestId("hasta-secim-cubugu-vazgec"));
  expect(total(u)).toMatch(/\(1\)$/);
});

it("KRİTİK tümünü silme: yeni liste gelmeden hiçbir hasta kalmaz, seçim kipi kapanır; silinemediyse hepsi durur", async () => {
  const u = await selecting();
  const noList = mockApiGet.getMockImplementation()!;
  // Onaydaki sayı için liste sormadan önce bir kez okunur (GC-3); silmeden SONRAKİ okuma askıdadır.
  const countFirst = () => mockApiGet.mockImplementationOnce(async () => ({ status: "success", data: LIST })).mockImplementation(noList);
  mockApiPost.mockResolvedValueOnce({ status: "error" });
  countFirst();
  await press(u.getByTestId("hasta-hepsini-sil"));
  expect(["mia", "Eski", "boncuk"].map((k) => !!u.queryByTestId(`hasta-secim-${k}`))).toEqual([true, true, true]);
  await ciftTikPayi();
  countFirst();
  await press(u.getByTestId("hasta-hepsini-sil"));
  expect(!!u.queryByTestId("hasta-secim-cubugu-vazgec")).toBe(false);
  expect(total(u)).toBe(profilSozlugu({}).tumKapsam); // sayı yok: okunmuş liste boş
});
