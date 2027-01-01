// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 YE-7 — kamera açılamayınca (izin kapalı ya da başka program kullanıyor) ekran kara kalıyor, üstünde «KAMERA AKTİF», altında «Son kare analiz
 * edilemedi: Ağ veya sunucu hatası» yazıyordu; kişi internetini suçluyordu. Neden ayrı ayrı yazar, kare istenmez, «Tekrar Dene» kamerayı yeniden açar.
 * GERÇEK: AiHubScreen, VisionModule, CatOrganModule, EmCanliKutusu. SAHTE: ağ, kamera (`onMountError`: tarayıcının `getUserMedia` hatası), bağlamlar.
 */
let mockError: { name?: string } | null = null;
let mockMounts = 0;
let mockMode = "veterinarian";
const mockShot = jest.fn(async () => { if (mockError) throw new Error("no stream"); return { uri: "file:///kare.jpg" }; });
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: () => "Ağ veya sunucu hatası.",
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => {
  const fn = jest.fn();
  return { useToast: () => ({ showToast: fn }), __toast: fn };
});
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => null }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: true }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false, aiVisionData: null }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
// Kamera: kare yakalama yüzeyi (ref) — gerçek cihaz yok.
jest.mock("expo-camera", () => {
  const R = require("react");
  const CameraView = R.forwardRef((p: { onMountError: (e: unknown) => void }, ref: unknown) => {
    R.useImperativeHandle(ref, () => ({ takePictureAsync: mockShot }));
    R.useEffect(() => { mockMounts += 1; if (mockError) p.onMountError(mockError); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  });
  return { CameraView, useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///kedi.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "QUJD" })),
}));

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen } from "@/screens/AiHubScreen";

type Yanit = { ok: boolean; status: number; body: unknown };
let kuyruk: Yanit[];
let fetchMock: jest.Mock;

function yanit(body: unknown, status = 200): Yanit {
  return { ok: status >= 200 && status < 300, status, body };
}

beforeEach(() => {
  jest.useFakeTimers();
  kuyruk = [];
  fetchMock = jest.fn(async () => {
    const y = kuyruk.length > 1 ? kuyruk.shift()! : kuyruk[0];
    return { ok: y.ok, status: y.status, json: async () => y.body };
  });
  (global as any).fetch = fetchMock;
});
afterEach(() => {
  jest.useRealTimers();
});

async function ilerle(ms: number) {
  await act(async () => { jest.advanceTimersByTime(ms); });
  for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve(); });
}

async function canliAc(modul: RegExp) {
  const u = render(<AiHubScreen />);
  // UX-027: segmentasyon "Gelişmiş" altında katlı — kart yoksa önce bölümü aç.
  if (u.queryAllByLabelText(modul).length === 0) fireEvent.press(u.getByTestId("gelismis-moduller"));
  fireEvent.press(u.getAllByLabelText(modul)[0]);
  await act(async () => { fireEvent.press(u.getByRole("button", { name: "Canlı Kamera" })); });
  return u;
}


const T = (k: string) => i18n.t(k as never) as unknown as string;
const shown = (u: ReturnType<typeof render>) => u.queryByTestId("kamera-acilamadi") !== null;
beforeEach(() => { mockError = null; mockMounts = 0; mockShot.mockClear(); mockMode = "veterinarian"; kuyruk = [yanit({ status: "success", cat_count: 1, image_base64: "SEG" })]; });
afterEach(() => jest.restoreAllMocks());

it.each([
  ["NotAllowedError", "izin", "Kamera izni kapalı."],
  ["NotReadableError", "mesgul", "Kamerayı başka bir program kullanıyor olabilir."],
  ["NotFoundError", "yok", "Kamera bulunamadı."],
])("KRİTİK (bilgisayar): %s → kendi nedeni yazar; «KAMERA AKTİF» ve «ağ hatası» yok, kare istenmez", async (name, key, starts) => {
  jest.replaceProperty(Platform, "OS", "web");
  mockError = { name };
  const u = await canliAc(/^Segmentasyon/);
  await ilerle(3300);
  expect(T(`ai.canli.kameraAcilamadi.${key}`)).toMatch(new RegExp(`^${starts}`));
  expect(u.getByText(T(`ai.canli.kameraAcilamadi.${key}`))).toBeTruthy();
  expect([u.queryByText(T("ai.canli.kameraAktif")), u.queryByTestId("canli-durum")]).toEqual([null, null]);
  expect([mockShot.mock.calls.length, fetchMock.mock.calls.length]).toEqual([0, 0]);
});

it("KRİTİK SIRA: izin verilip «Tekrar Dene»ye basılınca kamera yeniden açılır, analiz başlar", async () => {
  mockError = { name: "NotAllowedError" };
  const u = await canliAc(/^Segmentasyon/);
  await ilerle(1100);
  expect([shown(u), mockMounts]).toEqual([true, 1]);
  expect(u.getByText(T("ai.canli.kameraAcilamadi.telefon"))).toBeTruthy(); // telefonda Windows ayarı söylenmez
  mockError = null;
  await act(async () => { fireEvent.press(u.getByTestId("kamera-tekrar")); });
  await ilerle(2200);
  expect([shown(u), mockMounts, u.queryByText(T("ai.canli.kameraAktif")) !== null]).toEqual([false, 2, true]);
  expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
});

it("KRİTİK: organ bulma ve petri / fantom canlısı da aynı nedeni yazar; canlı kapatılıp açılınca eski neden kalmaz", async () => {
  mockError = { name: "NotReadableError" };
  const organ = await canliAc(/^Kedi Organ/);
  await ilerle(1100);
  expect([shown(organ), organ.queryByTestId("canli-durum")]).toEqual([true, null]);
  organ.unmount();
  mockMode = "researcher";
  const petri = await canliAc(/^Petri Kuyu/);
  await ilerle(1100);
  expect([shown(petri), petri.queryByTestId("canli-durum"), petri.queryByText(T("ai.canli.kameraAktif"))]).toEqual([true, null, null]);
  await act(async () => { fireEvent.press(petri.getByText(T("ai.gorsel.canliyiDurdur"))); });
  mockError = null;
  await act(async () => { fireEvent.press(petri.getByText(T("ai.gorsel.canliKamera"))); });
  expect(shown(petri)).toBe(false);
});

it("KRİTİK: petri / fantom canlısında «Tekrar Dene» kamerayı yeniden açar", async () => {
  mockError = { name: "NotReadableError" };
  mockMode = "researcher";
  const u = await canliAc(/^Petri Kuyu/);
  await ilerle(1100);
  expect([shown(u), mockMounts]).toEqual([true, 1]);
  mockError = null;
  await act(async () => { fireEvent.press(u.getByTestId("kamera-tekrar")); });
  expect([shown(u), mockMounts]).toEqual([false, 2]);
});
