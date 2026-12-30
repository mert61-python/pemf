// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #50 — profil seçme ekranındaki «Çıkış Yap» sormadan çıkıyordu (kabuk ve Ayarlar soruyordu). Üçü de aynı soruyu sorar.
 * GERÇEK: ekran + `useSignOut` + `useTeardownGuard`; sahte olan onay penceresi, canlı veri ve oturum.
 */
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: (...a: unknown[]) => mockConfirm(...a), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/accountHop", () => ({ onaySonrasiEngel: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/LangPicker", () => ({ LangPicker: () => null }));
jest.mock("@/components/domain/RunningSessionStrip", () => ({ RunningSessionStrip: () => null }));
jest.mock("@/tutorial/DemoButton", () => ({ DemoButton: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ dogrulanamadi: false, dogrulamaNedeni: null }) }));
const mockLogout = jest.fn(async () => undefined);
let mockAccounts: string[] | undefined;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@klinik.com" }, hesaplar: mockAccounts, logout: mockLogout }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import "@/i18n";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const T = (key: string, options?: object) => (i18n.t as unknown as (k: string, o?: object) => string)(key, options);
const signOut = async () => {
  const u = render(<WelcomeScreen />);
  await act(async () => void fireEvent.press(u.getByLabelText(T("kabuk.cikis.etiket"))));
};

beforeEach(() => {
  mockConfirm.mockReset().mockResolvedValue(true);
  mockLogout.mockClear();
  mockAccounts = ["a@klinik.com"];
});

it("KRİTİK: önce sorar; vazgeçilince oturum açık kalır", async () => {
  mockConfirm.mockResolvedValue(false);
  await signOut();
  expect(mockConfirm.mock.calls).toEqual([[T("kabuk.cikis.baslik"), T("kabuk.cikis.govde"), T("kabuk.cikis.etiket")]]);
  expect(mockLogout).not.toHaveBeenCalled();
});

it("onaylanınca bir kez çıkılır", async () => {
  await signOut();
  expect(mockLogout).toHaveBeenCalledTimes(1);
});

it.each([[["a@klinik.com", "b@klinik.com"], 2], [undefined, 1]])("açık hesap sayısına göre sorar: %j", async (accounts, count) => {
  mockAccounts = accounts;
  await signOut();
  expect(mockConfirm.mock.calls[0]).toEqual(count > 1
    ? [T("kabuk.cikis.tumHesaplar"), T("kabuk.cikis.tumHesaplarGovde", { hesapSayisi: count }), T("kabuk.cikis.tumunden")]
    : [T("kabuk.cikis.baslik"), T("kabuk.cikis.govde"), T("kabuk.cikis.etiket")]);
});
