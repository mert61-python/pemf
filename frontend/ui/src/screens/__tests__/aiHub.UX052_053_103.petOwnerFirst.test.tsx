// Author: mertaygn, cglrgrkn
/**
 * G5b-1b — ev sahibi "Kedim" ilk ekranı (B2; taslak `ZINCIR\ux\taslak\ux3\ana-S-ideal`), AiHubScreen PetOwner dalı (geçici A):
 *  - UX-052: ilk ekran ev sahibinin sorusuyla açılır — "<ad> nasıl?" (seçili hayvan yoksa "Kediniz nasıl?"); UX-078 adı ("Yapay zekâ ile ön
 *    değerlendirme") alt başlıkta KALIR (Y562 karar 8).
 *  - UX-103: "Kamerayı Aç" / galeri ilk görünümde — yüz kartının başlığı + iki düğme fotoğraf ipuçlarının ÜSTÜNDE (telefonda 813 px'teydi).
 *  - UX-053: seçim = değerlendirme (tek dokunuş). Değerlendirme seçilen görüntüyle HEMEN başlar; sonuç gelince "Değerlendir" KALKAR (yeniden
 *    basıp geçmişe ikinci kayıt yazılmaz); başarısız olursa "Değerlendir" AYNI görüntüyle yeniden dener. Kamera iptalinde istek GİTMEZ.
 * Hasta kapısı (PatientGate) burada sahte: hayvan seçimi zorunluluğu AYNEN (kapının kendi testleri) — "kartlar seçimden önce görünür" A:G5b-2.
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
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  getPendingResultAsync: jest.fn(async () => null),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VTNjQ=") }));

import React from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as Audio from "expo-audio";

import { YARIM_SECIM_ANAHTARI } from "@/hooks/useImagePick";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { textOf } from "@/components/ui/__tests__/textOf";
import { ToastProvider } from "@/components/ui/ToastProvider";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

type Istek = { yol: string; init: { method?: string; body?: any } };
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

/** Yazı kutusunun satırı: kutu + birimi. */
const kutuSatiri = (kutu: any): any => {
  let n = kutu.parent;
  while (n && !n.findAll((x: any) => x.type === "Text").length) n = n.parent;
  return n;
};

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

describe("UX-052 — ilk ekran ev sahibinin sorusuyla açılır", () => {
  it("KRİTİK: seçili hayvanla 'Pamuk nasıl?'; ekranın menü adı burada İKİNCİ kez yazılmaz (üst çubukta — UX-078, K-b22 #21)", async () => {
    const u = ciz();
    await bosalt();
    expect(u.getByTestId("pet-baslik").props.accessibilityLabel).toBe("Pamuk nasıl?");
    expect(u.queryByText(T("kabuk.menu.kedim"))).toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.aciklama"))).not.toBeNull();
  });

  it("seçili hayvan adı yoksa 'Kediniz nasıl?'; EN 'How is Pamuk?'", async () => {
    mockAd = "";
    const u = ciz();
    await bosalt();
    expect(u.getByTestId("pet-baslik").props.accessibilityLabel).toBe("Kediniz nasıl?");
    u.unmount();
    mockAd = "Pamuk";
    await act(async () => { await i18n.changeLanguage("en"); });
    try {
      const v = ciz();
      await bosalt();
      expect(v.getByTestId("pet-baslik").props.accessibilityLabel).toBe("How is Pamuk?");
    } finally {
      await act(async () => { await i18n.changeLanguage("tr"); });
    }
  });
});

describe("UX-103 — 'Kamerayı Aç' / galeri ilk görünümde", () => {
  it("KRİTİK: yüz sorusu ve iki düğme fotoğraf ipuçlarından ÖNCE; seçimin değerlendirmeyi başlattığı söylenir", async () => {
    const u = ciz();
    await bosalt();
    const kamera = metinSirasi(u, T("ai.hayvanSahibi.kamerayiAc"));
    const ipucu = metinSirasi(u, T("ai.hayvanSahibi.netSonucIcin"));
    expect(metinSirasi(u, T("ai.hayvanSahibi.yuzBaslik"))).toBeGreaterThan(-1);
    expect(metinSirasi(u, T("ai.hayvanSahibi.yuzBaslik"))).toBeLessThan(kamera);
    expect(kamera).toBeGreaterThan(-1);
    expect(kamera).toBeLessThan(ipucu);
    expect(u.queryByText(T("ai.hayvanSahibi.secimDegerlendirir"))).not.toBeNull();
    expect(u.queryByTestId("pet-kamera")).not.toBeNull();
  });
});

describe("UX-053 — seçim = değerlendirme", () => {
  it("KRİTİK: galeriden seçince istek HEMEN gider (basış yok); sonuç gelince 'Değerlendir' KALKAR, 'Yeni Fotoğraf' kalır", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false });
    const u = ciz();
    await bosalt();
    await galeridenSec(u);
    const p = postlar("/ai/vision/landmark");
    expect(p).toHaveLength(1);
    expect(parcalar(p[0].init.body)).toEqual([["image_base64", KUCUK.base64]]);
    expect(u.queryByText(T("ai.hayvanSahibi.oneri.agriYok"))).not.toBeNull();
    expect(u.queryByText(T("ai.fgs.analiziBaslat"))).toBeNull();
    expect(u.queryByText(T("ai.hayvanSahibi.yeniFotograf"))).not.toBeNull();
  });

  it("geniş ekran: 'Yeni Fotoğraf' sonuç gelince 'Girdi | Sonuç' satırına geçer (tek düğme) ve ilk ekrana döndürür", async () => {
    const pencere = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
    try {
      let yolla: (y: unknown) => void = () => undefined;
      mockYanitlar["/ai/vision/landmark"] = () => new Promise((coz) => { yolla = coz; });
      const u = ciz();
      await bosalt();
      await galeridenSec(u);
      const ad = T("ai.hayvanSahibi.yeniFotograf");
      expect(u.getAllByText(ad)).toHaveLength(1); // beklerken tek sayfa: düğme görüntünün altında
      expect(u.queryByTestId("petowner-sahne-kontrol")).toBeNull();
      yolla(yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false, image_base64: "U09OVUM=" }));
      await bosalt();
      expect(u.getAllByText(ad)).toHaveLength(1);
      fireEvent.press(within(u.getByTestId("petowner-sahne-kontrol")).getByText(ad));
      await bosalt();
      expect(u.queryByTestId("petowner-sahne")).toBeNull();
      expect(u.getByTestId("pet-secim")).toBeTruthy();
    } finally { pencere.mockRestore(); }
  });

  it("belirti formunda 'Kaç gündür?' kutusunun birimi gün; öteki kutularınki kendi birimi", async () => {
    const u = ciz();
    await bosalt();
    await act(async () => { fireEvent.press(u.getByTestId("pet-belirti-baslik")); });
    const satir = (ad: string) => textOf(kutuSatiri(u.getByLabelText(T(ad))));
    expect([satir("ai.hastalik.form.kacGundur"), satir("hasta.form.kiloEtiketi")]).toEqual(["gün", "kg"]);
  });

  it("kameradan çekince de istek HEMEN gider", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false });
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cek.jpg" }] });
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(KUCUK);
    const u = ciz();
    await bosalt();
    fireEvent.press(u.getByTestId("pet-kamera"));
    await bosalt();
    expect(postlar("/ai/vision/landmark")).toHaveLength(1);
  });

  it("sürerken düğme 'Değerlendiriliyor…' ve PASİF (ikinci istek yok)", async () => {
    let bitir: (v: unknown) => void = () => undefined;
    mockYanitlar["/ai/vision/landmark"] = () => new Promise((r) => { bitir = r; });
    const u = ciz();
    await bosalt();
    await galeridenSec(u);
    const dugme = u.getByLabelText(`${T("ai.hayvanSahibi.yuzBaslik")} — ${T("ai.ortak.analizEdiliyor")}`);
    expect(dugme.props.accessibilityState).toMatchObject({ disabled: true });
    saatiIlerlet();
    fireEvent.press(dugme);
    await bosalt();
    expect(postlar("/ai/vision/landmark")).toHaveLength(1);
    await act(async () => { bitir(yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false })); });
    await bosalt();
    expect(u.queryByText(T("ai.fgs.analiziBaslat"))).toBeNull();
  });

  it("başarısız olunca 'Değerlendir' görünür ve AYNI görüntüyle yeniden dener", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ detail: "Fotoğrafta kedi yüzü bulunamadı." }, 422);
    const u = ciz();
    await bosalt();
    await galeridenSec(u);
    expect(postlar("/ai/vision/landmark")).toHaveLength(1);
    saatiIlerlet();
    fireEvent.press(u.getByText(T("ai.fgs.analiziBaslat")));
    await bosalt();
    const p = postlar("/ai/vision/landmark");
    expect(p).toHaveLength(2);
    expect(parcalar(p[1].init.body)).toEqual([["image_base64", KUCUK.base64]]);
  });

  it("KRİTİK (INC-B-2): yarıda kalan çekim geri alınınca fotoğraf gelir ama istek kendiliğinden GİTMEZ; düğmeyle başlar", async () => {
    mockYanitlar["/ai/vision/landmark"] = () => yanit({ status: "success", fgs_total: 0, detected: true, nokta_gorunurlugu_dogrulanmadi: false });
    const ilkOs = Platform.OS;
    (Platform as { OS: string }).OS = "android";
    try {
      await AsyncStorage.setItem(YARIM_SECIM_ANAHTARI, JSON.stringify({ modul: "pet_owner", hayvan: `ux052-${mockHastaNo}`, zaman: Date.now() - 1000 }));
      (ImagePicker.getPendingResultAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///yarim.jpg" }] });
      (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(KUCUK);
      const u = ciz();
      await bosalt(14);
      expect(u.queryByText(T("ai.gorsel.yarimCekimGeriAlindi"))).not.toBeNull();
      expect(postlar("/ai/vision/landmark")).toHaveLength(0);
      saatiIlerlet();
      fireEvent.press(u.getByText(T("ai.fgs.analiziBaslat")));
      await bosalt();
      const p = postlar("/ai/vision/landmark");
      expect(p).toHaveLength(1);
      expect(parcalar(p[0].init.body)).toEqual([["image_base64", KUCUK.base64]]);
    } finally {
      (Platform as { OS: string }).OS = ilkOs;
    }
  });

  it("KARŞIT: seçim iptal edilirse istek GİTMEZ, ilk ekran aynen", async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: [] });
    const u = ciz();
    await bosalt();
    fireEvent.press(u.getByTestId("pet-galeri"));
    await bosalt();
    expect(postlar("/ai/vision/landmark")).toHaveLength(0);
    expect(u.queryByTestId("pet-kamera")).not.toBeNull();
  });
});
