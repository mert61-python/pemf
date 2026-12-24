// Author: mertaygn, cglrgrkn
/**
 * UX-067 (istem 136B G5-AI; arayüz kolu): analiz hatası 3 sn'lik tostta görünüp kayboluyordu, panelde iz kalmıyordu ("bastım, olmadı").
 * SONRA: hata tostu AYNEN + modülün içinde KALICI kutu (aynı ileti) + "Ne yapmalı" + [Tekrar dene] (isteği yeniden yollar) + [Kapat];
 * yeni analiz başlayınca kutu kalkar; başarıda geri gelmez. Ortak `useAnalizHatasi` 13 modülde (burada termal + fantom + Kedi Sesi örneklenir).
 * [Tekrar dene] analiz düğmesiyle AYNI kapıda pasif (girdi yok / kayıt sürüyor); analiz DIŞI hata (ses kaydı başlatılamadı) yalnız tostta.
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
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com" }),
}));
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
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null, prepareToRecordAsync: () => mockKayitHazirla() }),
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
  getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///miyav.m4a", name: "miyav.m4a" }] })),
}));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VT"), documentDirectory: "file:///" }));
const mockKayitHazirla = jest.fn(async () => undefined);

import React from "react";
import { Image, StyleSheet } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const kutu = (u: any) => u.queryByTestId("analiz-hata-kutusu");
/** INC-B-10: düğümün atalarından biri yan yana (flexDirection row) satır mı — kutu o satırın bir sütununa sıkışmış (telefonda yarım genişlik). */
const yanYanaSatirda = (n: any): boolean => {
  for (let p = n?.parent; p; p = p.parent) if (StyleSheet.flatten(p.props?.style)?.flexDirection === "row") return true;
  return false;
};
const hataTostlari = () => mockToast.mock.calls.filter((c) => c[1] === "error").map((c) => c[0]);

async function termalAc() {
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Termal")[0]);
  const adaylar = u.getAllByText("Galeriden Seç");
  await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
  return u;
}

describe("UX-067 · analiz hatası kalıcı kutuda", () => {
  beforeEach(() => mockToast.mockClear());
  // dil her testten sonra TR'ye döner (EN testi düşerse sonraki testlere sızmasın)
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("termal: sunucu reddi → kutu (son hata tostuyla AYNI ileti + 'Ne yapmalı'); [Tekrar dene] isteği yeniden yollar; başarıda kutu yok", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 422, json: async () => ({ detail: "Bu görüntü termal kamera görüntüsüne benzemiyor." }) });
    const u = await termalAc();
    expect(kutu(u)).toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    const son = hataTostlari().pop();
    expect(son).toBeTruthy();
    expect(u.queryAllByText(son as string).length).toBeGreaterThan(0);
    expect(u.queryByText(/^Ne yapmalı:/)).not.toBeNull();
    // anlık duyuru tostun (role alert); kalıcı kutu ikinci `alert` DEĞİL (çift okuma + `[role="alert"]` okuyan kapılar)
    expect(kutu(u).props.accessibilityRole).toBeUndefined();
    const once = (global.fetch as jest.Mock).mock.calls.length;
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => ({ status: "success", image_base64: "X", prediction: { label: "Healthy", confidence: 0.9 } }) });
    await act(async () => { fireEvent.press(u.getByText("Tekrar dene")); });
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once + 1);
    await waitFor(() => expect(u.queryAllByText(/Belirgin sıcaklık farkı yok/).length).toBeGreaterThan(0));
    expect(kutu(u)).toBeNull();
  });

  it("[Kapat] kutuyu kaldırır", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ detail: "Termal analiz hatası" }) });
    const u = await termalAc();
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    fireEvent.press(u.getByText("Kapat"));
    expect(kutu(u)).toBeNull();
  });

  it("hata dışı tost (bilgi) kutu AÇMAZ", async () => {
    const u = await termalAc();
    // galeri seçimi bilgi / başarı tostu üretebilir — kutu yok
    expect(kutu(u)).toBeNull();
  });

  it("araştırma fantom: ağ hatası → kutu + İngilizce 'What to do'", async () => {
    mockMode = "researcher";
    await act(async () => { await i18n.changeLanguage("en"); });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Tumor Phantom")[0]);
    await act(async () => { fireEvent.press(u.getAllByText("Choose from Gallery")[0]); });
    await act(async () => { fireEvent.press(u.getByText("Evaluate")); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    expect(u.queryByText(/^What to do:/)).not.toBeNull();
    expect(u.queryByText("Try again")).not.toBeNull();
  });

  it("ev sahibi: ağrı fotoğrafı reddi → kutu; [Tekrar dene] AYNI fotoğrafla isteği yeniden yollar", async () => {
    mockMode = "pet_owner";
    const ret = () => ({ ok: false, status: 422, json: async () => ({ detail: "Fotoğrafta kedi yüzü bulunamadı." }) });
    (global.fetch as jest.Mock).mockResolvedValueOnce(ret());
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getByText("Galeriden Seç")); }); // UX-053 (G5b-1b): seçim = değerlendirme — ayrıca "Değerlendir"e basılmaz
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    const once = (global.fetch as jest.Mock).mock.calls.length;
    (global.fetch as jest.Mock).mockResolvedValueOnce(ret());
    await act(async () => { fireEvent.press(u.getByText("Tekrar dene")); });
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once + 1);
    await waitFor(() => expect(kutu(u)).not.toBeNull());
  });

  /** INC-B-10 (istem 136B G5-AI3, erken inceleme B-G5AI-01): ev sahibinde bekleme çubuğu ve hata kutusu "Yeni Fotoğraf"ın yanındaki
   *  YARIM sütundaydı (row satırının flex:1 sütunu) → 360 dp telefonda ~140 dp; "Ne yapmalı" 15–20 satıra bölünüyordu. Kutular satırın DIŞINDA. */
  it("INC-B-10 ev sahibi: bekleme çubuğu ve hata kutusu yan yana düğme satırının İÇİNDE DEĞİL (tam genişlik)", async () => {
    mockMode = "pet_owner";
    let bitir: (v: any) => void = () => undefined;
    (global.fetch as jest.Mock).mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getByText("Galeriden Seç")); }); // UX-053 (G5b-1b): seçim = değerlendirme — ayrıca "Değerlendir"e basılmaz
    expect(yanYanaSatirda(u.getByTestId("analiz-bekleme"))).toBe(false);
    await act(async () => { bitir({ ok: false, status: 422, json: async () => ({ detail: "Fotoğrafta kedi yüzü bulunamadı." }) }); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    expect(yanYanaSatirda(kutu(u))).toBe(false);
  });

  async function kediSesiHatali() {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]);
    await act(async () => { fireEvent.press(u.getByText("Ses Yükle")); });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    return u;
  }

  // K-b22 #1 (B-G5AI-2, G5b-4a2): kayıt başlayınca girdi (ses) DEĞİŞİR → eski sesin hata kutusu KALKAR (eskiden kutu kalıp [Tekrar dene]
  // pasifleşiyordu). Korunan özellik AYNEN: kayıt sürerken eski hatadan istek GİTMEZ (kutu ve düğmesi yok).
  it("Kedi Sesi: kutu açıkken kayıt başlarsa (yeni girdi) kutu KALKAR, istek GİTMEZ", async () => {
    const u = await kediSesiHatali();
    const tekrar = () => u.getByRole("button", { name: "Tekrar dene" });
    expect(tekrar().props.accessibilityState?.disabled).toBe(false);
    const once = (global.fetch as jest.Mock).mock.calls.length;
    await act(async () => { fireEvent.press(u.getByText("🎙 Kaydı başlat")); });
    expect(kutu(u)).toBeNull();
    expect(u.queryAllByRole("button", { name: "Tekrar dene" })).toHaveLength(0);
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once);
  });

  it("Kedi Sesi: kayıt BAŞLATILAMAZSA yalnız hata tostu — analiz kutusu AÇILMAZ ([Tekrar dene] kaydı düzeltmez)", async () => {
    mockKayitHazirla.mockRejectedValueOnce(new Error("mikrofon meşgul"));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]);
    await act(async () => { fireEvent.press(u.getByText("🎙 Kaydı başlat")); });
    expect(hataTostlari()).toContain("Kayıt başlatılamadı (mikrofon?).");
    expect(kutu(u)).toBeNull();
  });
});
