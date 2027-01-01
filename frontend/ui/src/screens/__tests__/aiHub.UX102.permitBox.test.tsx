// Author: mertaygn, cglrgrkn
/**
 * UX-102 + TEL-2 (istem 136B G5-AI): mikrofon reddinde yalnız 3 sn'lik tost, kamera reddinde (AI Pro) hiçbir şey; izin penceresinden
 * önce neden söylenmiyordu. SONRA: izin istenmeden önce tek satır NEDEN; reddedilince KALICI kutu + [Telefon ayarlarını aç]
 * (Linking.openSettings) + [Kapat]; aynı kalıp iki izin için. (AI Pro kolu: AiProPanel.TEL2.cameraPermit testi.)
 */
let mockMikrofon = false;
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
let mockPatientId = 0;
let mockResearch = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: mockResearch }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockPatientId, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
let mockKamera = false;
const mockKameraIste = jest.fn(async () => ({ granted: mockKamera }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: mockKamera }, mockKameraIste] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null, prepareToRecordAsync: jest.fn(async () => undefined) }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: mockMikrofon })),
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: mockMikrofon })),
}));

jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: mockKamera })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true })),
}));

import React from "react";
import { Linking, StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { colors } from "@/theme/tokens";
import { openCameraMenu, openSection, pressCamera } from "./aiHubNavigation";

beforeEach(() => { mockPatientId += 1; }); // açık bölüm ve sonuç hasta başına bellekte kalır: her test kendi hastasıyla
afterEach(async () => {
  mockMode = "veterinarian";
  mockMikrofon = false;
  mockKamera = false;
  jest.restoreAllMocks();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const KUTU = "izin-kutusu";
/** INC-B-10: düğümün atalarından biri yan yana (flexDirection row) satır mı — kutu o satırın bir sütununa sıkışmış (telefonda yarım genişlik). */
const yanYanaSatirda = (n: any): boolean => {
  for (let p = n?.parent; p; p = p.parent) if (StyleSheet.flatten(p.props?.style)?.flexDirection === "row") return true;
  return false;
};

describe("UX-102 / TEL-2 — izin: önce neden, retçe kalıcı kutu + ayarlar", () => {
  it("Kedi Sesi: neden satırı; mikrofon reddi → kalıcı kutu; [Telefon ayarlarını aç] → openSettings; [Kapat] gizler", async () => {
    const ayar = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined as any);
    const u = render(<AiHubScreen />);
    await act(async () => { fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]); });
    expect(u.queryByTestId("izin-nedeni-mikrofon")).not.toBeNull();
    expect(u.queryByTestId(KUTU)).toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).not.toBeNull();
    expect(u.queryByText("Mikrofon izni verilmedi — kayıt alınamaz. Telefon ayarlarından bu uygulamaya mikrofon izni verin.")).not.toBeNull();
    expect(yanYanaSatirda(u.getByTestId(KUTU))).toBe(false); // INC-B-10 karşılaştırma: Kedi Sesi'nde kutu zaten tam genişlikte
    fireEvent.press(u.getByText("Telefon ayarlarını aç"));
    expect(ayar).toHaveBeenCalledTimes(1);
    fireEvent.press(u.getByText("Kapat"));
    expect(u.queryByTestId(KUTU)).toBeNull();
  });

  it("mikrofon izni VARSA kutu açılmaz (sonraki denemede kutu kapanır)", async () => {
    mockMikrofon = true;
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]);
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).toBeNull();
  });

  it.each([["Yüz Ağrısı (FGS)"], ["Kedi Organ"]])("%s canlı kamera: neden satırı; kamera reddi → 'Kamera izni verilmedi …' kutusu", async (modul) => {
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText(modul)[0]);
    expect(u.queryByTestId("izin-nedeni-kamera")).not.toBeNull();
    const canli = u.getAllByText("Canlı Kamera"); // organda kartta iki canlı düğmesi (kart + modül) — sonuncusu modülün
    await act(async () => { fireEvent.press(canli[canli.length - 1]); });
    expect(u.queryByText("Kamera izni verilmedi — kamera kullanılamaz. Telefon ayarlarından bu uygulamaya kamera izni verin.")).not.toBeNull();
    expect(u.queryByText("Telefon ayarlarını aç")).not.toBeNull();
  });

  it.each([["Yüz Ağrısı (FGS)", "veterinarian"], ["Kedi Organ", "veterinarian"], ["Petri Kuyu", "researcher"], ["Fantom Tümör", "researcher"]] as const)("%s: telefonda kamera önde ve sarı, bilgisayarda dosya önde ve sarı (tasarım s. 43, 145)", (modul, kip) => {
    mockMode = kip;
    const [canli, dosya] = [i18n.t(kip === "researcher" ? "ai.kameraMenusu.dugme" : "ai.gorsel.canliKamera"), i18n.t("ai.ortak.galeridenSec")];
    /** Girdi düğmeleri ekrandaki sırayla; sarı olan `*` alır. */
    const dugmeler = (u: ReturnType<typeof render>) => u.getAllByRole("button").filter((b) => [canli, dosya].includes(b.props.accessibilityLabel))
      .map((b) => `${b.props.accessibilityLabel}${StyleSheet.flatten(b.props.style).backgroundColor === colors.accent ? "*" : ""}`);
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText(modul)[0]);
    expect(dugmeler(u)).toEqual([`${canli}*`, dosya]);
    u.unmount();
    jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
    const pc = render(<AiHubScreen />);
    fireEvent.press(pc.getAllByLabelText(modul)[0]);
    expect(dugmeler(pc)).toEqual([`${dosya}*`, canli]);
  });

  it("kamera izni VARSA neden satırı YOK", () => {
    mockKamera = true;
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Yüz Ağrısı (FGS)")[0]);
    expect(u.queryByTestId("izin-nedeni-kamera")).toBeNull();
  });

  it.each([
    ["Yüz Ağrısı (FGS)", "veterinarian"], ["Kedi Organ", "veterinarian"], ["Fantom Tümör", "researcher"], ["Petri Kuyu", "researcher"], [null, "pet_owner"],
  ] as const)("KRİTİK DA-15: %s (%s) 'Fotoğraf Çek' — izin reddi → kalıcı kutu, kamera AÇILMAZ; izin verilince kutu kalkar, kamera açılır", async (modul, kip) => {
    mockMode = kip;
    const ac = ImagePicker.launchCameraAsync as jest.Mock;
    ac.mockClear();
    const u = render(<AiHubScreen />);
    if (modul) fireEvent.press(u.getAllByLabelText(modul)[0]);
    const cek = () => (openCameraMenu(u), modul ? u.getAllByText("Fotoğraf Çek").pop()! : u.getByTestId("pet-kamera")); // organda ipucu da düğmeyi anar — düğme sonda
    const dugme = cek();
    await act(async () => { fireEvent.press(dugme); });
    expect(ac).not.toHaveBeenCalled();
    expect(u.queryByText("Kamera izni verilmedi — kamera kullanılamaz. Telefon ayarlarından bu uygulamaya kamera izni verin.")).not.toBeNull();
    expect(yanYanaSatirda(u.getByTestId(KUTU))).toBe(false);
    mockKamera = true;
    const simdi = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(simdi + 1000);
    const yeniden = cek();
    await act(async () => { fireEvent.press(yeniden); });
    expect(ac).toHaveBeenCalledTimes(1);
    expect(u.queryByTestId(KUTU)).toBeNull();
  });

  it.each([["Yüz Ağrısı (FGS)"], ["Kedi Organ"]])("DA-18: %s canlı kamera sürerken 'Geçmiş'e yazılmaz' satırı var, durunca yok", async (modul) => {
    mockKamera = true;
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText(modul)[0]);
    expect(u.queryByTestId("canli-kayit-notu")).toBeNull();
    const canli = u.getAllByText("Canlı Kamera");
    await act(async () => { fireEvent.press(canli[canli.length - 1]); });
    expect(u.getByTestId("canli-kayit-notu").props.children).toBe(i18n.t("ai.canli.kayitNotu"));
    await act(async () => { fireEvent.press(u.getByText("Canlıyı Durdur")); });
    expect(u.queryByTestId("canli-kayit-notu")).toBeNull();
  });

  it("araştırma: fantom / petri canlı (telefon kamerası) reddi → kutu", async () => {
    mockMode = "researcher";
    for (const modul of ["Fantom Tümör", "Petri Kuyu"]) {
      const u = render(<AiHubScreen />);
      fireEvent.press(u.getAllByLabelText(modul)[0]);
      expect(u.queryByTestId("izin-nedeni-kamera")).not.toBeNull();
      await pressCamera(u, "Canlı Kamera");
      expect(u.queryByTestId(KUTU)).not.toBeNull();
      u.unmount();
    }
  });

  it("ev sahibi ses kartı: mikrofon reddi → kalıcı kutu — INC-B-10: yan yana düğme satırının DIŞINDA (tam genişlik; telefonda [Telefon ayarlarını aç] kırpılmaz)", async () => {
    mockMode = "pet_owner";
    const u = render(<AiHubScreen />);
    await act(async () => {});
    await act(async () => { openSection(u, "ses"); });
    expect(u.queryByTestId("izin-nedeni-mikrofon")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).not.toBeNull();
    expect(yanYanaSatirda(u.getByTestId(KUTU))).toBe(false);
  });

  it("ev sahibi ses kartı: retten sonra izin verilirse kayıt başlar → kutu ve neden satırı kalkar", async () => {
    mockMode = "pet_owner";
    const u = render(<AiHubScreen />);
    openSection(u, "ses");
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).not.toBeNull();
    mockMikrofon = true;
    const simdi = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(simdi + 1000); // Button çift dokunma koruması (400 ms) ikinci basışı yutmasın
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).toBeNull();
    expect(u.queryByTestId("izin-nedeni-mikrofon")).toBeNull(); // kayıt sürerken neden satırı yok
  });
});
