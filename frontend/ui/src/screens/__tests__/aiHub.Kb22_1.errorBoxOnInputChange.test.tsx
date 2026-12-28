// Author: mertaygn, cglrgrkn
/**
 * INC-B-33 / K-b22 #1 (erken inceleme B-G5AI-2, istem 136B G5b-4a2). ÖLÇÜLEN (r243/b ab64dbc6): UX-067'nin kalıcı hata kutusu yalnız yeni
 * analiz başlayınca ya da [Kapat]la kalkıyordu — termalde reddedilen görüntünün yerine yenisi seçilince "…termal görüntü değil…" yeni
 * görüntünün altında kalıyor (yeni girdi de hatalıymış gibi), Hastalık'ta "en az 2 belirti seçin" belirti seçildikten sonra da duruyordu.
 * SÖZLEŞME: modülün GİRDİSİ değişince eski hata kutusu kalkar; girdi değişmeden (seçim iptal) kutu KALIR.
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
  // her seçim AYRI küçültülmüş adres (gerçekte manipulateAsync her çağrıda yeni önbellek dosyası yazar)
  manipulateAsync: jest.fn(async (u: string) => ({ uri: `${u}-kucuk.jpg`, base64: "KUCUK64" })),
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///miyav.m4a", name: "miyav.m4a" }] })),
}));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VT"), documentDirectory: "file:///" }));
const mockKayitHazirla = jest.fn(async () => undefined);

import React from "react";
import { Image } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { field, openSection } from "./aiHubNavigation";

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const kutu = (u: any) => u.queryByTestId("analiz-hata-kutusu");
/** Button'ın çift basış koruması (aynı etiket 400 ms içinde yutulur) ikinci seçimi yutmasın: saat 1 sn ileri. */
function saatIleri() {
  const simdi = Date.now() + 1000;
  jest.spyOn(Date, "now").mockReturnValue(simdi);
}

async function termalReddi() {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 422, json: async () => ({ detail: "Bu görüntü termal kamera görüntüsüne benzemiyor." }) });
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Termal")[0]);
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
  await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
  await waitFor(() => expect(kutu(u)).not.toBeNull());
  return u;
}

describe("K-b22 #1 — girdi değişince eski analiz hatası kalkar", () => {
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("KRİTİK termal: ret → kutu; YENİ görüntü seçilince kutu kalkar (yeni girdi hatalı görünmez), istek gitmeden", async () => {
    const u = await termalReddi();
    const once = (global.fetch as jest.Mock).mock.calls.length;
    require("expo-image-picker").launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///ikinci.jpg" }] });
    saatIleri();
    await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
    expect(kutu(u)).toBeNull();
    expect(u.queryAllByText("Bu görüntü termal kamera görüntüsüne benzemiyor.")).toHaveLength(0);
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once);
  });

  it("KARŞIT: seçim İPTAL (girdi aynı) → kutu KALIR", async () => {
    const u = await termalReddi();
    const ImagePicker = require("expo-image-picker");
    ImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: [] });
    const secimOnce = ImagePicker.launchImageLibraryAsync.mock.calls.length;
    saatIleri();
    await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
    expect(ImagePicker.launchImageLibraryAsync.mock.calls.length).toBe(secimOnce + 1); // seçici GERÇEKTEN açıldı (iptal edildi)
    expect(kutu(u)).not.toBeNull();
  });

  /** DA-60 (B-G5b-4a2-R3): `girdi` bağlantısı MODÜL BAŞINA ölçülür — ortak kutunun etkisi tek modülde ölçülünce öteki dokuzunun bağı
   *  silinse / yanlış alana bağlansa hiçbir test kırılmıyordu. `sec(u, n)`: girdiyi n. kez değiştirir. */
  type U = ReturnType<typeof render>;
  const galeri = async (u: U, n: number) => {
    require("expo-image-picker").launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: `file:///g${n}.jpg` }] });
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t("ai.ortak.galeridenSec")).pop()!); });
  };
  const belge = (etiket: RegExp, ad: string) => async (u: U, n: number) => {
    require("expo-document-picker").getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: `file:///${n}-${ad}`, name: `${n}-${ad}` }] });
    await act(async () => { fireEvent.press(u.getAllByText(etiket).pop()!); });
  };
  const MODULLER: [string, string, string | null, (u: U, n: number) => Promise<void>, string][] = [
    ["Kedi Organ", "veterinarian", "ai.modul.kediOrgan.ad", galeri, "ai.fgs.analiziBaslat"],
    ["Fantom", "researcher", "ai.modul.fantomTumor.ad", galeri, "ai.fgs.analiziBaslat"],
    ["Petri", "researcher", "ai.modul.petriKuyu.ad", galeri, "ai.fgs.analiziBaslat"],
    ["Böbrek CT", "researcher", "ai.modul.bobrekCt.ad", galeri, "ai.fgs.analiziBaslat"],
    ["Histopatoloji", "researcher", "ai.modul.bobrekPatoloji.ad", galeri, "ai.fgs.analiziBaslat"],
    ["RNA", "researcher", "ai.modul.bobrekRna.ad", belge(/CSV seç$/i, "gen.csv"), "ai.fgs.analiziBaslat"],
    ["Yara Kapanma", "researcher", "ai.modul.yaraKapanma.ad", belge(/^Görüntü seç$/, "yara.png"), "ai.fgs.analiziBaslat"],
    ["ev sahibinin ses kartı", "pet_owner", null, belge(/^Ses Yükle$/, "miyav.m4a"), "ai.ses.sesiAnalizEt"],
  ];
  it.each(MODULLER)("KRİTİK %s: ret → kutu; girdi değişince kutu kalkar, istek gitmeden", async (_ad, profil, modul, sec, dugme) => {
    mockMode = profil;
    const u = render(<Ekran />);
    await act(async () => { if (modul) fireEvent.press(u.getAllByLabelText(i18n.t(modul as never) as string)[0]); else openSection(u, "ses"); });
    await sec(u, 1);
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 422, headers: { get: () => null }, json: async () => ({ detail: "Bu girdi uygun değil." }) });
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t(dugme as never) as string).pop()!); });
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    const once = (global.fetch as jest.Mock).mock.calls.length;
    saatIleri();
    await sec(u, 2);
    expect(kutu(u)).toBeNull();
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once);
  });

  it("KRİTİK Böbrek hastalığı: eksik alan iletisi laboratuvar değeri ya da bulgu girilince kalkar", async () => {
    mockMode = "researcher";
    const u = render(<Ekran />);
    await act(async () => { fireEvent.press(u.getAllByLabelText(i18n.t("ai.modul.bobrekHastaligi.ad"))[0]); });
    const degerlendir = async () => {
      saatIleri();
      await act(async () => { fireEvent.press(u.getAllByText(i18n.t("ai.fgs.analiziBaslat")).pop()!); });
      expect(kutu(u)).not.toBeNull();
    };
    await degerlendir();
    await act(async () => { fireEvent.changeText(field(u, i18n.t("hasta.form.yasEtiketi")), "4"); });
    expect(kutu(u)).toBeNull();
    await degerlendir();
    await act(async () => { fireEvent.press(u.getAllByText(i18n.t("ai.ckd.secenek.normal"))[0]); });
    expect(kutu(u)).toBeNull();
  });

  it("KRİTİK Hastalık: 'en az 2 belirti' kutusu belirti seçilince kalkar", async () => {
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
    expect(kutu(u)).not.toBeNull();
    expect(u.queryAllByText("Lütfen en az 2 belirti seçin.").length).toBeGreaterThan(0);
    fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.kusma")));
    expect(kutu(u)).toBeNull();
  });
});
