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
jest.mock("@/ogretici/OgreticiContext", () => ({ useOgretici: () => ({ acik: false }) }));

import React from "react";
import { act, render, within } from "@testing-library/react-native";
import i18n from "@/i18n";
import { SonDeneylerKarti, type AnaSeans } from "@/components/domain/AnaEkranKartlari";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { kisaSeansSaniyesi } from "@/utils/seansSuresi";
import { seansSureMetni } from "@/utils/seansSatiri";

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
