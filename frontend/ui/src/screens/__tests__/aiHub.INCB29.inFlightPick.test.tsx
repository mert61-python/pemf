// Author: mertaygn, cglrgrkn
/**
 * INC-B-29 (Y666; erken inceleme A:G5b-1b P2 / DOG-2 — ORTA): ev sahibi AI ekranında seçim = değerlendirme (UX-053) olunca uçuştaki
 * istek "Yeni Fotoğraf" + yeni seçimle YARIŞIYORDU — `analyzeImage`'in istek nesli yoktu: eski (A) yanıtı yeni (B) görüntünün altına
 * düşüyor, Geçmiş'e B'nin yerine A'nın sonucu yazılıyor, A'nın `finally`'si B sürerken "Değerlendiriliyor…"yu kapatıyordu.
 * SÖZLEŞME (ScratchModule `istekRef` deseni): "Yeni Fotoğraf" uçuştaki isteği İPTAL eder (AbortController) ve neslini geçersiz kılar —
 * eski yanıt ne ekrana ne kayda; yeni seçimin değerlendirmesi sürerken bekleme göstergesi AÇIK kalır. KARŞIT: tek değerlendirme AYNEN
 * (ekran + tek kayıt). ⚠️ D2.E09 (Y87): hasta değişimi (ekran yeniden kurulur) nesli ARTIRMAZ — o kol `aiHubUcustakiAnaliz.E09.Y87`.
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "pet_owner";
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
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VTNjQ=") }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as Audio from "expo-audio";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { ToastProvider } from "@/components/ui/ToastProvider";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

type Istek = { yol: string; init: { method?: string; body?: any; signal?: AbortSignal } };
let istekler: Istek[] = [];
let mockYanitlar: Record<string, () => unknown> = {};
const yanit = (veri: unknown, durum = 200) => ({
  ok: durum < 400, status: durum, json: async () => veri, text: async () => JSON.stringify(veri),
  headers: { get: () => "application/json" },
});

/** RN FormData parçaları (`_parts`) → [ad, değer] listesi. */
function parcalar(govde: any): [string, any][] {
  return Array.isArray(govde?._parts) ? (govde._parts as [string, any][]) : [];
}
/** RN'nin GERÇEK çok parçalı serileştiricisinin (`getParts`) `file` parçası — cihazda telden giden başlıklar. */
function dosyaParcasi(govde: any): any {
  return typeof govde?.getParts === "function" ? govde.getParts().find((p: any) => p.fieldName === "file") : undefined;
}

// ⚠️ Jest'in node ortamındaki küresel `FormData` (undici) RN dosya nesnesini "[object Object]" dizgesine çevirir (ölçüldü) — cihazdaki
// davranış DEĞİL. Platform katı en altta: RN'nin kendi FormData sınıfı (cihazda çalışan) küresele konur, sonda geri alınır.
const RNFormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
let eskiFormData: unknown;
beforeAll(() => {
  eskiFormData = (global as any).FormData;
  (global as any).FormData = RNFormData;
});
afterAll(() => {
  (global as any).FormData = eskiFormData;
});
function postlar(yol: string): Istek[] {
  return istekler.filter((i) => i.yol === yol && (i.init.method || "GET") === "POST");
}

// Ürünün `Button`'ı aynı etiketin 400 ms içindeki ikinci basışını yutar (Date.now) → testler saati ileri alır (gerçek bekleme YOK).
let kayma = 0;
const gercekSimdi = Date.now.bind(Date);
function saatiIlerlet() {
  kayma += 1000;
}

beforeEach(() => {
  mockMode = "pet_owner";
  mockAd = "Pamuk";
  mockHastaNo += 1;
  mockKamera.izinli = true;
  mockKamera.izinIste.mockReset().mockResolvedValue({ granted: false });
  mockKaydedici.record.mockReset();
  mockKaydedici.stop.mockReset().mockResolvedValue(undefined);
  mockKaydedici.prepareToRecordAsync.mockReset().mockResolvedValue(undefined);
  mockKaydedici.uri = "file:///kayit-yerel.m4a";
  (Audio.setAudioModeAsync as jest.Mock).mockReset().mockResolvedValue(undefined);
  (Audio.requestRecordingPermissionsAsync as jest.Mock).mockReset().mockResolvedValue({ granted: true });
  (ImagePicker.launchCameraAsync as jest.Mock).mockReset();
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReset();
  (ImageManipulator.manipulateAsync as jest.Mock).mockReset();
  (DocumentPicker.getDocumentAsync as jest.Mock).mockReset();
  (FileSystemLegacy.readAsStringAsync as jest.Mock).mockReset().mockResolvedValue("U0VTNjQ=");
  istekler = [];
  mockYanitlar = {};
  kayma = 0;
  jest.spyOn(Date, "now").mockImplementation(() => gercekSimdi() + kayma);
  global.fetch = jest.fn(async (url: unknown, init: any = {}) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "");
    istekler.push({ yol, init });
    const f = mockYanitlar[yol.split("?")[0]];
    if (f) return f();
    if (yol.startsWith("/ai/log")) return yanit({ status: "success", data: [] });
    return yanit({});
  }) as unknown as typeof fetch;
});
afterEach(() => {
  (Date.now as unknown as jest.SpyInstance).mockRestore?.();
});

async function bosalt(n = 6) {
  for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); });
}

function ciz() {
  return render(
    <ToastProvider>
      <AiHubScreen />
    </ToastProvider>,
  );
}

/** Düğmeye bas. Aynı metin ipucu satırında da geçebilir (Kedi Organ: "… **Fotoğraf Çek** …") → düğme EN SONDAKİ eşleşmedir. */
async function bas(u: ReturnType<typeof render>, metin: string) {
  saatiIlerlet();
  const hepsi = u.getAllByText(metin);
  await act(async () => { fireEvent.press(hepsi[hepsi.length - 1]); });
  await bosalt();
}

async function moduluAc(u: ReturnType<typeof render>, ad: string) {
  await act(async () => { fireEvent.press(u.getAllByLabelText(ad)[0]); });
  await bosalt();
}

const metinSirasi = (u: ReturnType<typeof render>, metin: string) => JSON.stringify(u.toJSON()).indexOf(metin);
const KUCUK = { uri: "file:///pamuk-kucuk.jpg", base64: "UEFNVUs=" };
const galeridenSec = async (u: ReturnType<typeof render>) => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///pamuk.jpg" }] });
  (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(KUCUK);
  fireEvent.press(u.getByTestId("pet-galeri"));
  await bosalt();
};


const B_KUCUK = { uri: "file:///boncuk-kucuk.jpg", base64: "Qk9OQ1VL" };
function landmarkIstekleri() { return postlar("/ai/vision/landmark"); }
function aiKayitlari() { return postlar("/ai/log"); }

const PUAN = (n: number) => `${T("ai.hayvanSahibi.agriSkoru")}: ${n} / 10`;

describe("INC-B-29 — uçuştaki değerlendirme ↔ Yeni Fotoğraf + yeni seçim", () => {
  it("KRİTİK (sıra): A seçildi → Yeni Fotoğraf → B seçildi → A'nın yanıtı ne ekrana ne kayda; B'ninki ekranda + TEK kayıt", async () => {
    const bekleyen: ((v: unknown) => void)[] = [];
    mockYanitlar["/ai/vision/landmark"] = () => new Promise((r) => { bekleyen.push(r); });
    const u = ciz();
    await bosalt();
    await galeridenSec(u); // A
    expect(landmarkIstekleri()).toHaveLength(1);
    const aSinyal: AbortSignal | undefined = landmarkIstekleri()[0].init.signal as AbortSignal | undefined;
    await bas(u, T("ai.hayvanSahibi.yeniFotograf"));
    expect(aSinyal?.aborted).toBe(true); // uçuştaki A isteği iptal edildi
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///boncuk.jpg" }] });
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(B_KUCUK);
    fireEvent.press(u.getByTestId("pet-galeri")); // B
    await bosalt();
    const p = landmarkIstekleri();
    expect(p).toHaveLength(2);
    expect(parcalar(p[1].init.body)).toEqual([["image_base64", B_KUCUK.base64]]);
    // A'nın yanıtı (iptale rağmen) sonradan gelir: şiddetli ağrı
    await act(async () => { bekleyen[0](yanit({ status: "success", fgs_total: 7, detected: true })); });
    await bosalt();
    expect(u.queryByLabelText(PUAN(7))).toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.klinigiAra"))).toBeNull();
    expect(aiKayitlari()).toHaveLength(0);
    expect(u.queryByTestId("analiz-bekleme")).not.toBeNull(); // B sürüyor — bekleme kapanmadı
    await act(async () => { bekleyen[1](yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false })); });
    await bosalt();
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.agriYok"))).not.toBeNull();
    const k = aiKayitlari();
    expect(k).toHaveLength(1);
    expect(JSON.parse(String(k[0].init.body)).result_detail).toMatchObject({ fgs_total: 0 });
  });

  it("KRİTİK: Yeni Fotoğraf'ta iptal edilen isteğin hatası (AbortError) ekrana / tosta 'bağlantı' hatası olarak DÜŞMEZ", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => new Promise((_r, red) => {
      const s = landmarkIstekleri()[landmarkIstekleri().length - 1].init.signal as AbortSignal | undefined;
      s?.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; red(e); });
    });
    jest.useFakeTimers({ doNotFake: ["Date"] });
    try {
      const u = ciz();
      await bosalt();
      await galeridenSec(u);
      await bas(u, T("ai.hayvanSahibi.yeniFotograf"));
      await bosalt();
      expect(u.queryByTestId("pet-galeri")).not.toBeNull(); // ilk ekran
      expect(u.queryAllByText(T("ai.ortak.analizEdiliyor"))).toHaveLength(0);
      expect(JSON.stringify(u.toJSON())).not.toMatch(/zaman aşımı|bağlantı|Bağlantı/);
      // iptal edilen istek "yükleniyor"u açık BIRAKMAZ — görüntüsüz ilk ekranda bekleme satırı kalmaz
      await act(async () => { jest.advanceTimersByTime(9000); });
      expect(u.queryByTestId("analiz-bekleme")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("KARŞIT: tek değerlendirme AYNEN — sonuç ekranda, tek kayıt", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ status: "success", fgs_total: 7, detected: true });
    const u = ciz();
    await bosalt();
    await galeridenSec(u);
    expect(u.queryByLabelText(PUAN(7))).not.toBeNull();
    expect(aiKayitlari()).toHaveLength(1);
  });
});
