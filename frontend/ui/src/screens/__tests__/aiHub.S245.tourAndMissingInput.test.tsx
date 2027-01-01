// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz incelemesi, yapay zekâ ekranı:
 *  - Ev sahibinin tanıtımı «Fotoğrafı buradan seçersiniz» derken başka soru («Belirtileri ne olabilir?») açık kalıyor, anlatılan düğme ekranda
 *    yoktu. Fotoğraf adımı kendi sorusunu açar; başka adımda ve tanıtım yokken kullanıcının seçtiği soru değişmez.
 *  - Form eksikken basılan «Değerlendir» eksikleri adıyla söyler ama arıza gibi görünüyordu: kırmızı kutu, hiçbir şey değiştirmeyen «Tekrar dene»,
 *    basılabilen düğmenin yanında kilit. Kutu uyarı renginde ve «Tekrar dene»sizdir; sunucunun hatasında kutu eskisi gibi.
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "pet_owner";
let mockTour: { adim: { hedef: unknown } | null } | null = null;
jest.mock("@/tutorial/TutorialContext", () => ({ useOgretici: () => mockTour }));
let mockAd = "Pamuk";
let mockHastaNo = 72000;
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(),
    selectedPatient: { id: `ux052-${mockHastaNo}`, name: mockAd },
  }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
const mockKamera = {
  izinli: true,
  izinIste: jest.fn(async () => ({ granted: false })),
};
jest.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: mockKamera.izinli }, mockKamera.izinIste],
}));
const mockKaydedici = {
  record: jest.fn(),
  stop: jest.fn(async () => undefined),
  prepareToRecordAsync: jest.fn(async () => undefined),
  uri: "file:///kayit-yerel.m4a" as string | null,
};
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => mockKaydedici,
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(async () => undefined),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  getPendingResultAsync: jest.fn(async () => null),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VTNjQ=") }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { Lock } from "lucide-react-native";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { AiHubScreen } from "@/screens/AiHubScreen";
import * as toastBridge from "@/services/toastBridge";
import { colors } from "@/theme/tokens";

const ucusYok = async () => ({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({ detail: "Model paketi eksik." }), text: async () => "" });
beforeEach(() => {
  mockMode = "pet_owner";
  mockTour = null;
  mockHastaNo += 1;
  global.fetch = jest.fn(ucusYok) as unknown as typeof fetch;
});

const Ekran = () => <ToastProvider><AiHubScreen /></ToastProvider>;
type U = ReturnType<typeof render>;
const acikSoru = (u: U) => ["yuz", "ses", "belirti"].filter((b) => u.queryByTestId(`pet-bolum-${b}`));

describe("ev sahibi tanıtımı", () => {
  it.each(["pet-galeri", "pet-secim"])("KRİTİK: fotoğraf adımı (%s) başka soru açıkken gelirse yüz sorusunu açar", async (hedef) => {
    const u = render(<Ekran />);
    fireEvent.press(u.getByTestId("pet-belirti-baslik"));
    expect(acikSoru(u)).toEqual(["belirti"]);
    mockTour = { adim: { hedef } };
    u.rerender(<Ekran />);
    await act(async () => {});
    expect(acikSoru(u)).toEqual(["yuz"]);
  });

  it("KARŞIT: başka adım, vurgusuz adım ve kapalı tanıtım kullanıcının sorusunu değiştirmez", async () => {
    const u = render(<Ekran />);
    fireEvent.press(u.getByTestId("pet-belirti-baslik"));
    for (const tour of [{ adim: { hedef: "menu-gecmis" } }, { adim: { hedef: null } }, { adim: null }, null]) {
      mockTour = tour;
      u.rerender(<Ekran />);
      await act(async () => {});
      expect(acikSoru(u)).toEqual(["belirti"]);
    }
  });
});

describe("eksik form arıza gibi görünmez", () => {
  const kutu = (u: U) => within(u.getByTestId("analiz-hata-kutusu"));
  const renk = (u: U) => StyleSheet.flatten(u.getByTestId("analiz-hata-kutusu").props.style).borderColor;
  const TEKRAR = () => i18n.t("ai.hataKutusu.tekrarDene");

  it.each([
    ["researcher", "ai.modul.bobrekHastaligi.ad", "ai.fgs.analiziBaslat", "en az 6 alan"],
    ["veterinarian", "ai.modul.hastalik.ad", "ai.hastalik.teshisiBaslat", "en az 2 belirti"],
  ] as const)("KRİTİK %s %s: uyarı renginde, «Tekrar dene» yok, kilit simgesi yok", async (mode, modul, dugme, neden) => {
    mockMode = mode;
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getAllByLabelText(i18n.t(modul))[0]); });
    expect(u.UNSAFE_queryAllByType(Lock)).toHaveLength(0);
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t(dugme)).pop()!); });
    expect(kutu(u).getByText(new RegExp(neden))).toBeTruthy();
    expect(kutu(u).queryByText(TEKRAR())).toBeNull();
    expect(renk(u)).toBe(colors.warnLine);
    fireEvent.press(kutu(u).getByText(i18n.t("ai.izin.kapat")));
    expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
    expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining("/ai/disease"), expect.anything());
  });

  it("KARŞIT: sunucunun hatasında kutu kırmızı ve «Tekrar dene» durur", async () => {
    mockMode = "veterinarian";
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getAllByLabelText(i18n.t("ai.modul.hastalik.ad"))[0]); });
    for (const b of ["kusma", "ishal"] as const) fireEvent.press(u.getByText(i18n.t(`ai.hastalik.semptom.${b}`)));
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t("ai.hastalik.teshisiBaslat")).pop()!); });
    expect(kutu(u).getByText(TEKRAR())).toBeTruthy();
    expect(renk(u)).toBe(colors.dangerLine);
  });

  it.each([[true, undefined], [false, "alert"]])("zaman aşımını bildirim okuttuysa (%s) kutu ikinci kez okutulmaz", async (bildirildi, rol) => {
    mockMode = "veterinarian";
    const casus = jest.spyOn(toastBridge, "analysisErrorNoted").mockReturnValue(bildirildi);
    global.fetch = jest.fn(async () => { throw new TypeError("Network request failed"); }) as unknown as typeof fetch;
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getAllByLabelText(i18n.t("ai.modul.hastalik.ad"))[0]); });
    for (const b of ["kusma", "ishal"] as const) fireEvent.press(u.getByText(i18n.t(`ai.hastalik.semptom.${b}`)));
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t("ai.hastalik.teshisiBaslat")).pop()!); });
    expect(kutu(u).getAllByText(/./)[0].props.accessibilityRole).toBe(rol);
    casus.mockRestore();
  });
});
