// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — UX-024 (Y562, B4): hasta kartına dokununca hiçbir şey açılmıyordu (üç yazısız simge, geçmişe yol yok). Karta dokun →
 * HASTA SAYFASI: bilgi · son seanslar (en çok 5, adla) · son yapay zekâ sonucu · [▶ Seans başlat] [Düzenle] [Sil]; "Tüm seansları Geçmiş'te
 * gör ›" Geçmiş'i GÖRÜNÜR hasta süzgeciyle açar (UX-013). Ev sahibine seans SIZMAZ; seçim kipinde karta dokunuş SEÇER.
 */
const mockApiGet = jest.fn();
const mockConfirm = jest.fn(async () => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: (...a: unknown[]) => (mockConfirm as (...x: unknown[]) => Promise<boolean>)(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockNavigate = jest.fn();
const mockSecHasta = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSecHasta }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { HASTA_SAYFASI_SEANS } from "@/components/domain/HastaSayfasi";
import { gecmisHastaSuzgeciAl } from "@/utils/gecmisHastaSuzgeci";
import { ARASTIRMA, HASTA, SAHIP, VET, type Kip } from "./hastaEkraniAparati";
import { profilSozlugu } from "@/utils/profilSozlugu";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-12-21", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com",
  duration_minutes: 20, treatment_duration: "20", ...ek,
});
let mockSeanslar: unknown = [];
let mockHastalar: unknown[] = [];
let mockAnalizler: unknown = null;
async function ekran(kip: Kip) {
  mockKip = kip;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) =>
    yol === "/patients" ? { status: "success", data: mockHastalar } : yol.startsWith("/history/") ? mockSeanslar : yol.startsWith("/ai/log") ? mockAnalizler : null,
  );
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}
const ac = async (u: Awaited<ReturnType<typeof ekran>>, id = "h1", acilmali = true) => {
  await act(async () => { fireEvent.press(u.getByTestId(`hasta-kart-${id}`)); });
  await act(async () => {});
  if (acilmali) expect(u.queryByTestId("hasta-sayfasi")).not.toBeNull();
};

beforeEach(() => {
  mockNavigate.mockClear();
  mockSecHasta.mockClear();
  mockConfirm.mockClear();
  mockSeanslar = [SEANS(1, "Mia", { session_status: "emergency_stopped" }), SEANS(2, "Pamuk"), ...Array.from({ length: 6 }, (_, i) => SEANS(10 + i, "mia"))];
  gecmisHastaSuzgeciAl();
  mockHastalar = [HASTA("h1", "Mia"), HASTA("h2", "Pamuk")];
  mockAnalizler = null;
});

describe("UX-024 — hasta sayfası", () => {
  it("KRİTİK (veteriner): karta dokun → sayfa: bilgi, yalnız bu hastanın son seansları (en çok 5), durum etiketi; yazılı eylemler", async () => {
    const u = await ekran(VET);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.getByTestId("hasta-kart-h1").props.accessibilityLabel).toBe(T("hasta.sayfa.acEtiketi", { name: "Mia" }));
    await ac(u);
    const s = within(u.getByTestId("hasta-sayfasi"));
    expect(s.getByText("Mia")).toBeTruthy();
    expect(s.getByText(`${T("hasta.kart.sahip")}Ayşe`)).toBeTruthy();
    expect(s.getByText(T("hasta.kart.kilo", { kilo: "4" }))).toBeTruthy();
    expect(mockApiGet).toHaveBeenCalledWith("/history/?limit=50", null, { silent: true });
    expect(s.queryByTestId("hasta-sayfasi-seans-2")).toBeNull(); // Pamuk'un seansı YOK
    expect(s.getAllByTestId(/^hasta-sayfasi-seans-/)).toHaveLength(HASTA_SAYFASI_SEANS);
    expect(s.getByText(new RegExp(T("seans.durum.emergency_stopped")))).toBeTruthy();
    for (const id of ["hasta-sayfasi-baslat", "hasta-sayfasi-duzenle", "hasta-sayfasi-sil", "hasta-sayfasi-tum-seanslar"]) expect(s.queryByTestId(id)).not.toBeNull();
  });

  it("KRİTİK (KVKK, INC-A-38): son seanslar ekranın KAPSAMIYLA süzülür — 'Benim'de başka hekimin seansı YOK, 'Tüm Klinik'te VAR", async () => {
    mockSeanslar = [SEANS(1, "Mia"), SEANS(2, "Mia", { operator_email: "b@x.com" })];
    const u = await ekran(VET);
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-seans-1")).not.toBeNull();
    expect(u.queryByTestId("hasta-sayfasi-seans-2")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await act(async () => { fireEvent.press(u.getByText(new RegExp(`^${profilSozlugu({ researcher: false }).tumKapsam}`))); });
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-seans-2")).not.toBeNull();
  });

  it("KRİTİK: 'Tüm seansları Geçmiş'te gör' → Geçmiş, bu hastanın GÖRÜNÜR süzgeciyle (UX-013); 'Seans başlat' → Kontrol, hasta seçili", async () => {
    const u = await ekran(VET);
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-tum-seanslar")); });
    expect(mockNavigate).toHaveBeenCalledWith("gecmis");
    expect(gecmisHastaSuzgeciAl()).toEqual({ ad: "Mia" });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-baslat")); });
    expect(mockSecHasta).toHaveBeenCalledWith(expect.objectContaining({ id: "h1", name: "Mia" }));
    expect(mockNavigate).toHaveBeenLastCalledWith("control");
  });

  it("Düzenle → form (sayfa kapanır); Sil → mevcut onaylı silme (onay reddi: istek yok); Kapat", async () => {
    const u = await ekran(VET);
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-sil")); });
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    await ac(u);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-duzenle")); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.queryByDisplayValue("Mia")).not.toBeNull(); // düzenleme formu hastanın adıyla açıldı
    await ac(u, "h2");
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });

  it("KRİTİK (ev sahibi): seans bölümü / Seans başlat / Geçmiş bağı YOK, geçmiş isteği GİTMEZ (seans sızmaz)", async () => {
    const u = await ekran(SAHIP);
    await ac(u);
    const s = within(u.getByTestId("hasta-sayfasi"));
    expect(s.queryByTestId("hasta-sayfasi-seanslar")).toBeNull();
    expect(s.queryByTestId("hasta-sayfasi-baslat")).toBeNull();
    expect(s.queryByText(new RegExp(T("hasta.kart.sahip")))).toBeNull(); // kendi hayvanında "Sahip:" satırı yok (UX-058)
    expect(mockApiGet.mock.calls.some((c) => String(c[0]).startsWith("/history/"))).toBe(false);
  });

  it("araştırma: Grup / Not satırları; seans yok ve yüklenemedi iletileri", async () => {
    mockSeanslar = [];
    const u = await ekran(ARASTIRMA);
    await ac(u);
    expect(within(u.getByTestId("hasta-sayfasi")).getByText(T("hasta.sayfa.seansYok"))).toBeTruthy();
    expect(within(u.getByTestId("hasta-sayfasi")).getByText(T("hasta.kart.grup", { grup: "Ayşe" }))).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    mockSeanslar = null;
    await ac(u);
    expect(within(u.getByTestId("hasta-sayfasi")).queryByText(T("hasta.sayfa.seanslarYuklenemedi"))).not.toBeNull();
  });

  it("KARŞIT: seçim kipinde karta dokunuş SEÇER, sayfa AÇILMAZ (kimliksiz eski kayıt adla)", async () => {
    mockHastalar = [HASTA("h1", "Mia"), HASTA("", "Zeytin"), HASTA("", "")];
    const u = await ekran(VET);
    await act(async () => { fireEvent.press(u.getByText(T("hasta.liste.sec"))); });
    await ac(u, "h1", false);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
    expect(u.getByTestId("hasta-secim-h1").props.accessibilityState).toMatchObject({ checked: true });
    await ac(u, "Zeytin", false);
    expect(u.getByTestId("hasta-secim-Zeytin").props.accessibilityState).toMatchObject({ checked: true });
    await ac(u, "", false);
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });

  it("boş alanlar yazılmaz (kilo / yaş yoksa satır yok; sahip yoksa 'Belirtilmemiş'); araştırmada Grup / Not yoksa satır yok", async () => {
    mockHastalar = [HASTA("h1", "Mia", { owner: "", weight: "", age: "" })];
    const v = await ekran(VET);
    await ac(v);
    const s = within(v.getByTestId("hasta-sayfasi"));
    expect(s.getByText(`${T("hasta.kart.sahip")}${T("hasta.kart.belirtilmemis")}`)).toBeTruthy();
    expect(s.queryByText(new RegExp(T("hasta.kart.kilo", { kilo: "" }).replace(/[()]/g, "")))).toBeNull();
    v.unmount();
    mockHastalar = [HASTA("h1", "Mia", { owner: "", vet_contact: "", species: "", breed: "" }), HASTA("h2", "Pamuk", { vet_contact: "Kontrol grubu" })];
    const a = await ekran(ARASTIRMA);
    await ac(a);
    expect(within(a.getByTestId("hasta-sayfasi")).queryByText(new RegExp(T("hasta.kart.grup", { grup: "" })))).toBeNull();
    expect(within(a.getByTestId("hasta-sayfasi")).queryByText("Tekir")).toBeNull(); // tür / ırk yok → alt başlık yok
    await act(async () => { fireEvent.press(a.getByTestId("hasta-sayfasi-kapat")); });
    await ac(a, "h2");
    expect(within(a.getByTestId("hasta-sayfasi")).queryByText(T("hasta.kart.not", { not: "Kontrol grubu" }))).not.toBeNull();
  });

  it("son yapay zekâ sonucu (varsa) sayfada; sayfa kapanınca geç gelen seans yanıtı yazılmaz", async () => {
    mockAnalizler = { data: [{ id: 5, patient_uuid: "h1", patient_name: "Mia", operator_email: "a@x.com", created_at: "2026-12-21T10:00:00", module_label: "Yüz", result_summary: "Belirgin ağrı işareti yok" }] };
    let bitir: (v: unknown) => void = () => {};
    const u = await ekran(VET);
    mockApiGet.mockImplementation(async (yol: string) => (yol.startsWith("/history/") ? new Promise((c) => { bitir = c; }) : null));
    await ac(u);
    expect(u.queryByTestId("hasta-sayfasi-son-analiz")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-kapat")); });
    await act(async () => { bitir([SEANS(1, "Mia")]); });
    expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  });
});
