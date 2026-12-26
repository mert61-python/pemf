// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — INC-D-63 (Y698, R4a-15 BT-1): Hayvanlarım (ev sahibi) / Örnekler (araştırma) listesinde eşleşmemiş cihaz iletisi
 * ("… hastaları görmek için …") ve yükleme hatası ("Hastalar yüklenemedi") profile bakmadan "hasta" diyordu. Profil başına metin (INC-E-24 /
 * INC-E-38 (3) deseni); veteriner metinleri AYNEN; sunucunun 503 gerekçesi (KP-5 · 17) her profilde önce.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
let mockEslesmemis = false;
jest.mock("@/services/eslesmeDurumu", () => ({ eslesmeGerekliMi: () => mockEslesmemis, eslesmeDinle: () => () => {} }));

import { act, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { ARASTIRMA, SAHIP, VET, type Kip } from "./hastaEkraniAparati";

const T = (k: string) => i18n.t(k as never) as unknown as string;
async function hataliEkran(kip: Kip, eslesmemis: boolean) {
  mockKip = kip;
  mockEslesmemis = eslesmemis;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async () => ({ status: "error", data: [] }));
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}

describe("INC-D-63 — eşleşmemiş / yükleme hatası iletisi profilin diliyle", () => {
  it.each([
    ["pet_owner", SAHIP, "hasta.liste.eslesmeGerekliSahip", "hasta.liste.yuklenemediSahip"],
    ["researcher", ARASTIRMA, "hasta.liste.eslesmeGerekliArastirma", "hasta.liste.yuklenemediArastirma"],
    ["veterinarian", VET, "hasta.liste.eslesmeGerekli", "hasta.liste.yuklenemedi"],
  ])("KRİTİK %s: eşleşmemiş + yükleme hatası kendi metniyle", async (_ad, kip, eslesme, yuklenemedi) => {
    const a = await hataliEkran(kip as Kip, true);
    expect(a.queryByText(T(eslesme))).not.toBeNull();
    a.unmount();
    const b = await hataliEkran(kip as Kip, false);
    expect(b.queryByText(T(yuklenemedi))).not.toBeNull();
    b.unmount();
  });

  it("KARŞIT: ev sahibi / araştırma metni 'hasta' DEMEZ; veteriner metni AYNEN", () => {
    for (const k of ["hasta.liste.eslesmeGerekliSahip", "hasta.liste.eslesmeGerekliArastirma", "hasta.liste.yuklenemediSahip", "hasta.liste.yuklenemediArastirma"]) {
      expect([k, /hasta/i.test(T(k))]).toEqual([k, false]);
    }
    expect(T("hasta.liste.yuklenemedi")).toBe("Hastalar yüklenemedi. Bağlantıyı kontrol edin.");
  });
});
