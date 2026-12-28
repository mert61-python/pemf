// Author: mertaygn, cglrgrkn
/**
 * INC-E-45 (3) (R4a20-MET-4, INC-D-79'un kalan yeri) — "Seans başlat" iletisi açılan ekranı MENÜDEKİ adıyla söyler: veterinerde "Seans",
 * araştırmada "Deney". Menüde olmayan "kontrol paneli" adı TR + EN hiçbir profilde yazmaz.
 */
const mockToast = jest.fn();
const mockGit = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ status: "success", data: [{ id: "p1", name: "Boncuk", species: "Kedi", operator_email: "a@x.com" }] })),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockGit, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/services/eslesmeDurumu", () => ({ eslesmeGerekliMi: () => false, eslesmeDinle: () => () => {} }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";

import { PatientScreen } from "@/screens/PatientScreen";
import { ARASTIRMA, VET, type Kip } from "./hastaEkraniAparati";
import { openPatient } from "./patientSheet";

beforeAll(() => __bayrakTestiAyarla(true));
afterAll(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it.each([
  ["tr", "veterinarian", VET, "kabuk.menu.seans", (ad: string) => `Boncuk için ${ad} ekranı açılıyor.`],
  ["tr", "researcher", ARASTIRMA, "kabuk.menu.kisaDeney", (ad: string) => `Boncuk için ${ad} ekranı açılıyor.`],
  ["en", "veterinarian", VET, "kabuk.menu.seans", (ad: string) => `Opening the ${ad} screen for Boncuk.`],
  ["en", "researcher", ARASTIRMA, "kabuk.menu.kisaDeney", (ad: string) => `Opening the ${ad} screen for Boncuk.`],
] as const)("%s · %s: ileti açılan ekranı menüdeki adıyla söyler", async (dil, _profil, kip, menu, beklenen) => {
  await i18n.changeLanguage(dil);
  mockKip = kip as Kip;
  mockToast.mockClear();
  mockGit.mockClear();
  const u = render(<PatientScreen />);
  await act(async () => {});
  await openPatient(u, "Boncuk");
  fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.seansBaslatEtiketi", { name: "Boncuk" })));
  expect(mockToast.mock.calls).toEqual([[beklenen(i18n.t(menu)), "success"]]);
  expect(mockGit.mock.calls).toEqual([["control"]]);
  u.unmount();
});
