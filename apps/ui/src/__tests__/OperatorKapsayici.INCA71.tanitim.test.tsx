// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (3) (Y729 · VG-2) — hekim kilidi yalnız GERÇEK seans sürerken ertelenir. KUSUR: `PemfApp.OperatorKapsayici` görünen görüntüyü
 * okuyordu → tanıtımın örnek seansı sürdükçe etkileşimsiz ekran kilitlenmiyordu. GERÇEK: PemfApp ağacı + tanıtım deposunun görüntüsü.
 */
import React from "react";
import { act, render } from "@testing-library/react-native";

import { tanitimDeposu } from "@/ogretici/tanitimKarti";

let mockCanli: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli, LiveDataProvider: ({ children }: any) => children }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "a@klinik.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() }),
  AuthProvider: ({ children }: any) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: any) => children }));
let mockErtele: boolean | undefined;
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => null,
  OperatorProvider: ({ children, sessionActive }: any) => {
    mockErtele = sessionActive;
    return children;
  },
}));
jest.mock("@/screens/WelcomeScreen", () => ({ WelcomeScreen: () => null }));

import { AuthGate } from "@/PemfApp";

const gercek = (isActive: boolean): any => ({ activeTreatment: { isActive }, coils: [], notifications: [] });
const kilitErtelenir = async () => {
  render(<AuthGate />);
  await act(async () => {});
  return mockErtele;
};

beforeAll(() => void tanitimDeposu.seridiBagla());
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("KRİTİK: tanıtımın ÖRNEK seansı hekim kilidini ertelemez", async () => {
  tanitimDeposu.ac(null);
  tanitimDeposu.yanitla("POST", "/session/start", { duration_minutes: 20, frequency: 50, intensity: 1, mode: "Otomatik", coil_ids: [1] });
  const ornek = tanitimDeposu.anlikGoruntu(gercek(false));
  expect(ornek.activeTreatment.isActive).toBe(true);
  mockCanli = { snapshot: ornek, gercekSnapshot: gercek(false) };
  expect(await kilitErtelenir()).toBe(false);
});

it("KRİTİK: GERÇEK seans kilidi erteler (tanıtımlı ve tanıtımsız bağlamda)", async () => {
  mockCanli = { snapshot: gercek(true), gercekSnapshot: gercek(true) };
  expect(await kilitErtelenir()).toBe(true);
  mockCanli = { snapshot: gercek(true) };
  expect(await kilitErtelenir()).toBe(true);
});
