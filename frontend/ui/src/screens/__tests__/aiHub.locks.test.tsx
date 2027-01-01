// Author: mertaygn, cglrgrkn
/**
 * Yapay Zekâ sayfasının kilitleri (2.4.5 · Y839). Kapalı modülün kartı gri + kilitli durur ve açılmaz; yalnız kendisi kapalı analiz salt okunur
 * açılır; analiz başlatamayan rolde bütün analizler salt okunurdur. Hiçbir modülde kilitliyken istek GİTMEZ; süren canlı görüntü durdurulur.
 * GERÇEK: AiHubScreen (+ modülleri), `useLock`, apiClient. SAHTE: fetch, kamera, dosya seçici, bağlamlar.
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
let mockPatient = 61000;
const mockGo = jest.fn();
const mockShow = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockShow }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => null }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: true, tier: "pro" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockGo, setAiProModeli: () => undefined, selectedPatient: { id: `lk-${mockPatient}`, name: `Tekir-${mockPatient}` } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionFresh: false, aiVisionData: null }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-camera", () => {
  const R = jest.requireActual("react");
  const CameraView = R.forwardRef((_p: unknown, ref: unknown) => { R.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ uri: "file:///kare.jpg" }) })); return null; });
  return { CameraView, useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))] };
});
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }), RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///kedi.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "QUJD" })) }));

import React from "react";
import { act, fireEvent, render, within, type RenderResult } from "@testing-library/react-native";
import i18n from "i18next";
import { launchImageLibraryAsync } from "expo-image-picker";
import { give, Rights } from "@/context/__tests__/accessRig";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { onRefusal } from "@/services/accessInfo";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";
import { openCameraMenu } from "./aiHubNavigation";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const NONE = lockOf("module_not_licensed", "clinic_not_licensed");
const PART = lockOf("part_not_licensed", "clinic_not_licensed");
const THERMAL = T("ai.modul.termal.ad");
const SYMPTOM = T("ai.modul.hastalik.ad");
const toast = jest.fn();
let requests: string[];
let reply: (path: string) => [number, unknown];
beforeEach(() => {
  jest.useFakeTimers();
  mockPatient += 1; mockMode = "veterinarian"; requests = []; reply = () => [200, {}];
  jest.clearAllMocks(); setToastHandler(toast);
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: unknown, init: { method?: string } = {}) => {
    const path = String(url).replace(/^[a-z]+:\/\/[^/]+\/api/i, "");
    if ((init.method || "GET") === "POST") requests.push(path);
    const [status, body] = reply(path);
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => "application/json" } };
  });
});
afterEach(() => { setToastHandler(null); jest.useRealTimers(); });

const flush = async (n = 20) => { for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); }); };
const draw = async () => { const u = render(<Rights><AiHubScreen /></Rights>); await flush(5); return u; };
const press = async (u: RenderResult, label: string | RegExp) => {
  if (String(label).startsWith(T("ai.gorsel.canliKamera"))) openCameraMenu(u);
  await act(async () => { fireEvent.press((u.queryAllByLabelText(label)[0] ?? u.getByLabelText(new RegExp(`^${label}\\. `)))); });
  await flush();
};
const open = async (u: RenderResult, label: string) => {
  if (u.queryAllByLabelText(label).length === 0) await press(u, T("ai.hub.gelismis"));
  await press(u, label);
};
const readOnly = (u: RenderResult) => u.queryByTestId("analiz-salt-okunur") !== null;
const lockedButtons = (u: RenderResult) => u.queryAllByRole("button").filter((b: { props: { accessibilityLabel?: string } }) => /, kilitli$/.test(b.props.accessibilityLabel ?? ""));

it("KRİTİK (geç gelen bilgi): modülü kapanan kart kilitlenir, basınca açılmaz ve neden söylenir; öteki modül açılır; hak gelince açılır", async () => {
  const u = await draw();
  give({ locks: { "klinik-goruntu": NONE } });
  await press(u, `${THERMAL}, kilitli`);
  expect(!!u.queryByTestId("modul-geri")).toBe(false);
  expect(toast).toHaveBeenCalledWith("Klinik görüntüleme kliniğinizde yok. Klinik yöneticinizle görüşün.", "info");
  expect(!!u.queryByLabelText(SYMPTOM)).toBe(true);
  give(null);
  await press(u, THERMAL);
  expect([u.queryByTestId("modul-geri") !== null, readOnly(u)]).toEqual([true, false]);
});

it("KRİTİK: yalnız kendisi kapalı analiz salt okunur açılır: neden üstte, görüntü seçilir ama değerlendirme gitmez", async () => {
  const u = await draw();
  give({ partLocks: { thermal: PART } });
  await press(u, `${THERMAL}, kilitli`);
  expect([readOnly(u), toast.mock.calls.length]).toEqual([true, 0]);
  await press(u, T("ai.ortak.galeridenSec"));
  expect(launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  await press(u, `${THERMAL} — ${T("ai.fgs.analiziBaslat")}, kilitli`);
  expect(requests).toEqual([]);
  expect(toast).toHaveBeenCalledTimes(1);
  give({});
  await press(u, `${THERMAL} — ${T("ai.fgs.analiziBaslat")}`);
  expect(requests).toContain("/ai/vision/thermal");
});

type Mode = "veterinarian" | "researcher";
const MODULES: [Mode, string][] = [
  ...["yuzAgrisi", "hastalik", "termal", "retikulosit", "kediSesi", "kediOrgan", "segmentasyon"].map((k): [Mode, string] => ["veterinarian", k]),
  ...["petriKuyu", "fantomTumor", "bobrekCt", "bobrekPatoloji", "bobrekRna", "bobrekHastaligi", "yaraKapanma"].map((k): [Mode, string] => ["researcher", k]),
];
it.each(MODULES)("KRİTİK (%s · %s): analiz başlatamayan rolde ekran salt okunur, hiçbir kilitli düğme istek göndermez", async (mode, key) => {
  mockMode = mode;
  const u = await draw();
  give({ role: "technician" });
  const name = T(`ai.modul.${key}.ad`);
  await open(u, name); // rol kilidi kartta değil ekranın içinde yazar: eski sonuçlar herkese açık
  expect(readOnly(u)).toBe(true);
  const buttons = lockedButtons(u);
  expect(buttons.some((b: { props: { accessibilityLabel: string } }) => b.props.accessibilityLabel.startsWith(`${name} — `))).toBe(true);
  for (const b of buttons) { await act(async () => { fireEvent.press(b); }); await flush(3); }
  expect([requests, toast.mock.calls.length]).toEqual([[], buttons.length]);
  if (["yuzAgrisi", "termal", "kediOrgan", "segmentasyon", "petriKuyu", "fantomTumor"].includes(key)) {
    openCameraMenu(u); // petri / fantomda menü satırı; adının ardından ne yaptığı okunur
    expect(!!u.queryByLabelText(new RegExp(`^${T("ai.gorsel.canliKamera")}, kilitli(\\. |$)`))).toBe(true);
  }
  give({ role: "researcher" });
  expect([readOnly(u), lockedButtons(u).length]).toEqual([false, 0]);
});

it.each([["segmentasyon", "/ai/vision/segmentation"], ["kediOrgan", "/ai/vision/cat-organ"]])("KRİTİK (%s): süren canlı görüntü kilit gelince de durdurulur; durunca yeniden başlatılamaz", async (key) => {
  const u = await draw();
  await open(u, T(`ai.modul.${key}.ad`));
  await press(u, T("ai.gorsel.canliKamera"));
  give({ role: "technician" });
  await press(u, T("ai.gorsel.canliyiDurdur"));
  expect(toast).not.toHaveBeenCalled();
  await press(u, `${T("ai.gorsel.canliKamera")}, kilitli`);
  expect([toast.mock.calls.length, !!u.queryByLabelText(T("ai.gorsel.canliyiDurdur"))]).toEqual([1, false]);
});

it.each<[string, Mode, string, string]>([
  ["segmentasyon", "veterinarian", "/ai/vision/segmentation", "klinik-goruntu"], ["kediOrgan", "veterinarian", "/ai/vision/cat_organ", "klinik-goruntu"], ["petriKuyu", "researcher", "/ai/vision/em_petri", "petri-fantom"],
])("KRİTİK (%s): canlı kareye erişim reddi gelirse döngü durur, neden BİR kez söylenir, yeni kare gitmez", async (key, mode, path, module) => {
  mockMode = mode;
  reply = (p) => (p === path ? [402, { detail: { code: "module_not_licensed", reason: "clinic_not_licensed", module } }] : [200, {}]);
  const heard = jest.fn();
  const stop = onRefusal(heard);
  const u = await draw();
  await open(u, T(`ai.modul.${key}.ad`));
  await press(u, T("ai.gorsel.canliKamera"));
  for (let i = 0; i < 4; i++) { await act(async () => { jest.advanceTimersByTime(1100); }); await flush(); }
  expect(requests).toEqual([path]);
  expect([...toast.mock.calls, ...mockShow.mock.calls].map((c) => c[0])).toEqual([expect.stringMatching(/kliniğinizde yok/)]);
  expect(!!u.queryByLabelText(T("ai.gorsel.canliyiDurdur"))).toBe(false);
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
});

it("KARŞIT: canlı karede başka ret (422) döngüyü durdurmaz", async () => {
  reply = (p) => (p === "/ai/vision/segmentation" ? [422, { detail: "Görüntü çok karanlık." }] : [200, {}]);
  const u = await draw();
  await open(u, T("ai.modul.segmentasyon.ad"));
  await press(u, T("ai.gorsel.canliKamera"));
  for (let i = 0; i < 3; i++) { await act(async () => { jest.advanceTimersByTime(1100); }); await flush(); }
  expect(requests.length).toBeGreaterThan(1);
  expect(u.getByLabelText(T("ai.gorsel.canliyiDurdur"))).toBeTruthy();
});

it("KRİTİK: sunucunun erişim reddi hata kutusunda kilitli düğmenin cümlesiyle yazar; genel öneri eklenmez", async () => {
  reply = (p) => (p === "/ai/vision/thermal" ? [403, { detail: { code: "forbidden", permission: "analysis.run", message: "sunucunun kısa metni" } }] : [200, {}]);
  const u = await draw();
  await press(u, THERMAL);
  await press(u, T("ai.ortak.galeridenSec"));
  await press(u, `${THERMAL} — ${T("ai.fgs.analiziBaslat")}`);
  const box = within(u.getByTestId("analiz-hata-kutusu"));
  expect(box.getByText("Klinikteki rolünüz bu işlemi kapsamıyor. Gerekiyorsa klinik yöneticinizden rolünüzü değiştirmesini isteyin.")).toBeTruthy();
  expect(!!box.queryByText(T("ai.hataKutusu.neYapmali"))).toBe(false);
});

it("başarısız analizin [Tekrar dene] düğmesi de kilitlenir; hata kutusu kapatılabilir", async () => {
  reply = (path) => (path === "/ai/vision/thermal" ? [500, { detail: "Model yüklenemedi." }] : [200, {}]);
  const u = await draw();
  await press(u, THERMAL);
  await press(u, T("ai.ortak.galeridenSec"));
  await press(u, `${THERMAL} — ${T("ai.fgs.analiziBaslat")}`);
  const sent = requests.length;
  give({ role: "technician" });
  await press(u, `${T("ai.hataKutusu.tekrarDene")}, kilitli`);
  expect([requests.length, toast.mock.calls.length]).toEqual([sent, 1]);
  await press(u, T("ai.izin.kapat"));
  expect(!!u.queryByTestId("analiz-hata-kutusu")).toBe(false);
});

it("yara modeli kilitliyken ısıtılmaz; hak gelince bir kez istenir", async () => {
  mockMode = "researcher";
  const u = await draw();
  give({ partLocks: { cell_scratch: PART } });
  await press(u, `${T("ai.modul.yaraKapanma.ad")}, kilitli`);
  expect(requests).toEqual([]);
  give({});
  await flush();
  expect(requests).toEqual(["/ai/vision/scratch/isit"]);
});

it("petri sonucundan AI Pro'ya giden düğme AI Pro hedefinin kilidini söyler; analizin kendisi açık kalır", async () => {
  mockMode = "researcher";
  reply = (path) => (path === "/ai/vision/em_petri"
    ? [200, { status: "success", success: true, method: "plate_grid", mm_per_px: 0.118, n_wells: 1, n_cancer: 0, n_healthy: 1, image_base64: "QUJD", plausibility: { kip: "plaka" },
      wells: [{ well_id: "K1", label: "healthy", organ_id: 0, centroid_cabin_mm: [1, 2, 3], area_mm2: 150 }], pemf_kapisi: { surulebilir: false, nedenler: [], eylem: "", mesajlar: [], varsayimlar: [] } }]
    : [200, {}]);
  const u = await draw();
  give({ partLocks: { aipro_petri: PART } });
  await press(u, T("ai.modul.petriKuyu.ad"));
  expect(readOnly(u)).toBe(false);
  await press(u, T("ai.ortak.galeridenSec"));
  await press(u, `${T("ai.modul.petriKuyu.ad")} — ${T("ai.fgs.analiziBaslat")}`);
  const label = T("ai.kopru.etiket", { hedef: T("ai.kopru.hedefPetri") });
  await press(u, `${label}, kilitli`);
  expect(toast).toHaveBeenCalledWith("AI Pro (petri) kliniğinizde yok. Klinik yöneticinizle görüşün.", "info");
  expect(mockGo).not.toHaveBeenCalled();
  give({});
  await press(u, label);
  expect(mockGo).toHaveBeenCalledWith("control");
});

it("KRİTİK (ev sahibi): kapalı soru açılır, nedeni üstte yazar; seçim değerlendirmenin kendisi olduğu için iki düğme de kilitlidir", async () => {
  mockMode = "pet_owner";
  const u = await draw();
  expect(u.getByTestId("pet-galeri").props.accessibilityLabel).not.toMatch(/kilitli/);
  for (const [part, id] of [["landmark", "yuz"], ["cat_sound", "ses"], ["disease", "belirti"]]) {
    give({ partLocks: { [part]: PART } });
    expect(["yuz", "ses", "belirti"].filter((k) => /kilitli/.test(u.getByTestId(`pet-${k}-baslik`).props.accessibilityLabel))).toEqual([id]);
  }
  give({ partLocks: { landmark: PART, cat_sound: PART } });
  expect(readOnly(u)).toBe(true);
  for (const id of ["pet-kamera", "pet-galeri"]) { await act(async () => { fireEvent.press(u.getByTestId(id)); }); await flush(3); }
  expect([launchImageLibraryAsync as jest.Mock].map((f) => f.mock.calls.length).concat(toast.mock.calls.length)).toEqual([0, 2]);
  await press(u, /, kilitli$/);
  await act(async () => { fireEvent.press(u.getByTestId("pet-ses-baslik")); });
  await flush();
  expect([u.queryByTestId("pet-bolum-ses") !== null, readOnly(u)]).toEqual([true, true]);
  await act(async () => { fireEvent.press(u.getByTestId("pet-belirti-baslik")); });
  await flush();
  expect([u.getByTestId("pet-belirti-baslik").props.accessibilityLabel, readOnly(u)]).toEqual([T("ai.tanitim.belirti.baslik"), false]);
});
