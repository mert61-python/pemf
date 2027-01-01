// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — SHP-10 (Y550, sahip onaylı) + TEL-3 + SHP-13 c + SHP-14 b: Seans Geçmişi GÜNE GÖRE GRUPLU LİSTE.
 *  - satır = saat · hasta · başlatma rozeti + değer özeti · gerçekleşen / planlanan süre · durum (renkli) · PDF · ⋮ (Not, Sil)
 *  - üst şerit YALNIZ iki düğme: "Seç" + "Dışa aktar" (PDF · Excel · klasörler); menü kaç seansın ineceğini yazar; Seç açıkken yalnız seçilenler
 *  - boş alan yazılmaz; not varsa küçük işaret; bilgisayarda kayıt bitince "Kaydedildi — [Klasörü aç]"
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockConfirm = jest.fn(async () => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => (mockConfirm as (...x: unknown[]) => Promise<boolean>)(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null }) }));
const mockIndir = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a) }));
let mockBuMakine = true;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockBuMakine }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));

import { dosyaAdiYazisi } from "@/services/reportFolder";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { TreatmentHistoryScreen, gunGruplari } from "@/screens/TreatmentHistoryScreen";
import { seansDegerOzeti, seansSureMetni } from "@/utils/sessionRow";
import { colors } from "@/theme/tokens";
import { csvIndir, digerMenusunuAc, disaAktarMenusunuAc, notuDuzenle, pdfIndir } from "./historyScreenRig";
import { ata, stil, type Dugum } from "./patientScreenRig";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string;
const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-12-21", start_time: "23:08:00", end_time: "23:38:00", session_status: "completed",
  operator_email: "a@x.com", treatment_mode: "Otomatik", target_condition: "Ödem Azaltma", duration_minutes: 30, treatment_duration: "30",
  frequency_hz: 15, intensity_mt: 1.22, patient_notes: "", ...ek,
});

let mockListe: unknown[] = [];
// Araç satırı düğmelerin adını içerik en az 600 px iken yazar (dar düzen: TG2e.layout testleri).
beforeEach(() => setWindow(760, 1334, 2));
afterAll(() => setWindow(750, 1334, 2));
beforeEach(() => {
  mockBuMakine = true;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: mockListe.length } : mockListe));
  mockApiPost.mockReset();
  mockApiPost.mockImplementation(async () => ({ status: "success", yol: "C:\\PEMF Vet\\Raporlar" }));
  mockIndir.mockReset();
  mockToast.mockReset();
  mockConfirm.mockClear();
});

async function ekran(liste: unknown[]) {
  mockListe = liste;
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}

describe("SHP-10 — güne göre gruplu liste", () => {
  it("KRİTİK: gün başlığı yalnız gün, satırda yalnız saat; aynı günün seansları TEK grupta, sıra korunur", async () => {
    const u = await ekran([
      SEANS(3, "Pamuk", { session_date: "2026-12-22", start_time: "00:48:00" }),
      SEANS(2, "Boncuk", { start_time: "22:41:00" }),
      SEANS(1, "Zeytin", { start_time: "11:15:00" }),
    ]);
    const gunler = u.getAllByTestId(/^gecmis-gun-/).map((g) => g.props.testID);
    expect(gunler).toEqual(["gecmis-gun-22.12.2026", "gecmis-gun-21.12.2026"]);
    const ikinci = within(u.getByTestId("gecmis-gun-21.12.2026"));
    expect(ikinci.getByText("22:41")).toBeTruthy();
    expect(ikinci.getByText("11:15")).toBeTruthy();
    expect(ikinci.queryByText("Pamuk")).toBeNull();
    expect(u.queryByText(/21\.12\.2026 22:41/)).toBeNull(); // tam tarih satırda tekrarlanmaz
  });

  it("gunGruplari: epoch varsa ondan; çözülemeyen ham değer kendi grubunda; tarihsiz '—'", () => {
    const g = gunGruplari([
      { started_epoch: Date.UTC(2026, 11, 21, 9, 0) / 1000 },
      { session_date: "bozuk" },
      { session_date: "bozuk" },
      {},
    ]);
    expect(g.map((x) => [x.gun, x.seanslar.length])).toEqual([["21.12.2026", 1], ["bozuk", 2], ["—", 1]]);
  });
});

describe("SHP-10 — üst şerit iki düğme + Dışa aktar menüsü", () => {
  it("KRİTİK: menü kapalıyken üst şeritte YALNIZ Seç + Dışa aktar; PDF / Excel / klasör satırları menüde, kaç seans ineceğini yazar", async () => {
    const u = await ekran([SEANS(1, "Tekir"), SEANS(2, "Pamuk")]);
    for (const id of ["gecmis-disa-pdf", "gecmis-disa-csv", "gecmis-klasor"]) expect([id, u.queryByTestId(id)]).toEqual([id, null]);
    expect(u.getByTestId("gecmis-secim-kipi")).toBeTruthy();
    expect(u.getByText(T("seans.gecmis.disaAktar"))).toBeTruthy();
    await disaAktarMenusunuAc(u);
    expect(u.getByText(T("seans.gecmis.pdfIndir", { count: 2 }))).toBeTruthy();
    expect(u.getByText(T("seans.gecmis.csvIndir", { count: 2 }))).toBeTruthy(); // "Benim" kapsamı → görünen sayısı
    expect(u.getAllByText(T("seans.indir.klasoruAc"))).toHaveLength(1); // DS-08: tek klasör satırı
    expect(T("seans.gecmis.pdfIndir", { count: 2 })).toBe("PDF olarak indir · 2 seans");
    // menü satırı seçilince menü kapanır
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-disa-pdf")); });
    expect(u.queryByTestId("gecmis-disa-aktar-menu")).toBeNull();
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_pdf\?session_ids=1,2$/);
  });

  it("Tüm klinik + aramasız → Excel sunucu-tarafı TAM döküm: satır sayı uydurmaz ('· tüm seanslar'), istek kimliksiz", async () => {
    const u = await ekran([SEANS(1, "Tekir")]);
    await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: "klinik" }))); });
    await disaAktarMenusunuAc(u);
    expect(u.queryByText(T("seans.gecmis.csvIndirTumu"))).not.toBeNull();
    await csvIndir(u);
    expect(String(mockIndir.mock.calls[0][0])).toBe("http://127.0.0.1:8000/api/history/export_csv");
  });

  it("KRİTİK: Seç açıkken dışa aktarma YALNIZ seçilenlere (sayı + istek); seçim boşken satırlar PASİF; kapsam uyarısı sorulmaz", async () => {
    const u = await ekran(Array.from({ length: 50 }, (_, i) => SEANS(i + 1, `Hasta${i + 1}`))); // tam sayfa: hasMore
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-secim-kipi")); });
    await disaAktarMenusunuAc(u);
    expect(u.getByText(T("seans.gecmis.pdfIndir", { count: 0 }))).toBeTruthy();
    expect(u.getByTestId("gecmis-disa-pdf").props.accessibilityState).toMatchObject({ disabled: true });
    expect(u.getByTestId("gecmis-disa-csv").props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-secim-7")); });
    expect(u.getByText(T("seans.gecmis.pdfIndir", { count: 1 }))).toBeTruthy();
    expect(u.getByText(T("seans.gecmis.csvIndir", { count: 1 }))).toBeTruthy();
    await pdfIndir(u);
    await csvIndir(u);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_pdf\?session_ids=7$/);
    expect(String(mockIndir.mock.calls[1][0])).toMatch(/export_csv\?session_ids=7$/);
    expect(mockIndir.mock.calls[0][1]).toBe("PEMF_Rapor_1_seans.pdf");
  });

  it("KRİTİK (KVKK; INC-D-70 TD-2): 'Tüm Klinik' kapsamında da Seç açıkken Excel YALNIZ seçilen seansı indirir — tüm döküm inmez", async () => {
    const u = await ekran([SEANS(1, "Tekir"), SEANS(2, "Pamuk", { operator_email: "b@x.com" })]);
    await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: "klinik" }))); });
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-secim-kipi")); });
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-secim-2")); });
    await disaAktarMenusunuAc(u);
    expect(u.queryByText(T("seans.gecmis.csvIndirTumu"))).toBeNull();
    expect(u.getByText(T("seans.gecmis.csvIndir", { count: 1 }))).toBeTruthy();
    await csvIndir(u);
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_csv\?session_ids=2$/);
  });

  it("KRİTİK (INC-D-70 DG-9 / PUI-10): aynı gün iki kez gelirse (saat geri alınıp düzeltilmiş) arama eski grubu ekranda BIRAKMAZ", async () => {
    const hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const u = await ekran([SEANS(3, "Tekir"), SEANS(2, "Pamuk", { session_date: "2026-12-20" }), SEANS(1, "Mia")]);
    expect(u.getAllByTestId("gecmis-gun-21.12.2026")).toHaveLength(2);
    await act(async () => { fireEvent.changeText(u.getByPlaceholderText(profilSozlugu({ researcher: false }).gecmisAraYer), "Pamuk"); });
    expect(u.queryAllByTestId(/^gecmis-satir-/).map((x) => x.props.testID)).toEqual(["gecmis-satir-2"]);
    expect(hata.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
    hata.mockRestore();
  });

  it("KRİTİK (INC-D-70 PUI-9): ekran okuyucu etiketi satırın içeriğini söyler (ad, saat, başlatma, özet, not); Seç kipinde eylem 'Kaydı seç'", async () => {
    const u = await ekran([SEANS(1, "Tekir", { baslatma_turu: "toplu", bobin_araligi: "1-7", patient_notes: "Topallıyor" }), SEANS(2, "", { frequency_hz: null, intensity_mt: null }),
      SEANS(3, "Mia", { baslatma_turu: "ai_pro", odak_amac: "en_yuksek" })]);
    const etiket = (id: number) => u.getByTestId(`gecmis-ac-${id}`).props.accessibilityLabel as string;
    const ozet = u.getByTestId("gecmis-ozet-1").props.children as string;
    expect(etiket(1).startsWith(`${T("seans.gecmis.detayiAc")}, Tekir, 23:08, `)).toBe(true);
    expect(etiket(1)).toContain(ozet);
    expect(etiket(1).endsWith(T("seans.gecmis.notVar"))).toBe(true);
    expect(within(u.getByTestId("gecmis-baslatma-1")).getAllByText(/./).every((x) => etiket(1).includes(String(x.props.children)))).toBe(true);
    expect(etiket(3)).toContain(u.getByTestId("gecmis-amac-3").props.children as string); // AI Pro sürüş amacı da okunur
    expect(etiket(2)).not.toMatch(/, ,|undefined|null|false|, $/);
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-secim-kipi")); });
    expect(u.getByTestId("gecmis-secim-1").props.accessibilityLabel).toMatch(new RegExp(`^${T("seans.gecmis.kaydiSec")}, Tekir, 23:08`));
  });

  it("KARŞIT: Seç kapalıyken yüklenmemiş sayfa varsa kapsam uyarısı AYNEN (PDF + Excel)", async () => {
    const u = await ekran(Array.from({ length: 50 }, (_, i) => SEANS(i + 1, `Hasta${i + 1}`)));
    mockConfirm.mockImplementation(async () => false);
    await pdfIndir(u);
    await csvIndir(u);
    expect(mockConfirm.mock.calls.map((c) => (c as unknown[])[0])).toEqual([T("seans.gecmis.yalnizYuklenen"), T("seans.gecmis.yalnizYuklenen")]);
    expect(mockIndir).not.toHaveBeenCalled();
    mockConfirm.mockImplementation(async () => true);
  });

  it("KRİTİK (SHP-10 'Kaydedildi — Klasörü aç'): bilgisayarda kayıt bitince bant + [Klasörü aç] Raporlar klasörünü açar", async () => {
    mockIndir.mockImplementation(async (_u: string, _a: string, _t: unknown, sec?: { kaydedildi?: (ad: string) => void }) => sec?.kaydedildi?.("PEMF_Rapor_1.pdf"));
    const u = await ekran([SEANS(1, "Tekir")]);
    expect(u.queryByTestId("gecmis-kaydedildi")).toBeNull();
    await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.pdfEtiketi"))); });
    // 2.4.5 göz R1-34, R2-32 · GC-2: aynı cümle iki yerde yazınca iki dosya kaydedildi sanılıyordu; ad ikisinde de durur.
    expect(mockToast.mock.calls).toEqual([[T("seans.indir.raporlaraKaydedildiKisa", { ad: "PEMF_Rapor_1.pdf" }), "success"]]);
    expect(mockToast.mock.calls[0][0]).not.toBe(T("seans.indir.raporlaraKaydedildiYalin", { ad: "PEMF_Rapor_1.pdf" }));
    expect(u.queryByTestId("gecmis-kaydedildi")).not.toBeNull();
    expect(within(u.getByTestId("gecmis-kaydedildi")).getByText(T("seans.indir.raporlarda", { ad: dosyaAdiYazisi("PEMF_Rapor_1.pdf") }))).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-kaydedildi-klasor")); });
    expect(mockApiPost.mock.calls.at(-1)!.slice(0, 3)).toEqual(["/history/raporlar_klasoru/ac", {}, null]);
  });

  it("KRİTİK (INC-A-79 (3)): 'Kaydedildi' yazısı dar bantta sıkışıp KESİLMEZ — en az genişliği var, sığmayınca düğme alt satıra iner", async () => {
    // Yoga: saran satırda esneyen TEK öğenin tabanı 0 → satır hiç kırılmıyor, yazı 130 birime iniyor (3 satır; `numberOfLines={2}` keser).
    mockIndir.mockImplementation(async (_u: string, _a: string, _t: unknown, sec?: { kaydedildi?: (ad: string) => void }) => sec?.kaydedildi?.("PEMF_Rapor_1.pdf"));
    const u = await ekran([SEANS(1, "Tekir")]);
    await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.pdfEtiketi"))); });
    const yazi = within(u.getByTestId("gecmis-kaydedildi")).getByText(T("seans.indir.raporlarda", { ad: dosyaAdiYazisi("PEMF_Rapor_1.pdf") }));
    expect(yazi.props.numberOfLines).toBeUndefined();
    expect(ata(yazi as unknown as Dugum, (x) => Number(x.minWidth) >= 180)).not.toBeNull();
    expect(stil(u.getByTestId("gecmis-kaydedildi"))).toMatchObject({ flexDirection: "row", flexWrap: "wrap" });
  });

  it("KARŞIT: telefon / uzak istemci (backend bu makinede değil) menüde klasör satırı YOK; PDF / Excel VAR", async () => {
    mockBuMakine = false;
    const u = await ekran([SEANS(1, "Tekir")]);
    await disaAktarMenusunuAc(u);
    expect(u.queryByTestId("gecmis-klasor")).toBeNull();
    expect(u.getByTestId("gecmis-disa-pdf")).toBeTruthy();
  });

  it("KUSUR: üst düğme yazısı dikey ortalı ve ≥ 44 px; sayaç listeye yapışık değil", async () => {
    const u = await ekran([SEANS(1, "Tekir")]);
    for (const id of ["gecmis-secim-kipi", "gecmis-disa-aktar"]) {
      const s = stil(u.getByTestId(id) as never);
      expect([id, s.justifyContent, Number(s.minHeight) >= 44]).toEqual([id, "center", true]);
    }
    expect(Number(stil(u.getByTestId("gecmis-seanslar") as never).gap)).toBeGreaterThan(0); // sayaç ile liste arası sayfanın aralığı
  });
});

describe("SHP-10 / TEL-3 — satır: PDF + ⋮ (Not, Sil); boş alan yazılmaz", () => {
  it("KRİTİK (TEL-3): Sil PDF'in yanında DOĞRUDAN yok — ⋮ açılınca görünür; Not da orada", async () => {
    const u = await ekran([SEANS(1, "Tekir")]);
    expect(u.getByLabelText(T("seans.gecmis.pdfEtiketi"))).toBeTruthy();
    expect(u.queryByLabelText(T("seans.gecmis.kaydiSilEtiketi", { ad: "Tekir" }))).toBeNull();
    await digerMenusunuAc(u, 1);
    expect(u.getByLabelText(T("seans.gecmis.kaydiSilEtiketi", { ad: "Tekir" }))).toBeTruthy();
    expect(u.getByLabelText(T("seans.gecmis.notDuzenleEtiketi", { ad: "Tekir" }))).toBeTruthy();
    // menünün dışına dokununca kapanır
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-diger-menu-1-perde")); });
    expect(u.queryByTestId("gecmis-diger-menu-1")).toBeNull();
  });

  it("KRİTİK: değer özeti boş alan yazmaz, frekans tek yerde; not varsa işaret", async () => {
    const u = await ekran([
      SEANS(1, "Tekir", { patient_notes: "Sakin · uyudu" }),
      SEANS(2, "Pamuk", { treatment_mode: "", target_condition: "", intensity_mt: null, frequency_hz: 0 }),
    ]);
    expect(u.getByTestId("gecmis-ozet-1").props.children).toBe("Otomatik · Ödem Azaltma · 15 Hz · alan şiddeti (kayıt) 1,22 mT");
    expect(u.queryByTestId("gecmis-ozet-2")).toBeNull(); // hiçbir değer yok → özet satırı da yok ("-" / "—" yazılmaz)
    expect(u.getByTestId("gecmis-not-isareti-1")).toBeTruthy();
    expect(u.queryByTestId("gecmis-not-isareti-2")).toBeNull();
    expect(u.getAllByText(/Hz/)).toHaveLength(1);
  });

  it("KARŞIT: tarihsiz eski kayıt '—' grubunda, saat YAZILMAZ; notsuz kayıtta Not → Vazgeç kutuyu boş bırakır (eski not uydurulmaz)", async () => {
    const u = await ekran([SEANS(8, "Eski", { session_date: undefined, start_time: undefined, patient_notes: undefined })]);
    expect(u.queryByTestId("gecmis-gun-—")).not.toBeNull();
    expect(u.queryByText(/^\d{2}:\d{2}$/)).toBeNull();
    await notuDuzenle(u, 8);
    await act(async () => { fireEvent.changeText(u.getByTestId("gecmis-not-kutu-8"), "yazıldı"); });
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-not-vazgec")); });
    expect(u.queryByTestId("gecmis-not-kutu-8")).toBeNull();
    await notuDuzenle(u, 8);
    expect(u.getByTestId("gecmis-not-kutu-8").props.value).toBe("");
  });

  it("seansDegerOzeti: bobin ayarlı seansta frekans özette YOK (aralık ipucunda); toplu seansta tek frekans", () => {
    const t = i18n.t.bind(i18n) as never;
    const ara = { frequency: [76, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 4] };
    expect(seansDegerOzeti(t, { treatment_mode: "Manuel", baslatma_turu: "bobin", bobin_ayar_araligi: ara, frequency_hz: 60 })).toBe("Manuel");
    expect(seansDegerOzeti(t, { treatment_mode: "Manuel", baslatma_turu: "toplu", bobin_ayar_araligi: ara, frequency_hz: 60 })).toBe("Manuel · 60 Hz");
    // Ondalık frekans dilin işaretiyle (s. 35 "7,8 Hz"); bobin tablosuyla aynı yazım.
    expect(seansDegerOzeti(t, { treatment_mode: "Manuel", baslatma_turu: "toplu", frequency_hz: "7.83" })).toBe("Manuel · 7,83 Hz");
  });

  it("KRİTİK: süre 'gerçekleşen / planlanan'; plan tutuyorsa tek değer; bilinmiyorsa YAZILMAZ", async () => {
    const u = await ekran([
      SEANS(1, "A", { duration_minutes: 3, treatment_duration: "30" }),
      SEANS(2, "B", { duration_minutes: 0, start_time: "10:00:00", end_time: "10:00:04", treatment_duration: "20" }),
      SEANS(3, "C", { duration_minutes: 30, treatment_duration: "30" }),
      SEANS(4, "D", { duration_minutes: null, session_status: "aborted_duration_unknown" }),
    ]);
    expect(u.getByTestId("gecmis-sure-1").props.children).toBe("3 / 30 dk");
    expect(u.getByTestId("gecmis-sure-2").props.children).toBe("4 sn / 20 dk");
    expect(u.getByTestId("gecmis-sure-3").props.children).toBe("30 dk");
    expect(u.queryByTestId("gecmis-sure-4")).toBeNull();
  });

  it("seansSureMetni: plansız kısa seans '4 sn'; ondalık / virgüllü plan; plansız dakika", () => {
    const t = i18n.t.bind(i18n) as never;
    expect(seansSureMetni(t, { duration_minutes: 0, start_time: "10:00:00", end_time: "10:00:04" })).toBe("4 sn");
    expect(seansSureMetni(t, { duration_minutes: 12, treatment_duration: "29,6" })).toBe("12 / 30 dk");
    expect(seansSureMetni(t, { duration_minutes: 12, treatment_duration: "abc" })).toBe("12 dk");
    expect(seansSureMetni(t, { duration_minutes: 40, treatment_duration: 30 })).toBe("40 dk"); // plandan uzun: tek değer
  });

  it("KRİTİK (SHP-10 renk; TG2e tasarım s. 5, 35): tamamlandı yeşil · durduruldu ve iptal sade · acil durdurma / hata kırmızı — durum etiketi aynen", async () => {
    const u = await ekran([
      SEANS(1, "A", { session_status: "completed" }),
      SEANS(2, "B", { session_status: "stopped" }),
      SEANS(3, "C", { session_status: "cancelled" }),
      SEANS(4, "D", { session_status: "emergency_stopped" }),
      SEANS(5, "E", { session_status: "hardware_rejected" }),
    ]);
    const renk = (id: number) => stil(u.getByTestId(`gecmis-durum-${id}`) as never).backgroundColor;
    expect([1, 2, 3, 4, 5].map(renk)).toEqual([colors.goodSoft, colors.surfaceSelected, colors.surfaceSelected, colors.dangerSoft, colors.dangerSoft]);
    expect(within(u.getByTestId("gecmis-durum-4")).getByText(T("seans.durum.emergency_stopped"))).toBeTruthy();
  });
});
