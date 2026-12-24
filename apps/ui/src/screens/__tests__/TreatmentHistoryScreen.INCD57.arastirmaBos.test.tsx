// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — INC-D-57 (Y681, R4a-11 MET-4 / X-A-G5b1b-1): araştırma profilinde boş Geçmiş "Seans ekranından seans başlatabilirsiniz"
 * diyordu, hemen altındaki düğme "Deney (AI Pro)" (INC-A-35) — ileti düğmeyle ÇELİŞİYORDU. Araştırma kolu kendi (kritik) anahtarı:
 * menüdeki gerçek adı (`kabuk.menu.deney`) söyler; veteriner metni AYNEN (`ana.kontrolPanelinden`).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
const mockApiGet = jest.fn(async () => []);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => (mockApiGet as (...x: unknown[]) => Promise<unknown>)(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
let mockKip = { userMode: "researcher", isExpert: false, isResearcher: true };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null }) }));
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));

import { act, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { ARASTIRMA, VET } from "./hastaEkraniAparati";

const T = (k: string) => i18n.t(k as never) as unknown as string;
async function ekran(kip: typeof VET) {
  mockKip = kip;
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}

describe("INC-D-57 — boş Geçmiş ipucu düğmeyle aynı adı söyler", () => {
  it("KRİTİK: araştırmada ipucu 'Deney (AI Pro)' ekranını anar ('Seans ekranı' DEMEZ); düğme de aynı ad", async () => {
    const u = await ekran(ARASTIRMA);
    const ipucu = T("seans.gecmis.bosArastirma");
    expect(u.queryByText(ipucu)).not.toBeNull();
    expect(ipucu).toContain(T("kabuk.menu.deney"));
    expect(u.queryByText(T("ana.kontrolPanelinden"))).toBeNull();
    expect(within(u.getByTestId("gecmis-bos-kontrol")).queryByText(T("kabuk.menu.deney"))).not.toBeNull();
  });

  it("KARŞIT: veterinerde ipucu AYNEN (`ana.kontrolPanelinden`, 'Seans' ekranı)", async () => {
    const u = await ekran(VET);
    expect(u.queryByText(T("ana.kontrolPanelinden"))).not.toBeNull();
    expect(u.queryByText(T("seans.gecmis.bosArastirma"))).toBeNull();
    expect(T("ana.kontrolPanelinden")).toContain(T("kabuk.menu.seans"));
  });
});
