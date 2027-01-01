// Author: mertaygn, cglrgrkn
/**
 * Rol düğmeleri (2.4.5 · Y839): hasta ekleme / düzenleme `patient.write`, silme `record.delete`, bobin başlatma `session.start` ister. Rolü
 * yetmeyen kişide düğme gizlenmez; gri + kilit durur, basınca hangi rollere açık olduğunu söyler. Hak bilgisi yokken ve yetki varken bugünkü gibi.
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

const mockPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => ({ data: [], total: 0 })), apiPost: (...a: unknown[]) => mockPost(...a), platformAlert: jest.fn() }));
const mockNav = { selectedPatient: null, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, wsConnected: true, donanimBelirsiz: false }),
}));
jest.mock("@/services/modules", () => ({ useModulSuruyor: () => false }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
let mockPhone = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockPhone ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));

import { AnalysisHistoryRow } from "@/components/domain/AnalysisHistoryRow";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { HistorySaveToggle } from "@/components/domain/HistorySaveToggle";
import { KarsilamaKarti, SonHastalarKarti } from "@/components/domain/HomeCards";
import { PatientForm } from "@/components/domain/PatientForm";
import { OrnekSecici, PatientGate } from "@/components/domain/PatientGate";
import { PatientPage } from "@/components/domain/PatientPage";
import { QuickPatient } from "@/components/domain/QuickPatient";
import { SessionHistoryRow } from "@/components/domain/SessionHistoryRow";
import { give, Rights } from "@/context/__tests__/accessRig";
import { kaydiBagla } from "@/services/analysisRecord";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";
import { anyCoil } from "./coilLabel";

const roles = (list: string) => `Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: ${list}.`;
const WRITE = roles("Klinik yöneticisi, Veteriner, Araştırmacı");
const DELETE = roles("Klinik yöneticisi, Veteriner");
const work = jest.fn();
const noop = () => undefined;
const toast = jest.fn();
beforeEach(() => { mockPhone = false; jest.clearAllMocks(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));

const draw = async (child: React.ReactNode) => { const u = render(<Rights>{child}</Rights>); await act(async () => {}); return u; };
const press = async (id: string) => { await act(async () => { fireEvent.press(screen.getByTestId(id)); }); };
const locked = (id: string) => /, kilitli$/.test(screen.getByTestId(id).props.accessibilityLabel);

const form = (
  <PatientForm title="Yeni" fields={[{ ad: "name", etiket: "Ad", yer: "örn. Mia" }]} values={{ name: "Mia", species: "", breed: "", age: "", weight: "", owner: "", vet_contact: "", owner_email: "" }}
    errors={{}} onChange={noop} ageUnit="yil" onAgeUnit={noop} otherOpen={null} onOther={noop} inputs={{ current: {} }} saving={false} submitLabel="Kaydet" onSubmit={work} onCancel={noop} />
);
const page = (
  <PatientPage id="h1" ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }} onDuzenle={work} onSil={work} onClose={noop} />
);

describe.each<[string, React.ReactElement, string, string, () => number]>([
  ["hasta sayfası: düzenle", page, "hasta-sayfasi-duzenle", WRITE, () => work.mock.calls.length],
  ["hasta sayfası: sil", page, "hasta-sayfasi-sil", DELETE, () => work.mock.calls.length],
  ["ana ekran: hasta ekle", <SonHastalarKarti key="a" durum={{ tur: "tamam", liste: [], hamBos: true }} kimlikIstemi="" onSeans={noop} onTumu={noop} onEkle={work} />, "ana-hasta-ekle", WRITE, () => work.mock.calls.length],
  ["karşılama kartı: ekle", <KarsilamaKarti key="b" arastirma={false} onEkle={work} onBaslat={noop} />, "ana-karsilama-ekle", WRITE, () => work.mock.calls.length],
  ["hasta kapısı: ekle", <PatientGate key="c" soft>{null}</PatientGate>, "kapi-ekle", WRITE, () => mockNav.navigateTo.mock.calls.length],
  ["hızlı seçim: ekle", <QuickPatient key="d" onKapat={noop} />, "kontrol-hasta-hizli-ekle", WRITE, () => mockNav.navigateTo.mock.calls.length],
])("%s", (_n, child, id, why, done) => {
  it("GEÇ GELEN BİLGİ: teknisyende kilitlenir ve nedenini söyler, veterinerde çalışır", async () => {
    await draw(child);
    expect(locked(id)).toBe(false);
    give({ role: "technician" });
    expect(locked(id)).toBe(true);
    await press(id);
    expect([done(), toast.mock.calls]).toEqual([0, [[why, "info"]]]);
    give({ role: "veterinarian" });
    await press(id);
    expect([done(), toast.mock.calls.length]).toEqual([1, 1]);
  });
});

it("açılan hasta listesinin altındaki ekle bağlantısı da role bağlıdır", async () => {
  await draw(<OrnekSecici onKapat={noop} />);
  give({ role: "technician" });
  await act(async () => { fireEvent.press(screen.getByLabelText(/, kilitli$/)); });
  expect([mockNav.navigateTo.mock.calls.length, toast.mock.calls]).toEqual([0, [[WRITE, "info"]]]);
  give(null);
  await act(async () => { fireEvent.press(screen.getByText("Hasta Ekle")); });
  expect(mockNav.navigateTo).toHaveBeenCalledTimes(1);
});

it("KRİTİK: form açıkken gelen kilit yazılanı silmez; ne düğme ne klavyenin tamam tuşu kaydeder", async () => {
  const u = await draw(form);
  give({ role: "technician" });
  expect(u.getByPlaceholderText("örn. Mia").props.value).toBe("Mia");
  await act(async () => { fireEvent.press(u.getByLabelText("Kaydet, kilitli")); });
  fireEvent(u.getByPlaceholderText("örn. Mia"), "submitEditing");
  expect([work.mock.calls.length, toast.mock.calls]).toEqual([0, [[WRITE, "info"], [WRITE, "info"]]]);
  give(null);
  fireEvent(u.getByPlaceholderText("örn. Mia"), "submitEditing");
  await act(async () => { fireEvent.press(u.getByLabelText("Kaydet")); });
  expect(work).toHaveBeenCalledTimes(2);
});

const session = { id: 7, patient_name: "Pamuk", session_date: "2026-12-26", start_time: "16:40:00", session_status: "completed", treatment_mode: "Manuel", frequency_hz: 50, treatment_duration: "20" };
const analysis = { id: 7, created_at: "2026-12-26T17:10:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Boncuk", operator_email: "a@x.com", input_type: "image", result_summary: "", result_detail: {}, confidence: null, review_status: null };

it("KRİTİK: geçmişte yalnız silme kilitlenir; PDF, not ve ayrıntı açık kalır", async () => {
  const on = { onPress: jest.fn(), onDetails: jest.fn(), onNote: jest.fn(), onPdf: jest.fn(), onDelete: work };
  const u = await draw(<SessionHistoryRow session={session} {...on} />);
  give({ role: "researcher" });
  await press("gecmis-diger-7");
  await press("gecmis-sil-7");
  expect([work.mock.calls.length, toast.mock.calls]).toEqual([0, [[DELETE, "info"]]]);
  await press("gecmis-diger-7");
  await press("gecmis-not-7");
  await act(async () => { fireEvent.press(u.getByLabelText("Seans raporunu PDF olarak al")); });
  expect([on.onNote.mock.calls.length, on.onPdf.mock.calls.length]).toEqual([1, 1]);
  give(null);
  await press("gecmis-diger-7");
  await press("gecmis-sil-7");
  expect(work).toHaveBeenCalledTimes(1);
});

it("yapay zekâ geçmişinde silme kilitlenir, PDF açık kalır", async () => {
  const onPdf = jest.fn();
  const u = await draw(<AnalysisHistoryRow record={analysis as never} owner={false} deleting={false} onPress={noop} onPdf={onPdf} onDelete={work} />);
  give({ role: "technician" });
  await press("ai-diger-7");
  await act(async () => { fireEvent.press(u.getByLabelText(/, kilitli$/)); });
  await press("ai-pdf-7");
  expect([work.mock.calls.length, toast.mock.calls, onPdf.mock.calls.length]).toEqual([0, [[DELETE, "info"]], 1]);
  give({ role: "clinic_admin" });
  await press("ai-diger-7");
  await act(async () => { fireEvent.press(u.getByLabelText(/sil/i)); });
  expect(work).toHaveBeenCalledTimes(1);
});

it("«Geçmişe kaydet»: işareti kaldırmak silmedir ve kilitlenir; kaldırılmışken yeniden koymak kilitlenmez", async () => {
  const result = {};
  const write = jest.fn(async () => 7);
  void kaydiBagla(result, write);
  const u = await draw(<HistorySaveToggle sonuc={result} />);
  const box = () => u.getByRole("checkbox");
  give({ role: "technician" });
  expect([box().props.accessibilityLabel, box().props.accessibilityHint]).toEqual(["Geçmişe kaydet, kilitli", DELETE]);
  await act(async () => { fireEvent.press(box()); });
  expect([mockPost.mock.calls.length, toast.mock.calls, box().props.accessibilityState.checked]).toEqual([0, [[DELETE, "info"]], true]);
  give(null);
  await act(async () => { fireEvent.press(box()); });
  expect([mockPost.mock.calls.length, box().props.accessibilityState.checked]).toEqual([1, false]);
  give({ role: "technician" });
  expect(box().props.accessibilityLabel).toBe("Geçmişe kaydet");
  await act(async () => { fireEvent.press(box()); });
  expect([write.mock.calls.length, box().props.accessibilityState.checked]).toEqual([2, true]);
});

const coil = {
  coilId: 3, connected: true, objectTemp: 0, frequencyHz: 100, dutyCycle: 25, magneticMt: 0, currentA: 0, stm32Driven: true, stmConnected: true,
  defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20,
};
it("KRİTİK: tek bobinin Başlat'ı seans modülüne bağlıdır; ÇALIŞAN bobinin Durdur'u kilitlenmez", async () => {
  const none = { locks: { seans: lockOf("module_not_licensed", "clinic_not_licensed") } };
  const u = await draw(<CoilParameterPanel {...coil} running={false} />);
  give(none);
  await act(async () => { fireEvent.press(u.getByLabelText(anyCoil("Bobini başlat, kilitli"))); });
  expect([mockPost.mock.calls.length, toast.mock.calls]).toEqual([0, [["Seans yönetimi kliniğinizde yok. Klinik yöneticinizle görüşün.", "info"]]]);
  u.unmount();
  const running = await draw(<CoilParameterPanel {...coil} running />);
  give(none);
  await act(async () => { fireEvent.press(running.getByLabelText(anyCoil("Bobini durdur"))); });
  expect([mockPost.mock.calls.length, toast.mock.calls.length]).toEqual([1, 1]);
});
