// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A2 — gösterim kipinde seans başlar başlamaz üst çubuk ve kart "KALAN 00:00 · %100" yazıyordu: örnek `/session/active` yanıtında kalan
 * süre yoktu, ekran onu süresiz seans diye okudu. GERÇEK: gösterim deposu + apiClient geçidi + seansın saati (`sessionClock`). Sahte: saat.
 * Alan listesinin sunucuyla eşliği: `backend/server/tests/test_tour_active_session_fields.py`.
 */
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
import { apiGet, apiPost } from "@/services/apiClient";
import { recordSession, sessionReading, watchSession, type SessionActiveResponse } from "@/services/sessionReading";
import { TANITIM_SEANS_KIMLIGI, tanitimDeposu, tanitimSaatiniKur } from "@/tutorial/tourCard";
import type { DashboardSnapshot } from "@/types/domain";
import { sessionClock } from "@/utils/sessionClock";

const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const EMPTY = { coils: [], activeTreatment: { isActive: false }, patient: {} } as unknown as DashboardSnapshot;
const START = 1_000_000_000;
let now = START;
const active = () => apiGet<SessionActiveResponse & Record<string, unknown>>("/session/active", {});

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  now = START;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  tanitimSaatiniKur(() => now);
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.ac(null, DIL);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => tanitimSaatiniKur(null));

it("KRİTİK: başladıktan 5 sn sonra kalan süre doğru; okuma ve seansın saati aynı sayıyı verir", async () => {
  await apiPost("/session/start", { patient_name: "Pamuk", mode: "Manuel", frequency: 15, duration_minutes: 20, coil_ids: [1, 2] }, null);
  now += 5000;
  const reply = await active();
  expect(reply).toMatchObject({ is_active: true, elapsed_sec: 5, remaining_sec: 1195, remaining_min: 19, sure_isliyor: true });
  const off = watchSession(jest.fn());
  recordSession(reply);
  expect(sessionReading()).toMatchObject({ elapsedSec: 5, remainingSec: 1195 });
  const session = tanitimDeposu.anlikGoruntu(EMPTY).activeTreatment;
  const clock = { elapsedSec: 5, remainingSec: 1195, ticking: true };
  expect([sessionClock(session, sessionReading(), now / 1000), sessionClock(session, null, now / 1000)]).toEqual([clock, clock]);
  off();
});

it("yanıt sunucu gibi, başlatma isteğinde geleni geri verir; bobinler sürülüyor yazar", async () => {
  await apiPost("/session/start", {
    patient_id: "p1", patient_name: "Pamuk", operator_name: "a@x.com", mode: "Manuel", target_condition: "Kırık", baslatma_turu: "toplu",
    frequency: 15, duty: 40, intensity: 2, phase: 0, duration_minutes: 10, coil_ids: [2, 3], profil: "veterinarian",
  }, null);
  expect(await active()).toEqual({
    is_active: true, tur: "manuel", mode: "Manuel", target_condition: "Kırık", baslatma_turu: "toplu", frequency: 15, duty: 40, intensity: 2, phase: 0,
    coil_ids: [2, 3], duration_minutes: 10, elapsed_sec: 0, remaining_sec: 600, remaining_min: 10, sure_isliyor: true, start_time: START / 1000,
    started_epoch: START / 1000, db_session_id: TANITIM_SEANS_KIMLIGI, patient_id: "p1", patient_name: "Pamuk", operator_name: "a@x.com", profil: "veterinarian",
    hardware_running: true, running_coil_ids: [2, 3],
  });
  await apiPost("/session/stop", {}, null);
  await apiPost("/session/start", { duration_minutes: 1 }, null); // hedefi ve başlatma türü verilmeyen istek: sunucudaki gibi boş metin
  expect(await active()).toMatchObject({ target_condition: "", baslatma_turu: "", running_coil_ids: [1, 2, 3, 4, 5, 6, 7] });
});

it("seans yokken ve süre dolunca bobin sürülmüyor yazar (kurulum engeli `hardware_running`i okur)", async () => {
  const idle = { is_active: false, hardware_running: false, running_coil_ids: [] };
  expect(await active()).toEqual(idle);
  await apiPost("/session/start", { duration_minutes: 1 }, null);
  now += 60_000;
  expect(await active()).toEqual(idle);
});

/** Sözleşme (koordinatör, 29-12): sunucu süresi dolan seansı aynı yanıtta `is_active: false` yapar; "etkin + kalan 0" yalnız süresiz seanstır. */
it("SÖZLEŞME: etkin + kalan 0 → süresiz (kalan yok); is_active false → okuma yok", () => {
  const off = watchSession(jest.fn());
  recordSession({ is_active: true, elapsed_sec: 5, remaining_sec: 0 });
  expect(sessionReading()).toMatchObject({ elapsedSec: 5, remainingSec: null });
  recordSession({ is_active: false, elapsed_sec: 60, remaining_sec: 0 });
  expect(sessionReading()).toBeNull();
  off();
});
