// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Hastalar ekranı kartı: SHP-12 d (tür / ırk boşken "·") · SHP-13 f (ad kesik — satır sarar) · UX-058 (ev sahibinde "Sahip:" yok).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`) okunur; profil `useUserMode` sahtesiyle seçilir (ortak yardımcılar `patientScreenRig`).
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockNavigate = jest.fn();
const mockSecHasta = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSecHasta }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
let mockMasaustu = true;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => mockMasaustu }));


import { act, render, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen, turIrk } from "@/screens/PatientScreen";
import { ARASTIRMA, HASTA, SAHIP, VET, ata, stil, type Dugum, type Hasta, type Kip } from "./patientScreenRig";
import { openPatient } from "./patientSheet";
import { setWindow } from "../../components/domain/__tests__/windowSize";

function liste(hastalar: Hasta[]) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: hastalar } : null));
}

async function ekran(hastalar: Hasta[] = [HASTA("h1", "Mia")], kip: Kip = VET) {
  mockKip = kip;
  liste(hastalar);
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockKip = VET;
  mockMasaustu = true;
  mockToast.mockClear();
  mockNavigate.mockClear();
  mockSecHasta.mockClear();
  mockApiPost.mockClear();
});

describe("SHP-12 d · SHP-13 f · UX-058 — hasta kartı", () => {
  it("KRİTİK SHP-12 d: tür / ırk boşken tek başına '·' YOK; yalnız dolu olanlar yazılır", async () => {
    expect(turIrk({ species: "", breed: "" })).toBe("");
    expect(turIrk({ species: "Kedi", breed: "" })).toBe("Kedi");
    expect(turIrk({ species: "", breed: "Tekir" })).toBe("Tekir");
    expect(turIrk({ species: "Kedi", breed: " " })).toBe("Kedi");
    expect(turIrk({ species: "Kedi", breed: "Tekir" })).toBe("Kedi · Tekir");
    const u = await ekran([HASTA("h1", "Mia", { species: "", breed: "" }), HASTA("h2", "Pamuk", { breed: "" })]);
    expect(u.queryByText("·")).toBeNull();
    expect(u.queryByText(" · ")).toBeNull();
    expect(u.getByText("Kedi")).toBeTruthy();
  });

  it("KRİTİK UX-058: ev sahibinin kendi hayvanında 'Sahip' bilgisi YOK", async () => {
    const u = await ekran([HASTA("h1", "Mia", { owner: "" })], SAHIP);
    expect(u.getByText("Mia")).toBeTruthy();
    expect(within(u.getByTestId("hasta-bilgi-h1")).queryByText(i18n.t("hasta.kart.kiloAdi"))).not.toBeNull(); // bilgiler çizildi
    expect(u.queryByText(i18n.t("hasta.kart.sahipAdi"))).toBeNull();
    expect(u.queryByText(i18n.t("hasta.kart.belirtilmemis"))).toBeNull();
  });

  it("KARŞIT UX-058: veterinerde 'Sahip' bilgisi KALIR (araştırmada 'Grup' yazar)", async () => {
    const u = await ekran([HASTA("h1", "Mia")], VET);
    const bilgi = within(u.getByTestId("hasta-bilgi-h1"));
    expect([bilgi.queryByText(i18n.t("hasta.kart.sahipAdi")), bilgi.queryByText("Ayşe")]).not.toContain(null);
    u.unmount();
    const a = await ekran([HASTA("h1", "Mia", { owner: "Deney" })], ARASTIRMA);
    const ornek = within(a.getByTestId("hasta-bilgi-h1"));
    expect([ornek.queryByText(i18n.t("hasta.form.grupEtiketi")), ornek.queryByText("Deney")]).not.toContain(null);
    expect(ornek.queryByText(i18n.t("hasta.kart.sahipAdi"))).toBeNull();
  });

  it("KRİTİK SHP-13 f: hastanın sayfasında başlık SARAR — ad bloğu tabanlı (flex: 1 değil), düğmeler sığmazsa alt satıra iner; listede ad KESİLMEZ", async () => {
    setWindow(750, 1334); // yazı 1×; büyütülmüş yazıda ad satırın bütününü alır (PatientPage.DA50.titleWidth)
    const u = await ekran([HASTA("h1", "Boncuk Prenses")]);
    expect(u.getByText("Boncuk Prenses").props.numberOfLines).toBeUndefined();
    await openPatient(u, "Boncuk Prenses");
    const ad = within(u.getByTestId("hasta-sayfasi")).getByText("Boncuk Prenses") as unknown as Dugum;
    const adBlogu = ata(ad, (s) => s.flexDirection === "row" && s.alignItems === "center" && s.gap !== undefined);
    expect(adBlogu).not.toBeNull();
    const sol = stil(adBlogu!);
    expect(sol.flex).toBeUndefined(); // flex: 1 (taban 0) satırı hiç sardırmıyordu
    expect([sol.flexBasis, sol.minWidth, sol.flexGrow, sol.flexShrink]).toEqual([160, 160, 1, 1]); // simge (44) + boşluk: ada ≥ 100 px
    const satir = ata(adBlogu!.parent!, (s) => s.flexDirection === "row" && s.flexBasis === undefined);
    expect(satir && stil(satir).flexWrap).toBe("wrap");
  });
});

describe("UX-058 — ev sahibinde ekran dili 'Hayvanlarım'", () => {
  it("KRİTİK: ev sahibinde düğme 'Hayvan Ekle', sayaç 'N hayvan', arama 'Hayvan ara', boş liste 'Henüz kayıtlı hayvanınız yok.'", async () => {
    const u = await ekran([HASTA("h1", "Mia", { operator_email: "a@x.com" })], SAHIP);
    expect(u.queryByText(i18n.t("hasta.sozluk.sahip.ekle"))).not.toBeNull(); // assert (istisna değil)
    expect(u.queryByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit"))).toBeNull();
    expect(u.getByTestId("hasta-sayac").props.children).toBe(i18n.t("hasta.liste.toplamSahip", { count: 1 }));
    expect(u.queryByLabelText(i18n.t("hasta.sozluk.sahip.araEtiketi"))).not.toBeNull();
    u.unmount();
    const bos = await ekran([], SAHIP);
    expect(bos.getByText(i18n.t("hasta.sozluk.sahip.bos"))).toBeTruthy();
    expect(bos.queryByText(i18n.t("hasta.liste.bos"))).toBeNull();
  });

  it("KARŞIT: veteriner ekran dili AYNEN ('Yeni Hasta Kayıt', 'N hasta')", async () => {
    const u = await ekran([HASTA("h1", "Mia")], VET);
    expect(u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit"))).toBeTruthy();
    expect(u.getByTestId("hasta-sayac").props.children).toBe(i18n.t("hasta.liste.toplam", { count: 1 }));
    expect(u.queryByText(i18n.t("hasta.sozluk.sahip.ekle"))).toBeNull();
  });
});
