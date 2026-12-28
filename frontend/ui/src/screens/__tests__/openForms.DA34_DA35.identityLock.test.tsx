// Author: mertaygn, cglrgrkn
/**
 * DA-34 (INC-A-75 PLT-1) + DA-35 (K-d51) — AÇIK FORMLAR.
 * DA-34: tanıtım açılınca ekran yeniden kurulur; yalnız Hastalar'ın formu "açık form" sayılıyordu → seans notu ve ilk giriş adı / klinik
 *   sorulmadan siliniyordu (Ayarlar'ın profil formu: `KP2_SettingsScreen_native`).
 * DA-35: otomatik kilitte liste gizleniyordu ama düzenleme formu (hasta adı, sahip adı, telefon, e-posta) ekranda kalıyordu; operatör
 *   değişince önceki hekimin yarım formu yeni hekimin adıyla kaydedilebiliyordu.
 * SÖZLEŞME: kimlik düşünce / değişince form kapanır; AYNI kişi dönünce bıraktığı yerden açılır; kimlik ekrandan geç gelirse form yerinde.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "klinik@x.com" } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] } }) }));
let mockKimlik = "a@x.com";
const mockHekimler = [{ email: "a@x.com" }, { email: "b@x.com" }];
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: mockKimlik, operators: mockHekimler, kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: jest.fn() }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn(async () => ({ ok: true })) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { IlkGirisAdKlinik } from "@/components/domain/IlkGirisAdKlinik";
import { acikFormVarMi } from "@/ogretici/acikForm";
import { PatientScreen } from "@/screens/PatientScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { HASTA, ciftTikPayi } from "./hastaEkraniAparati";
import { openPatient } from "./patientSheet";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
type Cizim = ReturnType<typeof render>;
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const kimlik = async (u: Cizim, k: string, ekran: React.ReactElement) => {
  mockKimlik = k;
  u.rerender(ekran);
  await act(async () => {});
};
beforeEach(() => {
  mockKimlik = "a@x.com";
  mockApiPost.mockClear();
});
afterEach(() => expect(acikFormVarMi()).toBe(false)); // ekran sökülünce işaret kalmaz (RTL temizliği bu dosyanın afterEach'inden önce)

describe("Hastalar formu — kilit / operatör değişimi (K-d51)", () => {
  const kutu = (u: Cizim, k: string) => u.queryByLabelText(T(k))?.props.value;
  const AD = "hasta.form.adEtiketi";
  const SAHIP = "hasta.form.sahipEtiketi";
  async function hastalar() {
    mockApiGet.mockReset().mockImplementation(async (yol: string) =>
      (yol === "/patients" ? { status: "success", data: [HASTA("h1", "Mia", { age: "0.5" })] } : null));
    const u = render(<PatientScreen />);
    await act(async () => {});
    return u;
  }
  async function duzenle(u: Cizim) {
    await openPatient(u, "Mia");
    await bas(u.getByLabelText(T("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    act(() => void fireEvent.changeText(u.getByLabelText(T(SAHIP)), "Ayşe Yılmaz"));
    expect([kutu(u, AD), kutu(u, SAHIP)]).toEqual(["Mia", "Ayşe Yılmaz"]);
  }
  const kaydet = async (u: Cizim) => {
    await bas(u.getByText(T("guncelleme.guncelle")));
    return mockApiPost.mock.calls.filter((c) => c[0] === "/patients").map((c) => c[1]);
  };

  it("KRİTİK SIRA: düzenlerken kilitlenince form KAPANIR; aynı hekim dönünce yazdığı ve kaydın aslı yerinde — yalnız değişen alan gider", async () => {
    const u = await hastalar();
    await duzenle(u);
    await kimlik(u, "", <PatientScreen />);
    expect([kutu(u, AD), kutu(u, SAHIP), acikFormVarMi()]).toEqual([undefined, undefined, false]);
    await kimlik(u, "a@x.com", <PatientScreen />);
    expect([kutu(u, AD), kutu(u, SAHIP)]).toEqual(["Mia", "Ayşe Yılmaz"]);
    expect(await kaydet(u)).toEqual([{ id: "h1", owner: "Ayşe Yılmaz" }]);
  });

  it.each([
    ["kilitten sonra başka hekim girdi", ["", "b@x.com"]],
    ["hekim doğrudan değişti", ["b@x.com"]],
    ["hekim değişti, sonra ilk hekim döndü", ["b@x.com", "a@x.com"]],
    ["kilit → başka hekim → kilit → ilk hekim", ["", "b@x.com", "", "a@x.com"]],
  ])("KRİTİK SIRA: %s → önceki hekimin yarım formu görünmez, boş form açılır ve YENİ kayıt olarak kaydedilir", async (_ad, sira) => {
    const u = await hastalar();
    await duzenle(u);
    for (const k of sira) await kimlik(u, k, <PatientScreen />);
    expect(kutu(u, AD)).toBeUndefined();
    await ciftTikPayi();
    await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
    expect([kutu(u, AD), kutu(u, SAHIP)]).toEqual(["", ""]);
    act(() => void fireEvent.changeText(u.getByLabelText(T(AD)), "Zeytin"));
    await bas(u.getAllByText("Kedi").at(-1)!);
    await bas(u.getByText(T("ayarlar.kaydet")));
    const giden = mockApiPost.mock.calls.filter((c) => c[0] === "/patients").map((c) => c[1] as { id?: string; name: string });
    expect(giden.map((g) => [g.id, g.name])).toEqual([["", "Zeytin"]]); // Mia'nın kaydının üstüne yazılmaz
  });

  it("KRİTİK SIRA: kimlik ekrandan GEÇ gelirse açılmış form yerinde kalır", async () => {
    mockKimlik = "";
    const u = await hastalar();
    await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
    act(() => void fireEvent.changeText(u.getByLabelText(T(AD)), "Zeytin"));
    await kimlik(u, "a@x.com", <PatientScreen />);
    expect(kutu(u, AD)).toBe("Zeytin");
  });

  it("KRİTİK SIRA: kilitliyken yeni form açılıp yazıldıysa dönen hekimin eski taslağı onu ezmez", async () => {
    const u = await hastalar();
    await duzenle(u);
    await kimlik(u, "", <PatientScreen />);
    await ciftTikPayi();
    await bas(u.getByText(T("hasta.sozluk.klinikEkran.yeniKayit")));
    act(() => void fireEvent.changeText(u.getByLabelText(T(AD)), "Zeytin"));
    await kimlik(u, "a@x.com", <PatientScreen />);
    expect([kutu(u, AD), kutu(u, SAHIP)]).toEqual(["Zeytin", ""]);
  });

  it("form kapalıyken kilitlenip açılınca form kendiliğinden açılmaz", async () => {
    const u = await hastalar();
    await kimlik(u, "", <PatientScreen />);
    await kimlik(u, "a@x.com", <PatientScreen />);
    expect(kutu(u, AD)).toBeUndefined();
  });
});

describe("Seans Geçmişi — not düzenleme", () => {
  const SEANS = { id: 1, patient_name: "Mia", session_date: "2026-12-21", start_time: "10:00:00", session_status: "completed", operator_email: "",
    treatment_mode: "Manuel", duration_minutes: 5, frequency_hz: 10, patient_notes: "kayıtlı not", patient_uuid: null, treatment_duration: null };
  async function notAc(seans: object = SEANS) {
    mockApiGet.mockReset().mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: 1 } : [seans]));
    const u = render(<TreatmentHistoryScreen />);
    await act(async () => {});
    await bas(u.getByTestId("gecmis-diger-1"));
    expect(acikFormVarMi()).toBe(false);
    await bas(u.getByLabelText(T("seans.gecmis.notDuzenleEtiketi", { ad: "Mia" })));
    act(() => void fireEvent.changeText(u.getByPlaceholderText(T("seans.gecmis.notPlaceholder")), "yarım not"));
    return u;
  }
  const notKutusu = (u: Cizim) => u.queryByPlaceholderText(T("seans.gecmis.notPlaceholder"))?.props.value;

  it("KRİTİK (DA-34): not yazılırken açık form sayılır; İptal'de kalkar", async () => {
    const u = await notAc();
    expect(acikFormVarMi()).toBe(true);
    await bas(u.getByTestId("gecmis-not-vazgec"));
    expect([notKutusu(u), acikFormVarMi()]).toEqual([undefined, false]);
  });

  it.each([
    ["kayıtlı nota", "kayıtlı not", "kayıtlı not"],
    ["not hiç yoksa boşa", null, ""],
  ])("KRİTİK SIRA (DA-35): hekim değişince yarım not kapanır ve yeni hekimin adıyla kaydedilemez; kutu %s döner", async (_ad, patient_notes, beklenen) => {
    const u = await notAc({ ...SEANS, patient_notes }); // operatörsüz eski kayıt: her hekimin listesinde — satır yerinde kalır
    await kimlik(u, "b@x.com", <TreatmentHistoryScreen />);
    expect([u.queryByTestId("gecmis-satir-1") !== null, notKutusu(u), acikFormVarMi()]).toEqual([true, undefined, false]);
    if (!u.queryByLabelText(T("seans.gecmis.notDuzenleEtiketi", { ad: "Mia" }))) await bas(u.getByTestId("gecmis-diger-1"));
    await bas(u.getByLabelText(T("seans.gecmis.notDuzenleEtiketi", { ad: "Mia" })));
    expect(notKutusu(u)).toBe(beklenen);
  });
});

it("KRİTİK (DA-34): ilk girişte yazılan ad ya da klinik açık form sayılır; yalnız profilden dolan (geç de gelse) kutu sayılmaz", () => {
  const Kart = (p: { profil?: object }) => <IlkGirisAdKlinik kip="veterinarian" onBitti={jest.fn()} {...p} />;
  const u = render(<Kart />);
  fireEvent.press(u.getByTestId("ilk-giris-ac"));
  expect(acikFormVarMi()).toBe(false);
  u.rerender(<Kart profil={{ full_name: "Ada Demir", clinic_name: "Pati" }} />);
  expect([u.getByLabelText(T("ayarlar.ilkGiris.adEtiketi")).props.value, acikFormVarMi()]).toEqual(["Ada Demir", false]);
  for (const [etiket, asil] of [["ayarlar.ilkGiris.adEtiketi", "Ada Demir"], ["ayarlar.ilkGiris.klinikEtiketi", "Pati"]]) {
    fireEvent.changeText(u.getByLabelText(T(etiket)), "Yeni");
    expect([etiket, acikFormVarMi()]).toEqual([etiket, true]);
    fireEvent.changeText(u.getByLabelText(T(etiket)), asil);
    expect([etiket, acikFormVarMi()]).toEqual([etiket, false]);
  }
});
