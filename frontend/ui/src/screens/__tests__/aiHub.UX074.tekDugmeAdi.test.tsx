// Author: mertaygn, cglrgrkn
/**
 * UX-074 + UX-059 (istem 136B G5-AI): analiz başlatan düğmenin 7 adı vardı (AI Analizini Başlat · Teşhis Et · Teşhisi Başlat ·
 * Organ / Fantom / Petri / CT / RNA / Patoloji Analizini Başlat · Analiz Et · Sesi Analiz Et); masaüstünde "Galeriden Seç"; ses
 * kartında mikrofon düğmesi "Kaydet" (sakla sanılıyordu). SONRA: tek fiil "Değerlendir" (LİSTE karar 8; ev sahibi ekranında yan yana
 * kartlarda nesneyle: "Sesi değerlendir", "Belirtileri değerlendir"); web'de "Dosya seç"; mikrofon "Kaydı başlat".
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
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
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { Platform, TextInput } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { actionButton, closeModule, openSection } from "./aiHubNavigation";
import { CKD_NUMERIC } from "@/utils/ckdFields";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);

afterEach(async () => {
  mockMode = "veterinarian";
  jest.restoreAllMocks();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const ESKI = /Analizini Başlat|^Analiz Et$|^Sesi Analiz Et$|^Teşhis Et$|^Teşhisi Başlat$/;

describe("UX-074 / UX-059 — tek düğme adı", () => {
  it("veteriner: FGS · Termal · Kedi Sesi · Kedi Organ — her modülün tek analiz düğmesi 'Değerlendir'; eski adlar YOK; mikrofon 'Kaydı başlat'", () => {
    const u = render(<AiHubScreen />);
    for (const ad of ["Yüz Ağrısı (FGS)", "Termal", "Kedi Sesi", "Kedi Organ"]) {
      fireEvent.press(u.getAllByLabelText(ad)[0]);
      expect([ad, u.queryAllByText("Değerlendir").length]).toEqual([ad, 1]);
      expect(actionButton(u, "Değerlendir").props.accessibilityLabel).toBe(`${ad} — Değerlendir`);
      expect(u.queryAllByText(ESKI)).toHaveLength(0);
      expect(u.queryAllByText("Kaydı başlat").length).toBe(ad === "Kedi Sesi" ? 1 : 0);
      expect(u.queryAllByText(/^Kaydet$/)).toHaveLength(0);
      expect(u.queryAllByText("Galeriden Seç").length).toBe(ad === "Kedi Sesi" ? 0 : 1); // telefonda galeri
      closeModule(u);
    }
  });

  it("araştırma: fantom / petri / CT / RNA / patoloji / yara düğmeleri 'Değerlendir'", () => {
    mockMode = "researcher";
    const u = render(<AiHubScreen />);
    // K-b22 #19: ekran okuyucu adı modülü söyler (yedi "Değerlendir" ayırt edilemiyordu); görünen ad AYNEN
    for (const ad of ["Fantom Tümör", "Petri Kuyu", "Böbrek CT", "Böbrek RNA", "Böbrek Patoloji", "Yara Kapanma (Scratch)", "Böbrek Hastalığı"]) {
      fireEvent.press(u.getAllByLabelText(ad)[0]);
      expect([ad, u.queryAllByText("Değerlendir").length]).toEqual([ad, 1]);
      expect(u.getAllByLabelText(/ — Değerlendir$/).map((n) => n.props.accessibilityLabel)).toEqual([`${ad} — Değerlendir`]);
      expect(u.queryAllByText(ESKI)).toHaveLength(0);
      closeModule(u);
    }
  });

  it("böbrek formu: her sayı kutusunun ve bulgu düğmesinin ekran okuyucu adı var, seçili bulgu bildirilir (2.4.4)", () => {
    mockMode = "researcher";
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Böbrek Hastalığı")[0]);
    const kutular = u.UNSAFE_getAllByType(TextInput);
    expect(kutular.map((g) => g.props.accessibilityLabel)).toEqual(CKD_NUMERIC.map((a) => T(a.label)));
    const dugme = () => u.getByLabelText("Hipertansiyon: Evet");
    expect(dugme().props.accessibilityState).toMatchObject({ selected: false });
    fireEvent.press(dugme());
    expect(dugme().props.accessibilityState).toMatchObject({ selected: true });
    expect(u.getByLabelText("Hipertansiyon: Hayır").props.accessibilityState).toMatchObject({ selected: false });
    expect(dugme().props.accessibilityRole).toBe("radio"); // iki seçenekten biri
    fireEvent.press(dugme());
    expect(dugme().props.accessibilityState).toMatchObject({ selected: false }); // yeniden dokununca boşalır
  });

  it("KRİTİK (K-b22 #19): ev sahibinde fotoğraf ve ses düğmeleri de ayırt edilir; belirti düğmesinin kendi adı yeter", async () => {
    mockMode = "pet_owner";
    const u = render(<AiHubScreen />);
    await act(async () => {});
    openSection(u, "ses");
    expect(u.queryByLabelText(`${T("ai.ses.baslik")} — ${T("ai.ses.sesiAnalizEt")}`)).not.toBeNull();
    openSection(u, "belirti");
    expect(u.getByRole("button", { name: "Belirtileri değerlendir" })).toBeTruthy();
  });

  it("web (masaüstü): galeri düğmesi 'Dosya seç' — 'Galeriden Seç' YOK", () => {
    jest.replaceProperty(Platform, "OS", "web");
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Termal")[0]);
    expect(u.queryAllByText("Dosya seç").length).toBeGreaterThan(0);
    expect(u.queryAllByText("Galeriden Seç")).toHaveLength(0);
  });

  it("dar ekran (telefon, 360 px): Kedi Organ galeri düğmesi tam genişlikte, adı 'Galeriden Seç'", () => {
    const RN = require("react-native");
    jest.spyOn(RN, "useWindowDimensions").mockReturnValue({ width: 360, height: 780, scale: 1, fontScale: 1 });
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Kedi Organ")[0]);
    expect(u.queryAllByText("Galeriden Seç").length).toBeGreaterThan(0);
    expect(u.queryAllByText("Değerlendir").length).toBe(1);
  });

  it("geniş ekran (masaüstü, 1280 px): Kedi Organ galeri düğmesi yan yana, adı (telefon kipinde) 'Galeriden Seç'", () => {
    const RN = require("react-native");
    jest.spyOn(RN, "useWindowDimensions").mockReturnValue({ width: 1280, height: 800, scale: 1, fontScale: 1 });
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Kedi Organ")[0]);
    expect(u.queryAllByText("Galeriden Seç").length).toBeGreaterThan(0);
  });

  it("İngilizce: 'Evaluate' + 'Start recording'", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    for (const ad of ["Facial Pain (FGS)", "Cat Sound"]) {
      fireEvent.press(u.getAllByLabelText(ad)[0]);
      expect(u.queryAllByText("Evaluate").length).toBe(1);
      expect(u.queryAllByText("Start recording").length).toBe(ad === "Cat Sound" ? 1 : 0);
      closeModule(u);
    }
  });
});
