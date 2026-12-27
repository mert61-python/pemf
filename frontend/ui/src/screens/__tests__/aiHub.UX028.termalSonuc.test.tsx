// Author: mertaygn, cglrgrkn
/**
 * UX-028 (istem 136B G5-AI): termal sonuç "Termal anormallik · model güveni %100" + "Termal Tespit: Hasta (Riskli)" — "%100" kesinlik
 * izlenimi veriyor, "hasta" hem hayvan (patient) hem "sick" anlamında. SONRA: başlık eylem söyler ("Sıcaklık farkı var — iltihap
 * olabilir, bölgeyi muayene edin"), güven NİTEL düzeyle (≥ %90 yüksek · ≥ %70 orta · altı düşük); ayrıntı satırında etiket "Riskli",
 * yüzde yalnız ayrıntıda (düzeyle birlikte).
 */
let mockMode = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: jest.fn(() => "hata"),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 900;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `Kedi-${mockHastaId}` } }),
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
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  MediaTypeOptions: { Images: "Images" },
}));
jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(async () => ({ uri: "file:///kucuk.jpg", base64: "KUCUK64" })),
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

import React from "react";
import { Image } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

async function termalAnalizi(govde: any) {
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Termal")[0]);
  const adaylar = u.getAllByText("Galeriden Seç");
  await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
  fetchYaniti(govde);
  await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
  return u;
}

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const SICK = (c?: number) => ({ status: "success", image_base64: "IMG64", prediction: { label: "Sick", ...(c === undefined ? {} : { confidence: c }) } });
const baslik = (u: any, re: RegExp) => u.queryAllByText(re).length;

describe("UX-028: termal sonuç — eylem söyleyen başlık + nitel güven, 'Hasta' yerine 'Riskli'", () => {
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("Sick %100 → 'Sıcaklık farkı var — … · model güveni yüksek'; başlıkta yüzde YOK; ayrıntı 'Riskli'", async () => {
    const u = await termalAnalizi(SICK(1.0));
    await waitFor(() => expect(u.queryByText(/Sıcaklık farkı var — iltihap olabilir, bölgeyi muayene edin · model güveni yüksek$/)).not.toBeNull());
    expect(baslik(u, /Termal anormallik · model güveni/)).toBe(0);
    expect(baslik(u, /model güveni %/)).toBe(0); // başlıkta yüzde yok
    expect(u.queryByText("Termal Tespit: Riskli (model güveni yüksek, %100.0 — modelin kendi tahminine güveni; doğruluk değildir)")).not.toBeNull();
    expect(baslik(u, /Hasta \(Riskli\)/)).toBe(0);
  });

  it.each([
    [0.9, "yüksek"], [0.899, "orta"], [0.7, "orta"], [0.699, "düşük"], [0.51, "düşük"],
    [0.8996, "yüksek"], // ayrıntıda "%90.0" yazan değer "orta" denmez (düzey gösterilen yüzdeyle aynı yuvarlamada)
  ])("güven %s → düzey '%s' (sınırlar %90 / %70)", async (c, duzey) => {
    const u = await termalAnalizi(SICK(c));
    await waitFor(() => expect(u.queryByText(new RegExp(`Sıcaklık farkı var — iltihap olabilir, bölgeyi muayene edin · model güveni ${duzey}$`))).not.toBeNull());
  });

  it("Healthy %99 → 'Belirgin sıcaklık farkı yok · model güveni yüksek' + ayrıntı 'Sağlıklı'", async () => {
    const u = await termalAnalizi({ status: "success", image_base64: "IMG64", prediction: { label: "Healthy", confidence: 0.99 } });
    await waitFor(() => expect(u.queryByText(/Belirgin sıcaklık farkı yok · model güveni yüksek$/)).not.toBeNull());
    expect(u.queryByText(/^Termal Tespit: Sağlıklı \(model güveni yüksek, %99\.0/)).not.toBeNull();
  });

  it("Healthy + güven gelmezse → yalnız 'Belirgin sıcaklık farkı yok' (düzey uydurulmaz)", async () => {
    const u = await termalAnalizi({ status: "success", image_base64: "IMG64", prediction: { label: "Healthy" } });
    await waitFor(() => expect(u.queryByText(/Belirgin sıcaklık farkı yok$/)).not.toBeNull());
    expect(baslik(u, /Belirgin sıcaklık farkı yok · model güveni/)).toBe(0);
  });

  it("güven gelmezse → yalnız eylem cümlesi (düzey uydurulmaz)", async () => {
    const u = await termalAnalizi(SICK());
    await waitFor(() => expect(u.queryByText(/Sıcaklık farkı var — iltihap olabilir, bölgeyi muayene edin$/)).not.toBeNull());
    expect(baslik(u, /model güveni (yüksek|orta|düşük)$/)).toBe(0);
  });

  it("İngilizce", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Thermal")[0]);
    const adaylar = u.getAllByText("Choose from Gallery");
    await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
    fetchYaniti(SICK(0.95));
    await act(async () => { fireEvent.press(u.getByText("Evaluate")); });
    await waitFor(() => expect(u.queryByText(/Temperature difference — may be inflammation, examine the area · model confidence high$/)).not.toBeNull());
    expect(u.queryByText("Thermal Detection: At risk (model confidence high, 95.0% — the model's own confidence in its prediction; not accuracy)")).not.toBeNull();
  });
});
