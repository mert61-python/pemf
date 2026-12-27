// Author: mertaygn, cglrgrkn
/**
 * DA-16 · BG38 (Y770, gerçek kullanıcı denemesi S16): değerlendirme sürerken başka ekrana geçilip dönülünce ne "sürüyor" ne sonuç
 * görünüyordu; yeniden basınca aynı fotoğraf için İKİNCİ kayıt açılıyordu. Sonuç dururken rapor düğmesi de kayboluyordu (K-b51 PUI-3).
 * SÖZLEŞME: değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyle "sürüyor"u, bitmişse sonucu + rapor düğmesini bulur; tek
 * istek, tek kayıt. Hata bir kez söylenir. Hasta değişince yeni ekrana BAĞLANMAZ, kayıt başladığı hastaya yazılır (Y87).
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


const KUCUK = { uri: "file:///pamuk-kucuk.jpg", base64: "UEFNVUs=" };
const galeridenSec = async (u: ReturnType<typeof render>) => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///pamuk.jpg" }] });
  (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(KUCUK);
  fireEvent.press(u.getByTestId("pet-galeri"));
  await bosalt();
};


/** `/ai/log` hem son analiz şeridinin GET'i hem kaydın POST'u — yalnız POST sahtelenir. */
const kayitPostu = (f: () => unknown) => () =>
  (istekler[istekler.length - 1]?.init.method || "GET") === "POST" ? f() : yanit({ status: "success", data: [] });

/** Yanıtı testin elindeki istek: `coz(veri, durum)`. */
function bekleyen(yol: string) {
  let coz!: (v: unknown) => void;
  mockYanitlar[yol] = () => new Promise((r) => { coz = r; });
  return async (veri: unknown, durum = 200) => { await act(async () => { coz(yanit(veri, durum)); }); await bosalt(); };
}
const kayitlar = () => postlar("/ai/log").map((i) => JSON.parse(i.init.body));
const SURUYOR = () => T("ai.ortak.analizEdiliyor");
const HAFIF = { status: "success", fgs_total: 2, detected: true };
const kapatAc = async (u: ReturnType<typeof render>) => { u.unmount(); const y = ciz(); await bosalt(); return y; };

describe("DA-16 / BG38 — fotoğraf", () => {
  beforeEach(() => { mockYanitlar["/ai/log"] = kayitPostu(() => yanit({ status: "success", id: 41 })); });

  it("KRİTİK SIRA: sürerken çık → dön: fotoğraf + 'sürüyor' + GERÇEK süre, düğme pasif → yanıt gelir: sonuç + rapor düğmesi; TEK istek, TEK kayıt", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    expect(u.queryByText(SURUYOR())).not.toBeNull();
    kayma += 20_000;
    u = await kapatAc(u);
    expect(u.queryByText(SURUYOR())).not.toBeNull();
    expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(66); // 20 / 30 sn
    expect(u.queryByTestId("pet-secim")).toBeNull();
    await bas(u, SURUYOR());
    await cevapla(HAFIF);
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).not.toBeNull();
    expect(u.queryByText(SURUYOR())).toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.veterinereGonder"))).not.toBeNull();
    expect(postlar("/ai/vision/landmark")).toHaveLength(1);
    expect(kayitlar()).toHaveLength(1);
  });

  it("KRİTİK SIRA: ekran KAPALIYKEN biter → dönünce sonuç + rapor düğmesi hazır; bir daha çık-dön: ikisi de durur, yeni istek yok", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    u.unmount();
    await cevapla(HAFIF);
    expect(kayitlar()).toHaveLength(1);
    u = ciz();
    await bosalt();
    for (let tur = 0; tur < 2; tur++) {
      expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).not.toBeNull();
      expect(u.queryByText(T("ai.hayvanSahibi.veterinereGonder"))).not.toBeNull();
      expect(u.queryByTestId("analiz-bekleme")).toBeNull();
      u = await kapatAc(u);
    }
    expect(postlar("/ai/vision/landmark")).toHaveLength(1);
    expect(kayitlar()).toHaveLength(1);
    u.unmount();
  });

  it("ekran kapalıyken hata: dönünce neden BİR KEZ söylenir, fotoğraf durur, yeniden denenebilir", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    u.unmount();
    await cevapla({ detail: "Görüntü okunamadı, yeniden çekin." }, 422);
    u = ciz();
    await bosalt();
    expect(u.queryAllByText(/Görüntü okunamadı/).length).toBeGreaterThan(0);
    expect(u.queryByText(T("ai.hayvanSahibi.teshisEt"))).not.toBeNull();
    u = await kapatAc(u);
    expect(u.queryAllByText(/Görüntü okunamadı/)).toHaveLength(0);
    mockYanitlar["/ai/vision/landmark"] = () => yanit(HAFIF);
    await bas(u, T("ai.hayvanSahibi.teshisEt"));
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).not.toBeNull();
    expect(parcalar(postlar("/ai/vision/landmark")[1].init.body)).toEqual(parcalar(postlar("/ai/vision/landmark")[0].init.body)); // aynı fotoğraf
  });

  it("KRİTİK Y87: sürerken hasta değişir → yeni hastanın ekranı BOŞ açılır, sonuç oraya düşmez; kayıt başladığı hastaya", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    const u = ciz();
    await bosalt();
    const ilk = `ux052-${mockHastaNo}`;
    await galeridenSec(u);
    mockHastaNo += 500;
    u.rerender(<ToastProvider><AiHubScreen /></ToastProvider>);
    await bosalt();
    expect(u.queryByTestId("pet-secim")).not.toBeNull();
    expect(u.queryByText(SURUYOR())).toBeNull();
    await cevapla(HAFIF);
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).toBeNull();
    expect(kayitlar().map((k) => k.patient_id)).toEqual([ilk]);
  });

  it("KRİTİK INC-B-29: dönen ekranda 'Yeni Fotoğraf' uçuştakini keser → yanıt ne ekrana ne kayda", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    u = await kapatAc(u);
    await bas(u, T("ai.hayvanSahibi.yeniFotograf"));
    expect(postlar("/ai/vision/landmark")[0].init.signal?.aborted).toBe(true);
    await cevapla(HAFIF);
    expect(u.queryByTestId("pet-secim")).not.toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).toBeNull();
    expect(kayitlar()).toHaveLength(0);
  });

  it("kayıt YAZILMAYAN sonuç (yüz bulunamadı) dönünce de düğmesiz durur", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ status: "success", fgs_total: null, detected: false });
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    u = await kapatAc(u);
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.tespitYok"))).not.toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.veterinereGonder"))).toBeNull();
    expect(kayitlar()).toHaveLength(0);
  });
});

describe("BG38 — ses", () => {
  const MUTLU = { status: "success", top_1_class: "Happy", top_1_prob: 0.9 };
  const sesSec = async (u: ReturnType<typeof render>, ad: string) => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: `file:///${ad}`, name: ad }] });
    await bas(u, T("ai.ses.sesYukle"));
  };
  beforeEach(() => { mockYanitlar["/ai/log"] = kayitPostu(() => yanit({ status: "success", id: 7 })); });

  it("KRİTİK SIRA: sürerken çık → dön: 'sürüyor' → yanıt: sonuç; TEK istek, TEK kayıt", async () => {
    const cevapla = bekleyen("/ai/sound/cat");
    let u = ciz();
    await bosalt();
    await sesSec(u, "miyav.m4a");
    await bas(u, T("ai.ses.sesiAnalizEt"));
    u = await kapatAc(u);
    expect(u.queryByText(SURUYOR())).not.toBeNull();
    await cevapla(MUTLU);
    expect(u.queryByText(T("ai.ses.oneri.mutlu.baslik"))).not.toBeNull();
    expect(postlar("/ai/sound/cat")).toHaveLength(1);
    expect(kayitlar()).toHaveLength(1);
  });

  it("KRİTİK SIRA: sürerken yeni ses seçilir / kayıt başlatılır → eskisinin sonucu yeni sesin altına düşmez, kayda gitmez", async () => {
    let cevapla = bekleyen("/ai/sound/cat");
    const u = ciz();
    await bosalt();
    await sesSec(u, "a.m4a");
    await bas(u, T("ai.ses.sesiAnalizEt"));
    await sesSec(u, "b.m4a");
    await cevapla(MUTLU);
    expect(u.queryByText(T("ai.ses.oneri.mutlu.baslik"))).toBeNull();
    cevapla = bekleyen("/ai/sound/cat");
    await bas(u, T("ai.ses.sesiAnalizEt"));
    await bas(u, T("ai.ses.kaydet"));
    await cevapla(MUTLU);
    expect(u.queryByText(T("ai.ses.oneri.mutlu.baslik"))).toBeNull();
    expect(kayitlar()).toHaveLength(0);
  });
});
