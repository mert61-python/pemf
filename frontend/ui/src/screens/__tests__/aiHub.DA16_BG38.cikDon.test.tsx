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
  const acikMi = (u: ReturnType<typeof render>, ad: string) => u.getAllByLabelText(T(ad))[0].props.accessibilityState.expanded;
  /** Ekrana dön: modüle DOKUNULMADAN açık gelmeli; "Gelişmiş" bölümü yalnız içindeki modül için açılır. */
  const don = async (ad: string) => {
    const y = ciz();
    await bosalt();
    expect(acikMi(y, ad)).toBe(true);
    expect(y.getByTestId("gelismis-moduller").props.accessibilityState.expanded).toBe(ad === "ai.modul.segmentasyon.ad");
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
      expect(u.queryByText(SURUYOR())).toBeNull();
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
    expect(u.queryByText(SURUYOR())).toBeNull();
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
    expect(u.getAllByRole("button", { expanded: true })).toHaveLength(2); // yalnız Gelişmiş + Segmentasyon
    await cevapla({ status: "success", image_base64: "U09OVUM=" });
    expect(sonucVar(u)).toBe(true);
    u = await kapatAc(u);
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
      await bas(u, T("ai.ses.analiziBaslat"));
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
      await bas(u, T("ai.ses.analiziBaslat"));
      await sesSec(u, "b.m4a");
      await cevapla(MUTLU);
      expect(sonucSayisi(u)).toBe(0);
      expect(kayitlar()).toHaveLength(1);
      cevapla = bekleyen("/ai/sound/cat");
      await bas(u, T("ai.ses.analiziBaslat"));
      await sesSec(u, "c.m4a");
      await cevapla({ detail: "Ses okunamadı." }, 422);
      expect(u.queryAllByText(/Ses okunamadı/)).toHaveLength(0);
      mockYanitlar["/ai/sound/cat"] = () => yanit(MUTLU);
      await bas(u, T("ai.ses.analiziBaslat"));
      expect(sonucSayisi(u)).toBe(1);
      expect(parcalar(postlar("/ai/sound/cat")[2].init.body).map(([ad]) => ad)).not.toContain("explain");
    });

    it("ekran kapalıyken hata: dönünce neden söylenir, ses seçimi durur", async () => {
      const cevapla = bekleyen("/ai/sound/cat");
      let u = ciz();
      await bosalt();
      await modulAc(u, AD);
      await sesSec(u, "a.m4a");
      await bas(u, T("ai.ses.analiziBaslat"));
      u.unmount();
      await cevapla({ detail: "Ses okunamadı." }, 422);
      u = await don(AD);
      expect(u.queryAllByText(/Ses okunamadı/).length).toBeGreaterThan(0);
      expect(u.queryByText("🎵 a.m4a")).not.toBeNull();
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
});
