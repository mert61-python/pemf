/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 35–37, 93, 143) — Geçmiş › Seanslar: geniş ekranda solda liste, sağda basılan seansın özeti (açılışta en yenisi) ya da
 * silinecekler; telefonda sekmeler en üstte, kapsam süzgeç menüsünde, satır doğrudan Seans Detayı'nı açar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a), platformAlert: jest.fn(), authHeaders: () => ({}),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null }) }));
const mockDownload = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockDownload(...a) }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
const mockDetails = jest.fn();
jest.mock("@/components/domain/SessionDetailModal", () => ({
  SessionDetailModal: (p: { visible: boolean; onClose: () => void }) => { mockDetails(p); return null; },
}));

import React, { act } from "react";
import i18n from "i18next";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { ekranEni, Sahne } from "../../context/__tests__/operatorRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const row = (id: number, name: string, extra: object = {}) => ({
  id, patient_name: name, session_date: "2026-12-26", start_time: "16:40:00", session_status: "completed", operator_email: "a@x.com", treatment_mode: "Manuel",
  frequency_hz: 50, duration_minutes: 20, patient_notes: "", ...extra,
});
let s: Sahne;
let rows: object[];
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const side = () => byId("gecmis-seanslar-side")?.textContent ?? null;
const details = () => mockDetails.mock.lastCall![0] as { visible: boolean; sessionId: unknown; onClose: () => void };
async function open(width = 1280, props: object = {}, height = 800) {
  ekranEni(width, height);
  await s.ciz(<TreatmentHistoryScreen {...props} />);
  await s.bosalt(5);
}
beforeEach(() => {
  s = new Sahne();
  rows = [row(3, "Pamuk"), row(2, "Mia", { patient_notes: "uyudu" }), row(1, "Karabaş", { session_date: "2026-12-25", operator_email: "b@x.com" })];
  mockApiGet.mockReset().mockImplementation(async (path: string) => (path === "/history/statistics" ? { total_sessions: rows.length } : rows));
  mockApiPost.mockReset().mockResolvedValue({ status: "success" });
  [mockDetails, mockDownload, mockToast, mockConfirm].forEach((f) => f.mockClear());
});
afterEach(async () => { await s.sok(); });

it("KRİTİK: sağda en yeni seansın özeti durur; satıra basınca özet değişir, pencere açılmaz; grafikler düğmesi Seans Detayı'nı açar", async () => {
  await open();
  expect(side()).toContain("Pamuk");
  expect(byId("gecmis-ac-3")?.getAttribute("aria-current")).toBe("true");
  await s.testIdTikla("gecmis-ac-2");
  expect([side()?.includes("Mia"), side()?.includes("uyudu"), details().visible]).toEqual([true, true, false]);
  expect([byId("gecmis-ac-3"), byId("gecmis-ac-2")].map((e) => e?.getAttribute("aria-current"))).toEqual([null, "true"]);
  await s.testIdTikla("gecmis-ozet-ayrinti");
  expect([details().visible, details().sessionId]).toEqual([true, 2]);
  await act(async () => details().onClose());
  expect(details().visible).toBe(false);
});

it("KRİTİK: arama ve düğmeler iki sütunun da üstünde tam satırdadır (s. 35); seçim kipinin çubuğu da orada durur", async () => {
  await open();
  const columns = byId("gecmis-seanslar-columns")!;
  const placed = (id: string) => [byId(id) !== null, columns.contains(byId(id))];
  expect([placed("gecmis-arama"), placed("gecmis-disa-aktar"), placed("gecmis-liste"), placed("gecmis-seanslar-side")]).toEqual([[true, false], [true, false], [true, true], [true, true]]);
  await s.testIdTikla("gecmis-secim-kipi");
  expect([byId("gecmis-arama"), columns.contains(byId("gecmis-disa-aktar"))]).toEqual([null, false]);
});

it("özetin PDF ve CSV düğmesi o seansın dosyasını indirir; Not penceresi açılır", async () => {
  await open();
  await s.testIdTikla("gecmis-ac-2");
  await s.testIdTikla("gecmis-ozet-pdf");
  await s.testIdTikla("gecmis-ozet-csv");
  expect(mockDownload.mock.calls.map((c) => [String(c[0]).replace(/^.*\/api/, "").split("&")[0], c[1]])).toEqual([
    ["/history/export_pdf?session_ids=2", "PEMF_Rapor_Mia_2.pdf"], ["/history/2/coil_runs.csv", "PEMF_Session_2_Coils.csv"],
  ]);
  await s.testIdTikla("gecmis-ozet-not");
  expect((byId("gecmis-not-kutu-2") as HTMLTextAreaElement).value).toBe("uyudu");
  await s.testIdTikla("gecmis-not-kaydet");
  expect(mockApiPost.mock.calls.map((c) => c[0])).toEqual(["/history/update_notes"]);
  expect(byId("gecmis-not-penceresi")).toBeNull();
});

it("KRİTİK: özetteki seans süzgeçten çıkarsa özet görünen ilk seansa geçer; görünen seans kalmazsa özet de kalmaz", async () => {
  await open();
  await s.testIdTikla("gecmis-ac-2");
  await s.yaz(T("seans.gecmis.araPlaceholder"), "Pamuk");
  expect(side()).toContain("Pamuk");
  await s.yaz(T("seans.gecmis.araPlaceholder"), "zzz");
  expect(side()).toBeNull();
});

it("KRİTİK: seçim kipinde sağda silinecekler yazar, Sil oradadır; yalnız seçilen silinir", async () => {
  await open();
  await s.testIdTikla("gecmis-secim-kipi");
  await s.testIdTikla("gecmis-secim-2");
  expect([side()?.includes("Mia"), side()?.includes("26.12.2026 16:40"), side()?.includes("Pamuk")]).toEqual([true, true, false]);
  expect(byId("gecmis-disa-aktar")).not.toBeNull(); // yalnız seçilenleri dışa aktarmak için
  await s.testIdTikla("gecmis-secim-cubugu-sil");
  expect(mockApiPost.mock.calls[0]).toEqual(["/history/delete_bulk", expect.objectContaining({ session_ids: [2] }), expect.anything()]);
});

it("hastası yazılmamış seans da silinirken adıyla anılır: 'Bilinmeyen Hasta' ve tarihi", async () => {
  rows = [row(4, "", { patient_name: null })];
  const unknown = T("seans.gecmis.bilinmeyenHasta");
  await open();
  await s.testIdTikla("gecmis-diger-4");
  await s.testIdTikla("gecmis-sil-4");
  expect(String(mockConfirm.mock.calls[0][1])).toContain(`${unknown} · 26.12.2026 16:40`);
  await s.testIdTikla("gecmis-secim-kipi");
  await s.testIdTikla("gecmis-secim-4");
  expect(side()).toContain(`${unknown}26.12.2026 16:40`);
});

it("telefon: sekmeler araç satırının üstünde; kapsam süzgeç menüsünde ve seçilince çip olarak yazar; çipe basınca kalkar", async () => {
  await open(390, { sections: <span data-testid="sections" /> });
  const before = (a: string, b: string) => Boolean(byId(a)!.compareDocumentPosition(byId(b)!) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect([before("sections", "gecmis-arama"), byId("gecmis-kapsam-all"), byId("gecmis-kapsam-cipi")]).toEqual([true, null, null]);
  await s.testIdTikla("gecmis-suzgec");
  expect([byId("gecmis-kapsam-mine"), byId("gecmis-kapsam-all")].map((e) => e?.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  await s.testIdTikla("gecmis-kapsam-all");
  expect([byId("gecmis-satir-1") !== null, byId("gecmis-kapsam-cipi")?.textContent]).toEqual([true, "Tüm Klinik"]);
  await s.testIdTikla("gecmis-kapsam-cipi");
  expect([byId("gecmis-satir-1"), byId("gecmis-kapsam-cipi")]).toEqual([null, null]);
});

it("KRİTİK (telefon): özet sütunu yok, satıra basınca Seans Detayı açılır", async () => {
  await open(390);
  expect(side()).toBeNull();
  expect(["gecmis-ac-3", "gecmis-ac-2"].map((id) => byId(id)?.getAttribute("aria-current") ?? null)).toEqual([null, null]); // özet yokken seçili satır da yok
  await s.testIdTikla("gecmis-ac-2");
  expect([details().visible, details().sessionId]).toEqual([true, 2]);
});

it("yan çevrik telefon (s. 162): bölümler, arama ve simge düğmeler tek satırda; kapsam süzgeç menüsünde, özet sütunu yok", async () => {
  await open(780, { sections: <span data-testid="sections" /> }, 360);
  expect(byId("sections")!.parentElement!.contains(byId("gecmis-arama"))).toBe(true);
  expect([byId("gecmis-kapsam-mine"), side(), byId("gecmis-disa-aktar")?.textContent, byId("gecmis-disa-aktar")?.getAttribute("aria-label")]).toEqual([null, null, "", T("seans.gecmis.disaAktarEtiketi")]);
  await s.testIdTikla("gecmis-suzgec");
  expect(byId("gecmis-kapsam-mine")).not.toBeNull();
});

it("bilgisayarda bölüm sekmeleri kapsam sekmelerinin solunda, aynı satırda", async () => {
  await open(1280, { sections: <span data-testid="sections" /> });
  expect(byId("sections")!.parentElement).toBe(byId("gecmis-kapsam-mine")!.closest('[role="tablist"]')!.parentElement);
  expect(byId("gecmis-suzgec")).toBeNull();
});

it("KRİTİK: adı silinmiş eski seansta silme sorusu, silinecekler, arama ve dosya adı ham işareti yazmaz", async () => {
  rows = [row(9, "[REDACTED]", { patient_owner: "[REDACTED]", patient_notes: "[REDACTED]" }), row(8, "Pamuk")];
  const name = T("hasta.kart.adSilindi");
  await open();
  await s.testIdTikla("gecmis-ozet-pdf");
  expect(mockDownload.mock.lastCall![1]).toBe("PEMF_Rapor_hasta_9.pdf");
  await s.testIdTikla("gecmis-diger-9");
  await s.testIdTikla("gecmis-sil-9");
  expect(mockConfirm.mock.lastCall![1]).toBe(T("seans.gecmis.kaydiSilSorusu", { kayit: `${name} · 26.12.2026 16:40` }));
  await s.yaz(T("seans.gecmis.araPlaceholder"), "ad silindi");
  expect([byId("gecmis-ac-9") !== null, byId("gecmis-ac-8")]).toEqual([true, null]);
  await s.testIdTikla("gecmis-secim-kipi");
  await s.testIdTikla("gecmis-secim-9");
  expect(side()).toContain(name);
  expect(document.body.innerHTML).not.toContain("[REDACTED]");
});
