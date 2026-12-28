// Author: mertaygn, cglrgrkn
/**
 * UX-071 (ev sahibi kolu · B3 · A:G5b-2; veteriner / araştırma kolu G5b-1b Ana Ekran'da) — ev sahibi ilk kurulumda "Hayvanınızı seçin"
 * kapısında boş liste ve "Henüz hayvan yok" ile kalıyordu; ne yapacağını söyleyen bir şey yoktu. KURAL: kimlik VARKEN, liste OKUNDU ve HAM
 * liste BOŞSA (ilk kurulum — "size ait yok" ya da "okunamadı" DEĞİL) kapıda 3 adımlı karşılama; [Hayvan Ekle] AYNEN altında. Klinik /
 * araştırma profilinde yok. "Tanıtımı izle" A:G8.1'de.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import i18n from "i18next";

const mockNav = { selectedPatient: null as null | { id: string; name: string }, setSelectedPatient: jest.fn(), navigateTo: jest.fn(), yeniKayitIste: jest.fn() };
const mockMode = { isExpert: false, isResearcher: false };
const mockOp = { operatorEmail: "sahip@ev.com", operators: [{ email: "sahip@ev.com" }], kimlikDbOkunamiyor: false };
const mockApiGet = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
const mockCanli = { wsConnected: false };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));

import { PatientGate } from "../PatientGate";
import { colors } from "@/theme/tokens";

const ciz = async () => {
  const u = render(<PatientGate><Text>ICERIK</Text></PatientGate>);
  await act(async () => {});
  return u;
};

beforeEach(() => {
  mockCanli.wsConnected = false;
  mockNav.selectedPatient = null;
  mockMode.isExpert = false;
  mockMode.isResearcher = false;
  mockOp.operatorEmail = "sahip@ev.com";
  mockApiGet.mockReset().mockResolvedValue({ status: "success", data: [] });
});

describe("UX-071 — ev sahibinin ilk kurulumunda kapıda 3 adımlı karşılama", () => {
  it("KRİTİK: hiç hayvan yok → karşılama (başlık + 3 adım) + 'Hayvan Ekle' AYNEN", async () => {
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).not.toBeNull();
    for (const m of [i18n.t("hasta.kapi.karsilama.baslik"), i18n.t("hasta.kapi.karsilama.adim1"), i18n.t("hasta.kapi.karsilama.adim2"), i18n.t("hasta.kapi.karsilama.adim3")]) {
      expect(u.queryByText(m)).not.toBeNull();
    }
    expect(u.queryByLabelText(/Hayvan Ekle/)).not.toBeNull();
  });

  it("KARŞIT: liste okunamadı (null) → karşılama YOK (boş SAYILMAZ)", async () => {
    mockApiGet.mockResolvedValue(null);
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).toBeNull();
  });

  it("KARŞIT: başkalarının hayvanı var, kendisinin yok → ilk kurulum DEĞİL, karşılama YOK", async () => {
    mockApiGet.mockResolvedValue({ status: "success", data: [{ id: "p9", name: "Zeytin", operator_email: "dr.b@klinik.com" }] });
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).toBeNull();
  });

  it("KARŞIT: veteriner profilinde karşılama YOK", async () => {
    mockMode.isExpert = true;
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).toBeNull();
  });

  it("KRİTİK SIRA (Y103): karşılama görünürken kimlik düşer (Kilitle) → karşılama KALKAR", async () => {
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).not.toBeNull();
    mockOp.operatorEmail = "";
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(u.queryByTestId("kapi-karsilama")).toBeNull();
  });

  it("KARŞIT (Y103): kimliksizken karşılama YOK", async () => {
    mockOp.operatorEmail = "";
    const u = await ciz();
    expect(u.queryByTestId("kapi-karsilama")).toBeNull();
  });
});

describe("BG48 — hiç hayvan yokken parlak düğme 'Hayvan Ekle'", () => {
  const SEC = () => i18n.t("hasta.sozluk.sahip.secKisa");
  const zemin = (u: Awaited<ReturnType<typeof ciz>>) => StyleSheet.flatten(u.getByTestId("kapi-ekle").props.style).backgroundColor;

  it("KRİTİK SIRA: liste okunana dek eski düzen; okununca 'seçin' düğmesi kalkar, 'Hayvan Ekle' parlar", async () => {
    let coz!: (v: unknown) => void;
    mockApiGet.mockImplementation(() => new Promise((r) => { coz = r; }));
    const u = await ciz();
    expect(u.queryByLabelText(SEC())).not.toBeNull();
    expect(zemin(u)).toBeUndefined();
    await act(async () => { coz({ status: "success", data: [] }); });
    expect(u.queryByLabelText(SEC())).toBeNull();
    expect(u.queryByText(SEC())).toBeNull(); // başlık da "seçin" demez
    expect(zemin(u)).toBe(colors.cyan);
  });

  it("KRİTİK BG24: 'Hayvan Ekle' hayvan sayfasını kayıt formu açık açar", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("kapi-ekle"));
    expect(mockNav.yeniKayitIste).toHaveBeenCalledWith(true, true); // DA-46: kayıttan sonra buraya dönülür
    expect(mockNav.navigateTo).toHaveBeenCalledWith("patients");
  });

  it("KRİTİK SIRA: hayvanı olmayan ev sahibi veteriner profiline geçerse 'seçin' düğmesi geri gelir (seçilecek hasta kliniğindir)", async () => {
    const u = await ciz();
    expect(zemin(u)).toBe(colors.cyan);
    mockMode.isExpert = true;
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(zemin(u)).toBeUndefined();
  });

  it("KRİTİK: cihazda yalnız başkalarının hayvanı var → seçilecek yok, yine 'Hayvan Ekle'", async () => {
    mockApiGet.mockResolvedValue({ status: "success", data: [{ id: "p9", name: "Zeytin", operator_email: "dr.b@klinik.com" }] });
    expect(zemin(await ciz())).toBe(colors.cyan);
  });

  it("KRİTİK SIRA: bağlantı gelince liste dolar → 'seçin' düğmesi geri gelir", async () => {
    const u = await ciz();
    expect(u.queryByLabelText(SEC())).toBeNull();
    mockApiGet.mockResolvedValue({ status: "success", data: ["a", "b"].map((id) => ({ id, name: id, operator_email: "sahip@ev.com" })) });
    mockCanli.wsConnected = true;
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(u.queryByLabelText(SEC())).not.toBeNull();
  });

  it.each([["liste okunamadı", null, false, "sahip@ev.com"], ["veteriner", { data: [] }, true, "dr@k.com"], ["kimliksiz", { data: [] }, false, ""]] as const)(
    "KARŞIT: %s → 'seçin' düğmesi parlak kalır", async (_ad, veri, uzman, eposta) => {
      mockApiGet.mockResolvedValue(veri);
      mockMode.isExpert = uzman;
      mockOp.operatorEmail = eposta;
      const u = await ciz();
      expect(zemin(u)).toBeUndefined();
    });

  it("KRİTİK SIRA (Y103): kimlik düşünce eski düzene döner", async () => {
    const u = await ciz();
    mockOp.operatorEmail = "";
    u.rerender(<PatientGate><Text>ICERIK</Text></PatientGate>);
    await act(async () => {});
    expect(u.queryByLabelText(SEC())).not.toBeNull();
  });
});
