// Author: mertaygn, cglrgrkn
/**
 * DA-16 · BG38 (Y770, gerçek kullanıcı denemesi S16): değerlendirme sürerken başka ekrana geçilip dönülünce ne "sürüyor" ne sonuç
 * görünüyordu; yeniden basınca aynı fotoğraf için İKİNCİ kayıt açılıyordu. Sonuç dururken rapor düğmesi de kayboluyordu (K-b51 PUI-3).
 * SÖZLEŞME: değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyle "sürüyor"u, bitmişse sonucu + rapor düğmesini bulur; tek
 * istek, tek kayıt. Hata bir kez söylenir. Hasta değişince yeni ekrana BAĞLANMAZ, kayıt başladığı hastaya yazılır (Y87).
 * Hekim eşi (DA2): Termal, Retikülosit (+ Yüz Ağrısı, Segmentasyon — aynı bileşen), Kedi Sesi ve Hastalık modüllerinde AYNEN; dönen
 * ekranda o modül AÇIK gelir (kapalı gelince ne "sürüyor" ne sonuç görünüyordu — gerçek sayfada ölçüldü).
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
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as Audio from "expo-audio";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { actionButton, isModuleOpen, openSection } from "./aiHubNavigation";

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

/** Düğmeye bas (aynı söz ipucu satırında ve bekleme kutusunda da yazabilir). */
async function bas(u: ReturnType<typeof render>, metin: string) {
  saatiIlerlet();
  await act(async () => { fireEvent.press(actionButton(u, metin)); });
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
/** "Sürüyor" iki yerde yazar: düğmede ve sonucun geleceği yerde. */
const suruyorMu = (u: ReturnType<typeof render>) => {
  const n = u.queryAllByText(SURUYOR()).length;
  expect([0, 2]).toContain(n);
  return n > 0;
};
const HAFIF = { status: "success", fgs_total: 2, detected: true };
const kapatAc = async (u: ReturnType<typeof render>) => { u.unmount(); const y = ciz(); await bosalt(); return y; };

describe("DA-16 / BG38 — fotoğraf", () => {
  beforeEach(() => { mockYanitlar["/ai/log"] = kayitPostu(() => yanit({ status: "success", id: 41 })); });

  it("KRİTİK SIRA: sürerken çık → dön: fotoğraf + 'sürüyor' + GERÇEK süre, düğme pasif → yanıt gelir: sonuç + rapor düğmesi; TEK istek, TEK kayıt", async () => {
    const cevapla = bekleyen("/ai/vision/landmark");
    let u = ciz();
    await bosalt();
    await galeridenSec(u);
    expect(suruyorMu(u)).toBe(true);
    kayma += 20_000;
    u = await kapatAc(u);
    expect(suruyorMu(u)).toBe(true);
    expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(66); // 20 / 30 sn
    expect(u.queryByTestId("pet-secim")).toBeNull();
    await bas(u, SURUYOR());
    await cevapla(HAFIF);
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.hafif"))).not.toBeNull();
    expect(suruyorMu(u)).toBe(false);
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
    expect(u.queryByText(T("ai.fgs.analiziBaslat"))).not.toBeNull();
    u = await kapatAc(u);
    expect(u.queryAllByText(/Görüntü okunamadı/)).toHaveLength(0);
    mockYanitlar["/ai/vision/landmark"] = () => yanit(HAFIF);
    await bas(u, T("ai.fgs.analiziBaslat"));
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
    expect(suruyorMu(u)).toBe(false);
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
    openSection(u, "ses");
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
    expect(suruyorMu(u)).toBe(true);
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

describe("BG38 hekim eşi — modül kapanıp açılınca süren değerlendirme kaybolmaz", () => {
  beforeEach(() => {
    mockMode = "veterinarian";
    mockYanitlar["/ai/log"] = kayitPostu(() => yanit({ status: "success", id: 9 }));
  });
  const modulAc = async (u: ReturnType<typeof render>, ad: string) => {
    saatiIlerlet();
    await act(async () => { fireEvent.press(u.getAllByLabelText(T(ad))[0]); });
    await bosalt();
  };
  const acikMi = (u: ReturnType<typeof render>, ad: string) => isModuleOpen(u, T(ad));
  /** Ekrana dön: modüle DOKUNULMADAN açık gelmeli. */
  const don = async (ad: string) => {
    const y = ciz();
    await bosalt();
    expect(acikMi(y, ad)).toBe(true);
    return y;
  };
  const cikDon = (u: ReturnType<typeof render>, ad: string) => { u.unmount(); return don(ad); };
  const kaydeden = () => kayitlar().map((k) => [k.module_id, k.patient_id]);

  const TERMAL = { status: "success", prediction: "healthy", prob: 0.91, image_base64: "U09OVUM=" };
  const AGRI = { status: "success", fgs_total: 2, detected: true, image_base64: "U09OVUM=" };
  const RETIK = { status: "success", count: 12, image_base64: "U09OVUM=" };
  const goruntuSec = async (u: ReturnType<typeof render>, uri = "file:///kare.jpg") => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri }] });
    (ImageManipulator.manipulateAsync as jest.Mock).mockImplementation(async (a: string) => ({ uri: `${a}-kucuk.jpg`, base64: "S0FSRQ==" }));
    await bas(u, T("ai.ortak.galeridenSec"));
  };
  /** Sonuç kartı ekranda mı (sunucunun çizdiği görüntü yalnız sonuçla gelir). */
  const sonucVar = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON()).includes("U09OVUM=");

  describe.each([
    ["ai.modul.yuzAgrisi.ad", "/ai/vision/landmark", AGRI, "landmark"],
    ["ai.modul.termal.ad", "/ai/vision/thermal", TERMAL, "thermal"],
    ["ai.modul.retikulosit.ad", "/ai/vision/reticulocytes", RETIK, "reticulocytes"],
  ] as const)("%s", (ad, yol, veri, kimlik) => {
    it("KRİTİK SIRA: sürerken çık → dön: görüntü + 'sürüyor' + GERÇEK süre + model ipucu, düğme pasif → yanıt gelir: sonuç; TEK istek, TEK kayıt", async () => {
      const cevapla = bekleyen(yol);
      let u = ciz();
      await bosalt();
      await modulAc(u, ad);
      await goruntuSec(u);
      await bas(u, T("ai.fgs.analiziBaslat"));
      expect(u.queryByText(T("ai.ortak.modelHazirlaniyor"))).toBeNull();
      kayma += 20_000;
      u = await cikDon(u, ad);
      await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); // ipucunun süresi çoktan doldu (8 sn)
      expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(66); // 20 / 30 sn
      expect(u.queryByText(T("ai.ortak.modelHazirlaniyor"))).not.toBeNull();
      await bas(u, SURUYOR());
      await cevapla(veri);
      expect(sonucVar(u)).toBe(true);
      expect(suruyorMu(u)).toBe(false);
      expect(u.queryByText(T("ai.ortak.modelHazirlaniyor"))).toBeNull();
      expect(postlar(yol)).toHaveLength(1);
      expect(kaydeden()).toEqual([[kimlik, `ux052-${mockHastaNo}`]]);
    });

    it("KRİTİK SIRA: ekran KAPALIYKEN biter → dönünce sonuç hazır; ikinci istek ve ikinci kayıt yok", async () => {
      const cevapla = bekleyen(yol);
      let u = ciz();
      await bosalt();
      await modulAc(u, ad);
      await goruntuSec(u);
      await bas(u, T("ai.fgs.analiziBaslat"));
      u.unmount();
      await cevapla(veri);
      u = await don(ad);
      expect(sonucVar(u)).toBe(true);
      expect(u.queryByTestId("analiz-bekleme")).toBeNull();
      expect(postlar(yol)).toHaveLength(1);
      expect(kayitlar()).toHaveLength(1);
    });

    it("ekran kapalıyken hata: dönünce neden BİR KEZ söylenir, görüntü durur, [Tekrar dene] aynı görüntüyü yollar", async () => {
      const cevapla = bekleyen(yol);
      let u = ciz();
      await bosalt();
      await modulAc(u, ad);
      await goruntuSec(u);
      await bas(u, T("ai.fgs.analiziBaslat"));
      u.unmount();
      await cevapla({ detail: "Görüntü okunamadı, yeniden çekin." }, 422);
      u = await don(ad);
      expect(u.queryAllByText(/Görüntü okunamadı/).length).toBeGreaterThan(0);
      mockYanitlar[yol] = () => yanit(veri);
      await bas(u, T("ai.hataKutusu.tekrarDene"));
      expect(sonucVar(u)).toBe(true);
      expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
      expect(parcalar(postlar(yol)[1].init.body)).toEqual(parcalar(postlar(yol)[0].init.body));
      expect(kayitlar()).toHaveLength(1);
    });
  });

  it("KRİTİK Y87: termal sürerken hasta değişir → yeni hastanın modülü BOŞ, sonuç oraya düşmez; kayıt başladığı hastaya", async () => {
    const cevapla = bekleyen("/ai/vision/thermal");
    let u = ciz();
    await bosalt();
    const ilk = `ux052-${mockHastaNo}`;
    await modulAc(u, "ai.modul.termal.ad");
    await goruntuSec(u);
    await bas(u, T("ai.fgs.analiziBaslat"));
    mockHastaNo += 500;
    u = await kapatAc(u);
    expect(acikMi(u, "ai.modul.termal.ad")).toBe(false); // önceki hastanın modülü yeni hastada açılmaz
    await modulAc(u, "ai.modul.termal.ad");
    expect(suruyorMu(u)).toBe(false);
    await cevapla(TERMAL);
    expect(sonucVar(u)).toBe(false);
    expect(kaydeden()).toEqual([["thermal", ilk]]);
  });

  it("Gelişmiş bölümündeki modül de (Segmentasyon) dönünce açık gelir; sonuç görüldükten sonra yeniden çık-dön: hepsi kapalı", async () => {
    const AD = "ai.modul.segmentasyon.ad";
    const cevapla = bekleyen("/ai/vision/segmentation");
    let u = ciz();
    await bosalt();
    await act(async () => { fireEvent.press(u.getByTestId("gelismis-moduller")); });
    await modulAc(u, AD);
    await goruntuSec(u);
    await bas(u, T("ai.fgs.analiziBaslat"));
    u = await cikDon(u, AD);
    expect(u.queryAllByRole("button", { expanded: true })).toHaveLength(0);
    // Listeye dönünce "Gelişmiş" açık durur: modül orada.
    fireEvent.press(u.getByTestId("modul-geri"));
    expect(u.getByTestId("gelismis-moduller").props.accessibilityState.expanded).toBe(true);
    await modulAc(u, AD);
    await cevapla({ status: "success", image_base64: "U09OVUM=" });
    expect(sonucVar(u)).toBe(true);
    u = await kapatAc(u);
    expect(u.queryByTestId("modul-geri")).toBeNull();
    expect(u.queryAllByRole("button", { expanded: true })).toHaveLength(0);
  });

  describe("Kedi Sesi", () => {
    const AD = "ai.modul.kediSesi.ad";
    const MUTLU = { status: "success", top_1_class: "Happy", top_1_prob: 0.9 };
    const sesSec = async (u: ReturnType<typeof render>, ad: string) => {
      (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: `file:///${ad}`, name: ad }] });
      await bas(u, T("ai.ses.sesYukle"));
    };
    const sonucSayisi = (u: ReturnType<typeof render>) => u.queryAllByText(T("ai.ses.enOlasi3")).length; // yalnız sonuç kartında

    it("KRİTİK SIRA: sürerken çık → dön: 'sürüyor' → yanıt: sonuç; TEK istek (mel ısı haritası isteğiyle), TEK kayıt", async () => {
      const cevapla = bekleyen("/ai/sound/cat");
      let u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await sesSec(u, "miyav.m4a");
      await act(async () => { fireEvent.press(u.getByLabelText(T("ai.ses.melEtiketi"))); });
      await bas(u, T("ai.fgs.analiziBaslat"));
      kayma += 20_000;
      u = await cikDon(u, AD);
      expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(66);
      await cevapla(MUTLU);
      expect(sonucSayisi(u)).toBe(1);
      expect(postlar("/ai/sound/cat")).toHaveLength(1);
      expect(parcalar(postlar("/ai/sound/cat")[0].init.body)).toContainEqual(["explain", "true"]);
      expect(kaydeden()).toEqual([["cat_sound", `ux052-${mockHastaNo}`]]);
    });

    it("KRİTİK SIRA: sürerken yeni ses seçilir → eskisinin sonucu yeni sesin altına düşmez, kaydı yine yazılır (Y87); hatası da gösterilmez", async () => {
      let cevapla = bekleyen("/ai/sound/cat");
      const u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await sesSec(u, "a.m4a");
      await bas(u, T("ai.fgs.analiziBaslat"));
      await sesSec(u, "b.m4a");
      await cevapla(MUTLU);
      expect(sonucSayisi(u)).toBe(0);
      expect(kayitlar()).toHaveLength(1);
      cevapla = bekleyen("/ai/sound/cat");
      await bas(u, T("ai.fgs.analiziBaslat"));
      await sesSec(u, "c.m4a");
      await cevapla({ detail: "Ses okunamadı." }, 422);
      expect(u.queryAllByText(/Ses okunamadı/)).toHaveLength(0);
      mockYanitlar["/ai/sound/cat"] = () => yanit(MUTLU);
      await bas(u, T("ai.fgs.analiziBaslat"));
      expect(sonucSayisi(u)).toBe(1);
      expect(parcalar(postlar("/ai/sound/cat")[2].init.body).map(([ad]) => ad)).not.toContain("explain");
    });

    it("ekran kapalıyken hata: dönünce neden söylenir, ses seçimi durur", async () => {
      const cevapla = bekleyen("/ai/sound/cat");
      let u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await sesSec(u, "a.m4a");
      await bas(u, T("ai.fgs.analiziBaslat"));
      u.unmount();
      await cevapla({ detail: "Ses okunamadı." }, 422);
      u = await don(AD);
      expect(u.queryAllByText(/Ses okunamadı/).length).toBeGreaterThan(0);
      expect(u.queryByText("a.m4a")).not.toBeNull();
    });
  });

  describe("Hastalık", () => {
    const AD = "ai.modul.hastalik.ad";
    const SONUC = { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }, { disease: "Panleukopenia", probability: 0.1 }] };
    const belirtiSec = async (u: ReturnType<typeof render>, n: number) => {
      for (const b of ["istahKaybi", "kusma", "ishal"].slice(0, n)) await bas(u, T(`ai.hastalik.semptom.${b}`));
    };

    it("KRİTİK SIRA: sürerken çık → dön: 'sürüyor' → yanıt: sonuç, belirti sayısı ve kullanılan ortalamalar; TEK istek, TEK kayıt", async () => {
      const cevapla = bekleyen("/ai/disease");
      let u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await belirtiSec(u, 3);
      await bas(u, T("ai.hastalik.teshisiBaslat"));
      kayma += 20_000;
      u = await cikDon(u, AD);
      expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(66);
      await bas(u, SURUYOR());
      await cevapla(SONUC);
      const metin = JSON.stringify(u.toJSON());
      expect(metin).toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: 3 }));
      expect(metin).toContain(T("ai.hastalik.ortalama.nabiz"));
      expect(u.queryByTestId("analiz-bekleme")).toBeNull();
      expect(postlar("/ai/disease")).toHaveLength(1);
      expect(kaydeden()).toEqual([["disease", `ux052-${mockHastaNo}`]]);
    });

    it("KRİTİK SIRA: ekran KAPALIYKEN biter → dönünce sonuç hazır; hata biterse düğme yeniden açık, sonuç yok", async () => {
      let cevapla = bekleyen("/ai/disease");
      let u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await belirtiSec(u, 2);
      await bas(u, T("ai.hastalik.teshisiBaslat"));
      u.unmount();
      await cevapla(SONUC);
      u = await don(AD);
      expect(JSON.stringify(u.toJSON())).toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: 2 }));
      cevapla = bekleyen("/ai/disease");
      await bas(u, T("ai.hastalik.teshisiBaslat"));
      u.unmount();
      await cevapla({ detail: "Sunucu hatası" }, 500);
      u = await don(AD);
      expect(u.queryByText(T("ai.hastalik.teshisiBaslat"))).not.toBeNull();
      expect(JSON.stringify(u.toJSON())).not.toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: 2 }));
      expect(kayitlar()).toHaveLength(1);
      mockYanitlar["/ai/disease"] = () => yanit({ ...SONUC, status: "error" }); // yanıtta sonuç olsa da hata sonuç sayılmaz
      await bas(u, T("ai.hastalik.teshisiBaslat"));
      expect(JSON.stringify(u.toJSON())).not.toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: 2 }));
      expect(kayitlar()).toHaveLength(1);
    });
  });

  /** Y779 (2): öteki sekiz modül de aynı sözleşmede (böbrek CT / patoloji / RNA / CKD, fantom, petri, yara kapanma, kedi organ). */
  describe("Y779 — sekiz modül daha", () => {
    type Modul = {
      ad: string; yol: string; dugme: string; kimlik: string; veri: object; girdi: (u: ReturnType<typeof render>) => Promise<void>;
      /** 20 sn sonra çubuğun en az dolusu. */ dolu?: number; hekim?: boolean;
    };
    const dosyaSec = (dugme: string, ad: string) => async (u: ReturnType<typeof render>) => {
      (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: `file:///${ad}`, name: ad }] });
      await act(async () => { fireEvent.press(u.getByText(T(dugme))); });
      await bosalt();
    };
    const YARA = { status: "success", n_cells: 20, coverage_ratio: 0.4, score_mean: 0.6, closure_image_base64: "Q0w2NA==",
      closure: { closure_pct: 29.3, mean_gap_um: 428, max_gap_um: 1278.4, gap_area_mm2: 1.04 } };
    const MODULLER: Modul[] = [
      { ad: "ai.modul.bobrekCt.ad", yol: "/ai/vision/kidney_ct", dugme: "ai.fgs.analiziBaslat", kimlik: "kidney_ct", girdi: goruntuSec,
        veri: { status: "success", n_detections: 0, class_counts: {}, detections: [] } },
      { ad: "ai.modul.bobrekPatoloji.ad", yol: "/ai/vision/histopath", dugme: "ai.fgs.analiziBaslat", kimlik: "histopath", girdi: goruntuSec,
        veri: { status: "success", top_1_class: "grade1", top_1_prob: 0.7, top_k: [] } },
      { ad: "ai.modul.fantomTumor.ad", yol: "/ai/vision/em_fantom", dugme: "ai.fgs.analiziBaslat", kimlik: "em_fantom", girdi: goruntuSec,
        veri: { status: "success", success: true, n_tumor: 1, tumor_regions: [], method: "pixel" } },
      { ad: "ai.modul.petriKuyu.ad", yol: "/ai/vision/em_petri", dugme: "ai.fgs.analiziBaslat", kimlik: "em_petri", girdi: goruntuSec,
        veri: { status: "success", success: true, n_wells: 2, n_cancer: 1, n_healthy: 1, wells: [], method: "pixel" } },
      { ad: "ai.modul.kediOrgan.ad", yol: "/ai/vision/cat_organ", dugme: "ai.fgs.analiziBaslat", kimlik: "cat_organ", girdi: goruntuSec, hekim: true,
        veri: { status: "success", n_organs: 1, organs: [{ name: "mide", reliability: 0.8 }] } },
      { ad: "ai.modul.bobrekRna.ad", yol: "/ai/rna/kidney", dugme: "ai.fgs.analiziBaslat", kimlik: "kidney_rna", girdi: dosyaSec("ai.rna.csvSec", "gen.csv"),
        veri: { status: "success", n_patients: 1, predictions: [{ patient_id: "P1", prediction: "KIRC", confidence: 0.9 }] } },
      { ad: "ai.modul.bobrekHastaligi.ad", yol: "/ai/disease/kidney", dugme: "ai.fgs.analiziBaslat", kimlik: "kidney_disease",
        girdi: async (u) => { await act(async () => { u.getAllByPlaceholderText(/^ör\. /).slice(0, 8).forEach((g) => fireEvent.changeText(g, "1")); }); },
        veri: { status: "success", label: "ckd", prob_pct: 91, model: "ExtraTrees" } },
      { ad: "ai.modul.yaraKapanma.ad", yol: "/ai/vision/scratch", dugme: "ai.fgs.analiziBaslat", kimlik: "cell_scratch", girdi: dosyaSec("ai.scratch.dosyaSec", "yara.png"),
        veri: YARA, dolu: 6 },
    ];
    const donus = async (m: Modul) => {
      const y = ciz();
      await bosalt();
      expect(acikMi(y, m.ad)).toBe(true);
      return y;
    };
    /** Sonuç kartı; rol notu kartın içindedir. */
    const kart = (u: ReturnType<typeof render>, m: Modul) =>
      u.queryAllByTestId("ai-sonuc").reduce((n, k) => n + within(k).queryAllByText(T(m.hekim ? "ai.ortak.tibbiSorumlulukReddi" : "ai.ortak.arastirmaSorumlulukReddi")).length, 0);
    const baslat = async (m: Modul) => {
      mockMode = m.hekim ? "veterinarian" : "researcher";
      const cevapla = bekleyen(m.yol);
      const u = ciz();
      await bosalt();
      await modulAc(u, m.ad);
      await m.girdi(u);
      await bas(u, T(m.dugme));
      expect(postlar(m.yol)).toHaveLength(1);
      return { u, cevapla };
    };

    describe.each(MODULLER.map((m) => [m.kimlik, m] as const))("%s", (_kimlik, m) => {
      it("KRİTİK SIRA: sürerken çık → dön: 'sürüyor' + GERÇEK süre, düğme pasif → yanıt gelir: sonuç; TEK istek, TEK kayıt", async () => {
        const { u: ilk, cevapla } = await baslat(m);
        kayma += 20_000;
        ilk.unmount();
        const u = await donus(m);
        expect(u.getByTestId("analiz-bekleme").props.accessibilityValue.now).toBeGreaterThanOrEqual(m.dolu ?? 66);
        await bas(u, SURUYOR());
        await cevapla(m.veri);
        expect(kart(u, m)).toBe(1);
        expect(suruyorMu(u)).toBe(false);
        expect(postlar(m.yol)).toHaveLength(1);
        expect(kaydeden()).toEqual([[m.kimlik, `ux052-${mockHastaNo}`]]);
      });

      it("KRİTİK SIRA: ekran KAPALIYKEN biter → dönünce sonuç hazır; ikinci istek ve ikinci kayıt yok", async () => {
        const { u: ilk, cevapla } = await baslat(m);
        ilk.unmount();
        await cevapla(m.veri);
        const u = await donus(m);
        expect(kart(u, m)).toBe(1);
        expect(u.queryByTestId("analiz-bekleme")).toBeNull();
        expect(postlar(m.yol)).toHaveLength(1);
        expect(kayitlar()).toHaveLength(1);
      });

      it("ekran kapalıyken hata: dönünce neden söylenir, girdi durur, [Tekrar dene] aynı girdiyi yollar", async () => {
        const { u: ilk, cevapla } = await baslat(m);
        ilk.unmount();
        await cevapla({ detail: "Görüntü okunamadı, yeniden çekin." }, 422);
        const u = await donus(m);
        expect(within(u.getByTestId("analiz-hata-kutusu")).queryByText(/Görüntü okunamadı/)).not.toBeNull();
        expect(kayitlar()).toHaveLength(0);
        mockYanitlar[m.yol] = () => yanit(m.veri);
        await bas(u, T("ai.hataKutusu.tekrarDene"));
        expect(kart(u, m)).toBe(1);
        const [ilkGovde, ikinci] = postlar(m.yol).map((i) => (typeof i.init.body === "string" ? i.init.body : parcalar(i.init.body)));
        expect(ikinci).toEqual(ilkGovde);
        expect(ikinci).not.toHaveLength(0);
        expect(kayitlar()).toHaveLength(1);
      });

      it("KRİTİK Y87: sürerken hasta değişir → yeni hastada modül kapalı ve boş; kayıt başladığı hastaya", async () => {
        const { u: ilk, cevapla } = await baslat(m);
        const eski = `ux052-${mockHastaNo}`;
        mockHastaNo += 500;
        const u = await kapatAc(ilk);
        expect(acikMi(u, m.ad)).toBe(false);
        await cevapla(m.veri);
        await modulAc(u, m.ad);
        expect(kart(u, m)).toBe(0);
        expect(kaydeden()).toEqual([[m.kimlik, eski]]);
      });
    });

    const RNA = MODULLER[5], CKD = MODULLER[6], SCRATCH = MODULLER[7], PETRI = MODULLER[3], ORGAN = MODULLER[4];

    it("KRİTİK SIRA (RNA): sürerken başka CSV seçilir → eskisinin sonucu yeni dosyanın altına düşmez, kaydı yazılır; hatası da gösterilmez", async () => {
      let { u, cevapla } = await baslat(RNA);
      await dosyaSec("ai.rna.baskaCsv", "ikinci.csv")(u);
      await cevapla(RNA.veri);
      expect(kart(u, RNA)).toBe(0);
      expect(kayitlar()).toHaveLength(1);
      cevapla = bekleyen(RNA.yol);
      await bas(u, T(RNA.dugme));
      await dosyaSec("ai.rna.baskaCsv", "ucuncu.csv")(u);
      await cevapla({ detail: "Dosya okunamadı." }, 422);
      expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
    });

    it("KRİTİK (petri): geçersiz ayarda istek hiç gitmez, 'sürüyor' kalmaz, neden kutuda", async () => {
      mockMode = "researcher";
      const u = ciz();
      await bosalt();
      await modulAc(u, PETRI.ad);
      await goruntuSec(u);
      await act(async () => { fireEvent.press(u.getByLabelText(T("ai.petri.gelismisEtiketi"))); });
      await act(async () => { fireEvent.changeText(u.getByLabelText(T("ai.petri.ayar.kuyuSkorEsigi.etiket")), "9"); });
      await bas(u, T(PETRI.dugme));
      expect(postlar(PETRI.yol)).toHaveLength(0);
      expect(u.queryByTestId("analiz-bekleme")).toBeNull();
      expect(u.queryByTestId("analiz-hata-kutusu")).not.toBeNull();
    });

    it("KRİTİK SIRA (organ): sürerken yeni fotoğraf seçilir → eskisinin sonucu yeni fotoğrafın altına düşmez, kaydı yazılır (Y87)", async () => {
      const { u, cevapla } = await baslat(ORGAN);
      await goruntuSec(u, "file:///baska.jpg");
      await cevapla(ORGAN.veri);
      expect(kart(u, ORGAN)).toBe(0);
      expect(kayitlar()).toHaveLength(1);
    });

    it("KRİTİK (CKD): önceki sonuç, yeni değerlendirme başlayınca kalkar; hata olursa geri gelmez", async () => {
      const { u, cevapla } = await baslat(CKD);
      await cevapla(CKD.veri);
      expect(kart(u, CKD)).toBe(1);
      const ikinci = bekleyen(CKD.yol);
      await bas(u, T(CKD.dugme));
      expect(kart(u, CKD)).toBe(0);
      await ikinci({ detail: "Kreatinin değeri geçersiz." }, 422);
      expect(kart(u, CKD)).toBe(0);
    });

    describe("yara kapanma", () => {
      const parametre = async (u: ReturnType<typeof render>, metin: string) => {
        await act(async () => { fireEvent.press(u.getByText(metin)); });
        await bosalt();
      };

      it("KRİTİK SIRA (DS-06): sürerken ayar değişir → eski istek iptal edilir, düğme hemen açılır; yanıtı ne ekrana ne kayda gider", async () => {
        const { u, cevapla } = await baslat(SCRATCH);
        await parametre(u, T("ai.scratch.yatay"));
        expect(postlar(SCRATCH.yol)[0].init.signal?.aborted).toBe(true);
        expect(u.queryByTestId("analiz-bekleme")).toBeNull();
        await cevapla(YARA);
        expect(kart(u, SCRATCH)).toBe(0);
        expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
        expect(kayitlar()).toHaveLength(0);
        mockYanitlar[SCRATCH.yol] = () => yanit(YARA);
        await bas(u, T(SCRATCH.dugme));
        expect(kart(u, SCRATCH)).toBe(1);
        expect(parcalar(postlar(SCRATCH.yol)[1].init.body)).toContainEqual(["scratch_yonu", "yatay"]);
      });

      it("KRİTİK: iptal edilen isteğin ağ hatası da gösterilmez", async () => {
        mockMode = "researcher";
        mockYanitlar[SCRATCH.yol] = () => new Promise((_c, red) => {
          istekler[istekler.length - 1].init.signal?.addEventListener("abort", () => red(Object.assign(new Error("Aborted"), { name: "AbortError" })));
        });
        const u = ciz();
        await bosalt();
        await modulAc(u, SCRATCH.ad);
        await SCRATCH.girdi(u);
        await bas(u, T(SCRATCH.dugme));
        await parametre(u, "10×");
        expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
        expect(u.queryByTestId("analiz-bekleme")).toBeNull();
      });

      it("KRİTİK SIRA: model hazırlanırken (429) çık → dön: 'model hazırlanıyor' ve bekleme sürer; model hazır olunca sonuç gelir, tek kayıt", async () => {
        jest.useFakeTimers({ doNotFake: ["Date", "queueMicrotask", "nextTick"] });
        try {
          mockMode = "researcher";
          mockYanitlar["/ai/vision/scratch/isit"] = () => yanit({ status: "success", durum: "hazirlaniyor" });
          mockYanitlar[SCRATCH.yol] = () => ({ ...yanit({ detail: "Model hazırlanıyor." }, 429), headers: { get: (b: string) => (b === "X-PEMF-Neden" ? "model_hazirlaniyor" : null) } });
          let u = ciz();
          await bosalt();
          await modulAc(u, SCRATCH.ad);
          await SCRATCH.girdi(u);
          await bas(u, T(SCRATCH.dugme));
          u.unmount();
          await act(async () => { jest.advanceTimersByTime(4000); });
          await bosalt();
          expect(postlar(SCRATCH.yol)).toHaveLength(2);
          u = await donus(SCRATCH);
          expect(u.queryByText(T("ai.scratch.modelHazirlaniyor"))).not.toBeNull();
          expect(u.queryByTestId("analiz-bekleme")).not.toBeNull();
          mockYanitlar[SCRATCH.yol] = () => yanit(YARA);
          await act(async () => { jest.advanceTimersByTime(4000); });
          await bosalt();
          expect(kart(u, SCRATCH)).toBe(1);
          expect(u.queryByText(T("ai.scratch.modelHazirlaniyor"))).toBeNull();
          expect(kayitlar()).toHaveLength(1);
        } finally {
          jest.useRealTimers();
        }
      });

      it("KRİTİK SIRA: 429 beklerken ayar değişir → eski istek yeniden gönderilmez", async () => {
        jest.useFakeTimers({ doNotFake: ["Date", "queueMicrotask", "nextTick"] });
        try {
          mockMode = "researcher";
          mockYanitlar[SCRATCH.yol] = () => ({ ...yanit({ detail: "Model hazırlanıyor." }, 429), headers: { get: () => "model_hazirlaniyor" } });
          const u = ciz();
          await bosalt();
          await modulAc(u, SCRATCH.ad);
          await SCRATCH.girdi(u);
          await bas(u, T(SCRATCH.dugme));
          await parametre(u, "20×");
          await act(async () => { jest.advanceTimersByTime(4000); });
          await bosalt();
          expect(postlar(SCRATCH.yol)).toHaveLength(1);
          expect(u.queryByTestId("analiz-hata-kutusu")).toBeNull();
        } finally {
          jest.useRealTimers();
        }
      });

      it("ekran kapalıyken biten iki değerlendirme karşılaştırma listesine girer", async () => {
        const { u: ilk, cevapla } = await baslat(SCRATCH);
        ilk.unmount();
        await cevapla(YARA);
        let u = await donus(SCRATCH);
        (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///yara24.png", name: "yara24.png" }] });
        await act(async () => { fireEvent.press(actionButton(u, T("ai.scratch.dosyaSec"))); });
        await bosalt();
        const ikinci = bekleyen(SCRATCH.yol);
        await bas(u, T(SCRATCH.dugme));
        u.unmount();
        await ikinci({ ...YARA, closure: { ...YARA.closure, closure_pct: 41.3 } });
        u = await donus(SCRATCH);
        await act(async () => { fireEvent.press(actionButton(u, T("ai.scratch.karsilastir"))); });
        expect(within(u.getByTestId("scratch-fark")).queryByText(/\+12,0/)).not.toBeNull();
      });
    });
  });
});
