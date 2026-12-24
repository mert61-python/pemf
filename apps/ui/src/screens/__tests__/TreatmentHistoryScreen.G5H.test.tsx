// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Seans Geçmişi (TreatmentHistoryScreen): UX-079 (boş listede ölü dışa aktarma / klasör düğmesi yok; ileti + tek düğme).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`); ortak yardımcılar `hastaEkraniAparati`.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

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
const mockNavigate = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockOpEposta = "a@x.com";
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: mockOpEposta, operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { ARASTIRMA, SAHIP, VET, type Kip } from "./hastaEkraniAparati";

const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-11-25", start_time: "10:00", session_status: "completed", operator_email: "a@x.com",
  treatment_mode: "Manuel", target_condition: "", duration_minutes: 5, frequency_hz: 10, intensity_mt: null, patient_notes: "", ...ek,
});

function api(liste: unknown[] | null) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) =>
    yol === "/history/statistics" ? { total_sessions: liste ? liste.length : 0 } : liste,
  );
}

async function ekran(liste: unknown[] | null, kip: Kip = VET) {
  mockKip = kip;
  api(liste);
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}

/** SHP-10: üst şerit "Seç" + "Dışa aktar ▾"; menüde PDF · Excel · iki klasör (testID — metin kapsamı izler). */
const SEC = "gecmis-secim-kipi";
const MENU = "gecmis-disa-aktar";
const DISA = ["gecmis-disa-pdf", "gecmis-disa-csv"];
const KLASOR = ["gecmis-rapor-klasoru", "gecmis-csv-klasoru"];
const varMi = (u: ReturnType<typeof render>, id: string) => u.queryByTestId(id) !== null;
async function menuyuAc(u: ReturnType<typeof render>) {
  if (varMi(u, MENU)) await act(async () => { fireEvent.press(u.getByTestId(MENU)); });
}

beforeEach(() => {
  mockKip = VET;
  mockOpEposta = "a@x.com";
  mockNavigate.mockClear();
});

describe("UX-079 — boş geçmişte ölü düğme yok; ileti + tek düğme", () => {
  it("KARŞIT: kayıt VARKEN arama eşleşmesizse liste boş GÖRÜNÜR ama düğmeler KALIR (boşluk süzülmemiş listeye bakar)", async () => {
    const u = await ekran([SEANS(1, "Tekir")]);
    await waitFor(() => expect(u.getAllByText("Tekir").length).toBeGreaterThan(0));
    fireEvent.changeText(u.getByPlaceholderText(profilSozlugu({ researcher: false }).gecmisAraYer), "zzz");
    await act(async () => {});
    expect(u.queryByText("Tekir")).toBeNull(); // ARA DOĞRULAMA: süzgeç listeyi boşalttı
    await menuyuAc(u);
    for (const m of [SEC, MENU, ...DISA, ...KLASOR]) expect([m, varMi(u, m)]).toEqual([m, true]);
    expect(u.queryByTestId("gecmis-bos-kontrol")).toBeNull();
  });

  it("KRİTİK: HİÇ seans yokken CSV / PDF / Seç düğmesi YOK (iki klasör KALIR — INC-D-48); ileti + 'Kontrol' → Kontrol ekranı", async () => {
    const u = await ekran([]);
    await menuyuAc(u);
    for (const m of [SEC, ...DISA]) expect([m, varMi(u, m)]).toEqual([m, false]);
    for (const m of KLASOR) expect([m, varMi(u, m)]).toEqual([m, true]);
    expect(u.getByText(i18n.t("seans.gecmis.kayitYok"))).toBeTruthy();
    expect(u.getByText(i18n.t("ana.kontrolPanelinden"))).toBeTruthy();
    fireEvent.press(u.getByTestId("gecmis-bos-kontrol"));
    expect(mockNavigate).toHaveBeenCalledWith("control");
    // INC-A-35 (Y647): düğme menüdeki gerçek adı taşır (UX-072 sonrası `kabuk.menu.kontrol` ölü anahtardı, INC-A-29 sildi)
    expect(u.queryByText(i18n.t("kabuk.menu.seans"))).not.toBeNull();
  });

  it("KARŞIT: seans VARKEN düğmeler AYNEN; araştırmada da Kontrol düğmesi; savunma katmanı: ekran Kontrol'e giremeyen profille DOĞRUDAN çizilirse yalnız ileti (ev sahibinde seanslar sekmesi YOK — ulaşılamaz dal, INC-D-48 TD-2)", async () => {
    const dolu = await ekran([SEANS(1, "Tekir")]);
    await waitFor(() => expect(dolu.getAllByText("Tekir").length).toBeGreaterThan(0));
    await menuyuAc(dolu);
    for (const m of [SEC, MENU, ...DISA, ...KLASOR]) expect([m, varMi(dolu, m)]).toEqual([m, true]);
    expect(dolu.queryByTestId("gecmis-bos-kontrol")).toBeNull();
    dolu.unmount();
    const arastirma = await ekran([], ARASTIRMA);
    expect(arastirma.queryByTestId("gecmis-bos-kontrol")).not.toBeNull(); // sahip kararı 2026-08-06: araştırma Kontrol'e girer
    expect(arastirma.queryByText(i18n.t("kabuk.menu.deney"))).not.toBeNull(); // araştırma menüsündeki ad: "Deney (AI Pro)"
    arastirma.unmount();
    const bos = await ekran([], SAHIP);
    expect(bos.getByText(i18n.t("seans.gecmis.kayitYok"))).toBeTruthy();
    expect(bos.queryByTestId("gecmis-bos-kontrol")).toBeNull();
    await menuyuAc(bos);
    expect(varMi(bos, DISA[1])).toBe(false);
  });

  it("KARŞIT: yükleme HATASINDA ve kimliksizken boş durum düğmesi çıkmaz (liste boş görünür ama 'kayıt yok' değildir)", async () => {
    const hata = await ekran(null);
    expect(hata.getByText(i18n.t("seans.gecmis.yuklenemedi"))).toBeTruthy();
    expect(hata.queryByTestId("gecmis-bos-kontrol")).toBeNull();
    await menuyuAc(hata);
    expect(varMi(hata, DISA[1])).toBe(true); // hata ≠ boş: kayıt olabilir → dışa aktarma satırları KALIR
    hata.unmount();
    mockOpEposta = "";
    const kimliksiz = await ekran([]);
    expect(kimliksiz.queryByTestId("gecmis-bos-kontrol")).toBeNull();
  });
});
