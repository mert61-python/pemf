// Author: mertaygn, cglrgrkn
/**
 * INC-B-46 (3) (Y728 · erken inceleme B:G7c DG-1 / TD-1) — açık hasta sayfasında BİTEN seans "Aktif"te kalmaz.
 * KUSUR: Durdur / ACİL DURDUR'da sunucu canlı "bitti" yayınını kayıt kapanışından ÖNCE yapar; sayfa o kenarda TEK istek atıyordu → yanıt hâlâ
 * `active` ise satır sayfa kapanana dek "Aktif" kalıyordu. KURAL (Seans Geçmişi'nin `aktifSatirVar` yedeği): GÖSTERİLEN satırlardan biri sürüyor
 * görünürken liste aralıkla SESSİZ yinelenir; satır kapanınca durur. GERÇEK: HastaSayfasi. SAHTE: ağ, canlı durum, saat.
 */
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Platform } from "react-native";

type Yanit = unknown[] | null;
let mockYanit: Yanit = [];
const mockApiGet = jest.fn(async (..._a: unknown[]) => mockYanit);
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
let mockAktif = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { stm: "online", coils: [{ id: 1, running: mockAktif }], activeTreatment: { isActive: mockAktif } }, wsConnected: true, donanimBelirsiz: false,
  }),
}));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));

import { HastaSayfasi } from "@/components/domain/HastaSayfasi";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const SEANS = (id: number, durum = "completed", hasta = "h1") => ({
  id, patient_name: hasta === "h1" ? "Mia" : "Zeytin", patient_uuid: hasta, session_date: "2026-12-21", start_time: "10:00:00", session_status: durum,
  operator_email: "a@x.com", duration_minutes: 20, treatment_duration: "20",
});
const bos = () => undefined;
const Sayfa = () => (
  <HastaSayfasi id="h1" ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }}
    onTumSeanslar={bos} onDuzenle={bos} onSil={bos} onClose={bos} />
);
type Ekran = ReturnType<typeof render>;
/** Kullanıcının beklediği süre: Geçmiş ekranıyla aynı yarım dakika. */
const YARIM_DK = 30_000;
const gecsin = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const canli = async (u: Ekran, aktif: boolean) => { mockAktif = aktif; u.rerender(<Sayfa />); await gecsin(0); };
const aktifYazisi = (u: Ekran) => u.queryByText(new RegExp(T("seans.durum.active")));

const eskiOS = Platform.OS;
beforeAll(() => { Platform.OS = "web"; });
afterAll(() => { Platform.OS = eskiOS; });
beforeEach(() => { jest.useFakeTimers(); mockApiGet.mockClear(); mockAktif = true; mockYanit = [SEANS(2, "active"), SEANS(1)]; });
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA: seans bitti yayını geldi ama ilk yenileme hâlâ 'active' okudu → sonraki yinelemede satır düzelir, sonra istek DURUR", async () => {
  const u = render(<Sayfa />);
  await gecsin(0);
  await canli(u, false); // yayın kayıttan önce
  expect(mockApiGet).toHaveBeenCalledTimes(2);
  expect(aktifYazisi(u)).not.toBeNull(); // kayıt henüz kapanmadı
  mockYanit = [SEANS(2, "stopped"), SEANS(1)];
  await gecsin(YARIM_DK);
  expect(aktifYazisi(u)).toBeNull();
  expect(u.queryByTestId("hasta-sayfasi-seans-2")).not.toBeNull();
  const once = mockApiGet.mock.calls.length;
  await gecsin(YARIM_DK * 3);
  expect(mockApiGet).toHaveBeenCalledTimes(once);
  u.unmount();
});

it("KRİTİK: kayıt geç kapanırsa (birkaç tur 'active') yineleme sürer; sayfa kapanınca istek kalmaz", async () => {
  const u = render(<Sayfa />);
  await gecsin(0);
  await canli(u, false);
  await gecsin(YARIM_DK * 2);
  expect(mockApiGet).toHaveBeenCalledTimes(4);
  expect(aktifYazisi(u)).not.toBeNull();
  u.unmount();
  await gecsin(YARIM_DK * 3);
  expect(mockApiGet).toHaveBeenCalledTimes(4);
});

it("KARŞIT: bu hastanın süren satırı yoksa (başka hastanınki sürüyor olsa da) yineleme YOK", async () => {
  mockYanit = [SEANS(9, "active", "h2"), SEANS(1)];
  const u = render(<Sayfa />);
  await gecsin(YARIM_DK * 3);
  expect(u.queryByTestId("hasta-sayfasi-seans-1")).not.toBeNull();
  expect(mockApiGet).toHaveBeenCalledTimes(1);
  u.unmount();
});
