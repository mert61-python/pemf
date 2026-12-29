// Author: mertaygn, cglrgrkn
/**
 * INC-A-30 (Y639 · E:G5-H K-e23 / K-e24 — UX-110'un PatientGate kolu, DÜŞÜK) — ev sahibinin tek hayvanı varken Teşhis / Kedim ekranı her
 * açılışta "Hayvanınızı seçin" kapısında bekliyordu (UX-110: "tek hayvan varsa kendiliğinden seçili").
 * KURAL: YALNIZ ev sahibinde, kimlik VARKEN (Y103 fail-closed), KAPSAMDAKİ (D2.68 / Y115 — seçiciyle aynı `effectiveScope` + `inScope`) kayıt
 * TAM 1 ise o seçilir. İki + hayvan, kimliksiz kip, klinik / araştırma profili → kendiliğinden seçim YOK (yanlış hasta riski). GEÇ GELEN VERİ:
 * kimlik sonradan gelirse (operatör seçildi) o an seçilir.
 */
import React from "react";
import { act, render } from "@testing-library/react-native";
import { Text } from "react-native";

const mockNav = { selectedPatient: null as null | { id: string; name: string }, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
const mockMode = { isExpert: false, isResearcher: false };
const mockOp = { operatorEmail: "sahip@ev.com", operators: [{ email: "sahip@ev.com" }], kimlikDbOkunamiyor: false };
const mockApiGet = jest.fn();

jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));
const mockCanli = { wsConnected: true };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));

import { PatientGate } from "../PatientGate";

const KENDI = { id: "p1", name: "Pamuk", species: "Kedi", operator_email: "sahip@ev.com" };
const BASKA = { id: "p9", name: "Zeytin", species: "Köpek", operator_email: "dr.b@klinik.com" };
const ciz = async () => {
  const u = render(<PatientGate><Text>ICERIK</Text></PatientGate>);
  await act(async () => {});
  return u;
};

beforeEach(() => {
  mockNav.selectedPatient = null;
  mockNav.setSelectedPatient.mockClear();
  mockMode.isExpert = false;
  mockMode.isResearcher = false;
  mockOp.operatorEmail = "sahip@ev.com";
  mockOp.operators = [{ email: "sahip@ev.com" }];
  mockApiGet.mockReset().mockResolvedValue({ status: "success", data: [KENDI, BASKA] });
  mockCanli.wsConnected = true;
});

// INC-A-56 (3) (Y701 · R4a16-VG-3 · GEÇ GELEN VERİ): okuma başarısızsa bir daha denenmiyordu — tek hayvan seçilmez, boş listede karşılama çıkmaz;
// ekran yeniden açılana dek. Bağlantı her geldiğinde (ve değiştiğinde) yeniden okunur.
// ⚠️ INC-A-63 (TD-7): bağlantı SABİTKEN gelen tek 503 bu düzeltmenin KAPSAMINDA DEĞİL (ekran yeniden açılınca okunur; hayvan elle seçilebilir).
describe("INC-A-56 (3) VG-3 — okuma başarısızsa bağlantı gelince yeniden okunur", () => {
  it("KRİTİK SIRA: bağlantısızken okuma null → bağlantı gelir → yeniden okunur → tek hayvan seçilir", async () => {
    mockCanli.wsConnected = false;
    mockApiGet.mockResolvedValueOnce(null);
    const u = await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
    mockCanli.wsConnected = true;
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "p1", name: "Pamuk", species: "Kedi", kendiliginden: "pet_owner" });
  });

  it("KARŞIT: bağlantı değişmezse yeniden çizimde ve zamanla yeniden okuma YOK (yoklama döngüsü kurulmaz)", async () => {
    jest.useFakeTimers();
    try {
      const u = await ciz();
      expect(mockApiGet).toHaveBeenCalledTimes(1);
      await act(async () => void jest.advanceTimersByTime(120_000));
      u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
      await act(async () => void jest.advanceTimersByTime(120_000));
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("INC-A-30 — ev sahibinde kapsamdaki TEK hayvan kendiliğinden seçili", () => {
  it("KRİTİK: kendi 1 hayvan (+ başkasının) → o seçilir", async () => {
    await ciz();
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "p1", name: "Pamuk", species: "Kedi", kendiliginden: "pet_owner" });
  });

  it("KRİTİK (Y115): kayıtlı operatörlü cihazda sahipsiz hayvan SAYILMAZ — kendi 1 + sahipsiz 1 → kendi seçilir", async () => {
    mockApiGet.mockResolvedValue({ status: "success", data: [KENDI, { ...KENDI, id: "p0", name: "Sahipsiz", operator_email: "" }] });
    await ciz();
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "p1", name: "Pamuk", species: "Kedi", kendiliginden: "pet_owner" });
  });

  it("KARŞIT (Kural 2): operatörsüz cihazda sahipsiz de kapsamda → kendi 1 + sahipsiz 1 = 2 → seçilmez", async () => {
    mockOp.operators = [];
    mockApiGet.mockResolvedValue({ status: "success", data: [KENDI, { ...KENDI, id: "p0", name: "Sahipsiz", operator_email: "" }] });
    await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });

  it("KARŞIT: kendi 2 hayvan → seçilmez (kullanıcı seçer)", async () => {
    mockApiGet.mockResolvedValue({ status: "success", data: [KENDI, { ...KENDI, id: "p2", name: "Boncuk" }] });
    await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });

  it("KARŞIT (Y103): kimliksizken liste İSTENMEZ, seçim YOK", async () => {
    mockOp.operatorEmail = "";
    await ciz();
    expect(mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/patients"))).toHaveLength(0);
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });

  it.each([
    ["veteriner", true, false],
    ["araştırma", false, true],
  ])("KARŞIT: %s profilinde tek kayıt olsa da kendiliğinden seçim YOK", async (_ad, uzman, arastirma) => {
    mockMode.isExpert = uzman;
    mockMode.isResearcher = arastirma;
    mockApiGet.mockResolvedValue({ status: "success", data: [KENDI] });
    await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });

  it("KARŞIT: liste okunamadı (null yanıt) → seçim YOK, kapı açık", async () => {
    mockApiGet.mockResolvedValue(null);
    const u = await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
    expect(u.queryByText("ICERIK")).toBeNull();
  });

  it("KARŞIT: zaten seçiliyse liste istenmez", async () => {
    mockNav.selectedPatient = { id: "p1", name: "Pamuk" };
    await ciz();
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it("GEÇ GELEN VERİ: kimlik SONRADAN gelir → o an seçilir", async () => {
    mockOp.operatorEmail = "";
    const u = await ciz();
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
    mockOp.operatorEmail = "sahip@ev.com";
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "p1", name: "Pamuk", species: "Kedi", kendiliginden: "pet_owner" });
  });

  it("KARŞIT: yanıt söküldükten sonra gelirse seçim YAZILMAZ", async () => {
    let coz!: (v: unknown) => void;
    mockApiGet.mockImplementation(() => new Promise((r) => (coz = r)));
    const u = render(<PatientGate><Text>ICERIK</Text></PatientGate>);
    u.unmount();
    await act(async () => coz({ status: "success", data: [KENDI] }));
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });
});
