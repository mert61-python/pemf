// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-8: aynı iş yeniden denenince yalnız O işin eski hatası kapanır; başarı iletisi yutulmaz. Güvenlik iletileri ve başka işin hatası kalır.
 * GERÇEK: bildirim alanı, köprü, indirme servisi, seans notu penceresi. SAHTE: ağ, dosya sistemi, paylaşım.
 */
const mockDownload = jest.fn();
let mockReason = "";
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "/tmp/",
  makeDirectoryAsync: async () => undefined,
  downloadAsync: (...a: unknown[]) => mockDownload(...a),
  deleteAsync: async () => undefined,
  readAsStringAsync: async () => JSON.stringify({ detail: mockReason }),
}));
jest.mock("expo-sharing", () => ({ isAvailableAsync: async () => false }));
jest.mock("../../../../modules/file-opener", () => ({ canOpenFiles: () => false }));
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a), authHeaders: () => ({}) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionNoteDialog } from "@/components/domain/SessionNoteDialog";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { downloadFileWithAuth } from "@/services/downloadFile";
import { closeJobError, emitToast, noteJobError, startJob } from "@/services/toastBridge";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const PDF = "https://klinik.example.com/api/history/7/pdf";
const CSV = "https://klinik.example.com/api/history/export.csv";
const FULL = "Diskte yer yok. Yer açıp yeniden deneyin.";
let u: ReturnType<typeof render>;
let now = Date.now();
beforeEach(() => {
  now += 60_000; // önceki testte inen dosyanın çift basış korumasına takılmasın
  jest.useFakeTimers({ now });
  mockReason = FULL;
  mockPost.mockReset();
  u = render(<ToastProvider>{null}</ToastProvider>);
});
afterEach(() => jest.useRealTimers());
const show = (m: string, type?: "success" | "error" | "info") => { emitToast(m, type); };
const status = (code: number) => mockDownload.mockImplementation(async (_: string, uri: string) => ({ uri, status: code, headers: {} }));
const download = (url: string, name: string) => act(async () => { await downloadFileWithAuth(url, name, show); });
const seen = (m: string) => u.queryByText(m) !== null;

it("KRİTİK: indirme yeniden denenince eski hatası kalkar ve başarı iletisi görünür", async () => {
  status(500);
  await download(PDF, "a.pdf");
  expect(seen(FULL)).toBe(true);
  status(200);
  await download(PDF, "a.pdf");
  expect([seen(FULL), seen(T("seans.indir.indirildi", { safeName: "a.pdf" }))]).toEqual([false, true]);
});

it("KRİTİK: başka dosyanın indirilmesi hatayı kapatmaz", async () => {
  status(500);
  await download(PDF, "a.pdf");
  status(200);
  await download(CSV, "b.csv");
  expect(seen(FULL)).toBe(true);
});

it("ikinci deneme de başarısızsa yeni neden görünür, o da üçüncü denemede kalkar", async () => {
  status(500);
  await download(PDF, "a.pdf");
  mockReason = "Rapor şablonu okunamadı";
  await download(PDF, "a.pdf");
  expect([seen(FULL), seen(mockReason)]).toEqual([false, true]);
  status(200);
  await download(PDF, "a.pdf");
  expect(seen(mockReason)).toBe(false);
});

it.each(["ACİL DURDUR gönderilemedi", "Durdurma doğrulanamadı", "Cihaz bağlantısı koptu"])("KRİTİK: '%s' iletisi hiçbir işin yeniden denenmesiyle ya da başarısıyla kapanmaz", async (safety) => {
  status(500);
  await download(PDF, "a.pdf");
  act(() => { emitToast(safety, "error"); }); // indirme hatasının yerine geçti
  status(200);
  await download(PDF, "a.pdf");
  await download(CSV, "b.csv");
  mockPost.mockResolvedValue({ status: "success" });
  await saveNote(1);
  expect(seen(safety)).toBe(true);
});

const saveNote = async (times: number) => {
  u.rerender(<ToastProvider><SessionNoteDialog session={{ id: 7, patient_name: "Karabaş" }} identity="a" onClose={() => undefined} onSaved={() => undefined} /></ToastProvider>);
  for (let i = 0; i < times; i++) {
    act(() => { jest.advanceTimersByTime(500); }); // düğme aynı eylemi 400 ms içinde ikinci kez çalıştırmaz
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-not-kaydet")); });
  }
};
it("KRİTİK: seans notu ikinci basışta kaydedilince 'kaydedilemedi' kalkar, 'kaydedildi' görünür", async () => {
  mockPost.mockResolvedValueOnce({ status: "error" }).mockResolvedValueOnce({ status: "success" });
  await saveNote(1);
  expect(seen(T("seans.gecmis.notlarKaydedilemedi"))).toBe(true);
  await saveNote(1);
  expect([seen(T("seans.gecmis.notlarKaydedilemedi")), seen(T("seans.gecmis.notlarKaydedildi"))]).toEqual([false, true]);
});

it("yalnız hata not edilir: işin başarı ve bilgi iletisi sıradaki denemede kapanmaz; gösterenin döndürdüğü değer korunur", () => {
  act(() => { expect(startJob("is", (m: string, type?: "success" | "error" | "info") => emitToast(m, type))("Hazır", "success")).toBe(true); });
  act(() => closeJobError("is"));
  expect(seen("Hazır")).toBe(true);
});

it("kapatma bir kez geçerlidir: aynı metin sonradan başka yerden gelirse kalır", () => {
  act(() => { emitToast(FULL, "error"); noteJobError("is", FULL); });
  act(() => closeJobError("is"));
  act(() => { emitToast(FULL, "error"); });
  act(() => closeJobError("is"));
  expect(seen(FULL)).toBe(true);
});
