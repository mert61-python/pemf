// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Hastalar ekranı FORMU: UX-115 (kutunun üstünde kalıcı etiket; klavyede "İleri" sonraki kutuya, sonuncuda kaydet).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`) okunur; profil `useUserMode` sahtesiyle seçilir (ortak yardımcılar `hastaEkraniAparati`).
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
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
let mockMasaustu = true;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => mockMasaustu }));


import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { TextInput } from "react-native";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { HASTA, VET, type Hasta, type Kip } from "./hastaEkraniAparati";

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

async function formAc(kip: Kip = VET) {
  const u = await ekran([HASTA("h1", "Mia")], kip);
  fireEvent.press(u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit")));
  return u;
}

describe("UX-115 — kalıcı etiket ve klavye 'İleri' zinciri", () => {
  it("KRİTİK: her kutunun ÜSTÜNDE kalıcı etiket — yazınca da görünür (yer tutucu kaybolsa da kutunun ne olduğu okunur)", async () => {
    const u = await formAc();
    for (const k of ["adEtiketi", "irkEtiketi", "kiloEtiketi", "sahipEtiketi"]) {
      const etiket = i18n.t(`hasta.form.${k}`);
      fireEvent.changeText(u.getByLabelText(etiket), "x");
      expect([k, u.queryAllByText(etiket).length]).toEqual([k, 1]); // görünür Text (erişilebilirlik adı ayrıca)
    }
  });

  it("KRİTİK: 'İleri' sonraki kutuya odaklanır; sonuncuda 'Bitti' kaydeder (ayrı Kaydet dokunuşu gerekmez)", async () => {
    const u = await formAc();
    const kutular = u.UNSAFE_getAllByType(TextInput).filter((k) => k.props.returnKeyType !== undefined);
    expect(kutular.length).toBeGreaterThanOrEqual(5);
    const son = kutular[kutular.length - 1];
    expect(kutular.slice(0, -1).map((k) => k.props.returnKeyType)).toEqual(kutular.slice(0, -1).map(() => "next"));
    expect(son.props.returnKeyType).toBe("done");
    const odak = jest.spyOn((kutular[1].instance as { focus: () => void }), "focus");
    fireEvent(kutular[0], "submitEditing");
    expect(odak).toHaveBeenCalledTimes(1);
    expect(mockApiPost).not.toHaveBeenCalled(); // ara kutu kaydetmez
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Pamuk");
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.turEtiketi")), "Kedi");
    await act(async () => { fireEvent(son, "submitEditing"); });
    expect(mockApiPost).toHaveBeenCalledWith("/patients", expect.objectContaining({ name: "Pamuk", species: "Kedi" }), { status: "error" });
  });
});
