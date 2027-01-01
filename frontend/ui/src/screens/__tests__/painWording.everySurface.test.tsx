// Author: mertaygn, cglrgrkn
/**
 * H4-D.3 — örtülü kulak / göz puanı düşürür. Yüzün göründüğü doğrulanmadıysa hiçbir yüzey kesin "ağrı yok" demez: sonuç kartı, Kedim'in "son
 * analiz"i, geçmiş satırı ile ayrıntısı, son analizler ve hasta sayfası TEK kaydı okur.
 * GERÇEK: ekranlar ve bileşenler. SAHTE: ağ sınırı, oturum / profil girdileri, kamera ve ses.
 */
const mockApiGet = jest.fn();
let mockMode = "veterinarian";
let mockPatient = { id: "h1", name: "Boncuk" };
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), aiHataMesaji: jest.fn(() => "hata"), AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api" } }));
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children?: unknown }) => children }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner", isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const op = { operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false };
  return { useOperator: () => op, useOperatorOptional: () => op };
});
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
jest.mock("@/context/AppNavContext", () => {
  const nav = { get selectedPatient() { return mockPatient; }, navigateTo: jest.fn(), setSelectedPatient: jest.fn() };
  return { useAppNav: () => nav };
});
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }), RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" }, launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///kedi.jpg" }] })),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "QUJD" })) }));

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { PatientAnalysesPanel, RecentAnalysesList } from "@/components/ai/RecentAnalyses";
import { AnalysisDetail } from "@/components/domain/AnalysisDetail";
import { AnalysisHistoryRow } from "@/components/domain/AnalysisHistoryRow";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { PatientScreen } from "@/screens/PatientScreen";
import type { AnalysisRecord } from "@/utils/analysisRecord";
import { certainClaims, OLDER, UNVERIFIED, VERIFIED } from "@/utils/__tests__/unverifiedRecord";
import { HASTA } from "./patientScreenRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
type Drawn = null | string | Drawn[] | { props: Record<string, unknown>; children: Drawn[] | null };
/** Ekranda yazan ve ekran okuyucunun okuduğu her şey. */
const readable = (n: Drawn): string => {
  if (n === null) return "";
  if (typeof n === "string") return n;
  if (Array.isArray(n)) return n.map(readable).join(" ");
  return [n.props.accessibilityLabel, n.props.accessibilityHint, readable(n.children)].filter(Boolean).join(" ");
};
const text = () => readable(screen.toJSON() as Drawn);
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => {}); };

function network(record: AnalysisRecord) {
  mockApiGet.mockReset().mockImplementation(async (path: string) =>
    path.startsWith("/ai/log") ? { status: "success", data: [record] } : path === "/patients" ? { status: "success", data: [HASTA("h1", "Boncuk")] } : null);
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, json: async () => ({ status: "success", ...(record.result_detail as object) }) }));
}
const detail = (record: AnalysisRecord) => (
  <AnalysisDetail record={record} identity="a@x.com" operator="" menu={false} deleting={false} onDelete={jest.fn()} onShare={jest.fn()} saved={false} reviewing={false}
    onReview={jest.fn(async () => true)} onDraft={jest.fn()} earlierErrorText={() => ""} onRetryEarlier={jest.fn()} />
);
const row = (record: AnalysisRecord, owner: boolean) => (
  <AnalysisHistoryRow record={record} owner={owner} deleting={false} onPress={jest.fn()} onPdf={jest.fn()} onDelete={jest.fn()} />
);
let hubNo = 0;
async function hub(mode: string, record: AnalysisRecord) {
  mockMode = mode;
  mockPatient = { id: `hub${++hubNo}`, name: "Boncuk" }; // son sonuç hasta başına bellekte kalır: her test kendi hastasıyla
  network({ ...record, patient_uuid: mockPatient.id });
  render(<AiHubScreen />);
  await settle();
}

/** Yüzeyin adı → [çizen, sonucun yazdığı yerde beklenen söz]. */
const UNSAID = () => T("ai.fgs.agriYokDogrulanmadi");
const SHORT = () => T("ai.sonucOzeti.agriYokDogrulanmadi", { s: "1" });
const SURFACES: Record<string, [(r: AnalysisRecord) => Promise<void>, () => string]> = {
  "Kedim'de son analiz": [(r) => hub("pet_owner", r), UNSAID],
  "hayvan sahibinin geçmiş satırı": [async (r) => { render(row(r, true)); }, UNSAID],
  "hayvan sahibinin ayrıntısı": [async (r) => { mockMode = "pet_owner"; render(detail(r)); }, UNSAID],
  "hekimin geçmiş satırı": [async (r) => { render(row(r, false)); }, SHORT],
  "hekimin ayrıntısı, ölçülen değerler açık": [async (r) => {
    mockMode = "veterinarian";
    render(detail(r));
    const values = screen.queryByTestId("ai-olcumler-7");
    if (values) fireEvent.press(values);
  }, UNSAID],
  "modülün yanındaki son analiz": [async (r) => { render(<PatientAnalysesPanel title="x" records={[r]} lookup={() => undefined} />); }, SHORT],
  "araştırmanın son analizleri": [async (r) => { render(<RecentAnalysesList title="x" allLabel="y" onAll={jest.fn()} records={[r]} lookup={() => undefined} />); }, SHORT],
  "hekimin hasta sayfası": [(r) => patientPage("veterinarian", r), SHORT],
  "hayvan sahibinin hayvan sayfası": [(r) => patientPage("pet_owner", r), UNSAID],
};
async function patientPage(mode: string, record: AnalysisRecord) {
  mockMode = mode;
  network(record);
  render(<PatientScreen />);
  await settle();
  await act(async () => { fireEvent.press(screen.getByTestId("hasta-kart-h1")); });
  await settle();
  expect(screen.queryByTestId("hasta-sayfasi-son-analiz") !== null).toBe(true);
}

describe.each(Object.keys(SURFACES))("%s", (name) => {
  const [draw, expected] = SURFACES[name];

  it.each([["doğrulanmadı", UNVERIFIED], ["alan yok", OLDER[0]], ["ayrıntı yok", OLDER[1]]])("KRİTİK: yüz %s → kesin 'ağrı yok' yok, görülmediği yazar", async (_ad, record) => {
    await draw(record);
    expect({ claims: certainClaims(text()), said: text().includes(expected()) }).toEqual({ claims: [], said: true });
  });

  it("KARŞIT: yüz doğrulandıysa söz kesin kalır", async () => {
    await draw(VERIFIED);
    expect({ claims: certainClaims(text()).length > 0, unsaid: text().includes(expected()) }).toEqual({ claims: true, unsaid: false });
  });
});

describe("yeni sonucun kartı", () => {
  async function analyse(mode: string, record: AnalysisRecord) {
    await hub(mode, record);
    mockApiGet.mockResolvedValue(null); // kartın yanında eski kayıt durmasın
    if (mode !== "pet_owner") await act(async () => { fireEvent.press(screen.getAllByLabelText(T("ai.modul.yuzAgrisi.ad"))[0]); });
    const again = screen.queryAllByText(T("ai.hayvanSahibi.yeniFotograf"));
    if (again.length > 0) await act(async () => { fireEvent.press(again[0]); }); // önceki sonuç bellekten döndü
    await act(async () => { fireEvent.press(screen.getAllByText(T("ai.ortak.galeridenSec"))[0]); });
    await settle();
    if (mode !== "pet_owner") await act(async () => { fireEvent.press(screen.getByText(T("ai.fgs.analiziBaslat"))); });
    await settle();
  }
  it.each(["pet_owner", "veterinarian"])("KRİTİK (%s): doğrulanmadı / alan yok → kesin söz yok, uyarı var; doğrulandı → kesin söz", async (mode) => {
    const seen: unknown[] = [];
    for (const record of [UNVERIFIED, OLDER[0], VERIFIED]) {
      await analyse(mode, record);
      seen.push([certainClaims(text()).length > 0, text().includes(UNSAID())]);
      screen.unmount();
    }
    expect(seen).toEqual([[false, true], [false, true], [true, false]]);
  });
});
