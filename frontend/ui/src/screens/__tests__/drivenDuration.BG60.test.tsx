// Author: mertaygn, cglrgrkn
/**
 * BG60 · Y776 — AI Pro seansının süresi bobinlerin SÜRDÜĞÜ süredir. Hedef 5 dakikanın 30 saniyesinde sürüldüyse kayıt "30 sn / 5 dk" yazar;
 * eskiden saat farkı 5 dk olduğundan "0 / 5 dk" görünüyordu. Liste, ayrıntı ve araştırma Ana Ekranı aynı kuraldan.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(async () => ({})), platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.50:8123/api" } }));
jest.mock("@/tutorial/TutorialContext", () => ({ useOgretici: () => ({ acik: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));

import React from "react";
import { act, render, within } from "@testing-library/react-native";
import i18n from "@/i18n";
import { SonDeneylerKarti, type AnaSeans } from "@/components/domain/HomeCards";
import { PastSessionPanel } from "@/components/domain/PastSessionPanel";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { kisaSeansSaniyesi } from "@/utils/sessionTime";
import { seansSureMetni } from "@/utils/sessionRow";

const KAYIT = { duration_minutes: 0, start_time: "16:00:00", end_time: "16:05:10", treatment_duration: "5", surus_sn: 30.4 };

it("KRİTİK: sürülen süre saat farkının önündedir; 1 dakika ve üstünde kayıtlı dakika, alan yoksa ESKİ kural", () => {
  expect(seansSureMetni(i18n.t, KAYIT)).toBe("30 sn / 5 dk");
  expect(seansSureMetni(i18n.t, { ...KAYIT, treatment_duration: null })).toBe("30 sn");
  expect(kisaSeansSaniyesi({ ...KAYIT, surus_sn: 0 })).toBe(0); // hiç sürülmedi
  expect(kisaSeansSaniyesi({ ...KAYIT, surus_sn: 59.9 })).toBe(59);
  expect(kisaSeansSaniyesi({ ...KAYIT, surus_sn: 60 })).toBeNull();
  expect(seansSureMetni(i18n.t, { ...KAYIT, duration_minutes: 2, surus_sn: 130 })).toBe("2 / 5 dk");
  expect(seansSureMetni(i18n.t, { ...KAYIT, duration_minutes: 1, surus_sn: 59.4, treatment_duration: "1" })).toBe("1 dk"); // sunucunun 1 sn'lik payı
  expect(kisaSeansSaniyesi({ ...KAYIT, surus_sn: null })).toBeNull();
  expect(kisaSeansSaniyesi({ ...KAYIT, surus_sn: null, end_time: "16:00:20" })).toBe(20);
});

it("KRİTİK: ayrıntı penceresi sürülen süreyi yazar", async () => {
  mockApiGet.mockResolvedValue({ session: { id: 7, patient_name: "Mia", session_date: "2026-12-28", session_status: "stopped", treatment_mode: "AI Pro", ...KAYIT }, coil_runs: [], parameters: {} });
  const u = render(<SessionDetailModal visible sessionId={7} onClose={jest.fn()} adsizAd="—" bildir={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText("30 sn")).toBeTruthy();
});

it("KRİTİK: araştırma Ana Ekranı'nda kısa deney '0 dk' değil saniye; uzun ve süresiz deney AYNEN", async () => {
  const ortak = { patient_name: "Fantom A", treatment_mode: "Manuel", started_epoch: null, session_date: "2026-12-28", start_time: "16:00:00" };
  const liste = [{ id: 1, ...ortak, ...KAYIT }, { id: 2, ...ortak, duration_minutes: 20 }, { id: 3, ...ortak, duration_minutes: null }] as AnaSeans[];
  const u = render(<SonDeneylerKarti durum={{ tur: "tamam", liste, hamBos: false }} kimlikIstemi="" onTumu={jest.fn()} />);
  // Satır: ad · altında kip ve süre · sağda tarih (tasarım s. 78).
  const satir = (i: number) => within(u.getByTestId(`ana-son-deney-${i}`)).getAllByText(/./).slice(0, 2).map((x) => x.props.children);
  expect([satir(0), satir(1), satir(2)]).toEqual([["Fantom A", "Manuel · 30 sn"], ["Fantom A", "Manuel · 20 dk"], ["Fantom A", "Manuel"]]);
});

/** GK6 YENİ-C2: bobinler 9,5 sn çalıştı, bilgisayar 60 sn uyudu; 2.4.3'te yazılmış kayıtta bitiş saati uyanma saatidir. */
const SLEPT = { duration_minutes: 0, start_time: "10:41:49", end_time: "10:42:57", treatment_duration: "5", surus_sn: null, damga_sn: 9.5 };

it("GK6 YENİ-C2 KRİTİK: uykuya giren bilgisayarda süre damgalardan gelir, uyanma saatinden değil", async () => {
  expect(seansSureMetni(i18n.t, SLEPT)).toBe("9 sn / 5 dk");
  expect(seansSureMetni(i18n.t, { ...SLEPT, end_time: "10:42:19" })).toBe("9 sn / 5 dk"); // 20 sn'lik uyku "30 sn" yazıyordu
  const session = { id: 7, patient_name: "Mia", session_date: "2026-12-29", session_status: "emergency_stopped", treatment_mode: "Manuel", ...SLEPT };
  const panel = render(<PastSessionPanel session={session} onNote={jest.fn()} onDetails={jest.fn()} onPdf={jest.fn()} onCsv={jest.fn()} />);
  expect(panel.getByText("9 sn / 5 dk")).toBeTruthy();
  panel.unmount();
  mockApiGet.mockResolvedValue({ session, coil_runs: [], parameters: {} });
  const u = render(<SessionDetailModal visible sessionId={7} onClose={jest.fn()} adsizAd="—" bildir={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText("9 sn")).toBeTruthy();
});

it("GK6 YENİ-C2: 150 sn çalışıp 10 dk uyunca Geçmiş satırı 2 / 5 dk, Seans Detayı 2 dk (uyanma saatine kadar 12 dk değil)", async () => {
  const long = { ...SLEPT, duration_minutes: 2, damga_sn: 150, start_time: "10:00:00", end_time: "10:12:30" };
  expect(seansSureMetni(i18n.t, long)).toBe("2 / 5 dk");
  mockApiGet.mockResolvedValue({ session: { id: 7, patient_name: "Mia", session_date: "2026-12-29", session_status: "emergency_stopped", ...long }, coil_runs: [], parameters: {} });
  const u = render(<SessionDetailModal visible sessionId={7} onClose={jest.fn()} adsizAd="—" bildir={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText("2 dk")).toBeTruthy();
});

it("GK6 YENİ-C2 KARŞIT: damgasız eski kayıt saat farkını, AI Pro sürülen süreyi kullanır; 1 dakikayı aşan ya da ters damga saniye yazmaz", () => {
  expect(kisaSeansSaniyesi({ ...SLEPT, damga_sn: null, end_time: "10:42:09" })).toBe(20);
  expect(kisaSeansSaniyesi({ ...SLEPT, surus_sn: 4.2 })).toBe(4);
  expect(kisaSeansSaniyesi({ ...SLEPT, damga_sn: 68, end_time: "10:42:09" })).toBeNull();
  expect(kisaSeansSaniyesi({ ...SLEPT, damga_sn: -3, end_time: "10:42:09" })).toBeNull();
  expect(seansSureMetni(i18n.t, { ...SLEPT, duration_minutes: 2, damga_sn: 130 })).toBe("2 / 5 dk");
});
