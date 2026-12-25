// Author: mertaygn, cglrgrkn
/**
 * INC-D-73 (5) (Y715 · erken inceleme D:G6a2) — AÇIK hasta sayfasında "Son seanslar" bayat kalmaz (GEÇ GELEN VERİ).
 * KUSUR: liste yalnız sayfa açılınca isteniyordu → bağlantı yokken açılan sayfa "Seanslar yüklenemedi"de kalıyor, sayfa açıkken biten seans
 * görünmüyordu; yeniden deneme yolu yoktu. KURAL (Seans Geçmişi `sessizTazele` deseni): bağlantı gelince ve canlı seans AKTİF → BİTTİ
 * olunca liste SESSİZ yenilenir (çark yok); okunamayan yenileme eldeki listeyi SİLMEZ; hata satırında "Tekrar Dene".
 * Web: sürüş sırasında pencere açık kalır (native'de kapanır — INC-D-68). GERÇEK: HastaSayfasi. SAHTE: ağ, canlı durum.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { ActivityIndicator, Platform } from "react-native";

type Yanit = unknown[] | null;
let cozucu: ((v: Yanit) => void)[] = [];
const mockApiGet = jest.fn((..._a: unknown[]) => new Promise<Yanit>((c) => { cozucu.push(c); }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
let mockBagli = true;
let mockAktif = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { stm: "online", coils: [{ id: 1, running: mockAktif }], activeTreatment: { isActive: mockAktif } }, wsConnected: mockBagli, donanimBelirsiz: false,
  }),
}));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));

import { HastaSayfasi } from "@/components/domain/HastaSayfasi";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SEANS = (id: number, durum = "completed") => ({
  id, patient_name: "Mia", patient_uuid: "h1", session_date: "2026-12-21", start_time: "10:00:00", session_status: durum, operator_email: "a@x.com",
  duration_minutes: 20, treatment_duration: "20",
});
const bos = () => undefined;
const Sayfa = ({ seanslar = true }: { seanslar?: boolean }) => (
  <HastaSayfasi id="h1" ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }}
    onTumSeanslar={seanslar ? bos : undefined} onDuzenle={bos} onSil={bos} onClose={bos} />
);
type Ekran = ReturnType<typeof render>;
const canli = async (u: Ekran, d: { bagli?: boolean; aktif?: boolean }, seanslar = true) => {
  mockBagli = d.bagli ?? mockBagli;
  mockAktif = d.aktif ?? mockAktif;
  await act(async () => { u.rerender(<Sayfa seanslar={seanslar} />); });
};
const yanitla = (i: number, v: Yanit) => act(async () => { cozucu[i](v); });
const satirlar = (u: Ekran) => u.queryAllByTestId(/^hasta-sayfasi-seans-/).map((x) => String(x.props.testID).replace("hasta-sayfasi-seans-", ""));
const HATA = () => T("hasta.sayfa.seanslarYuklenemedi");

const eskiOS = Platform.OS;
beforeAll(() => { Platform.OS = "web"; });
afterAll(() => { Platform.OS = eskiOS; });
beforeEach(() => { cozucu = []; mockApiGet.mockClear(); mockBagli = true; mockAktif = false; });

it("KRİTİK SIRA: bağlantı yokken açılan sayfa 'yüklenemedi' der → bağlantı GELİNCE liste kendiliğinden gelir", async () => {
  mockBagli = false;
  const u = render(<Sayfa />);
  await yanitla(0, null);
  expect(u.queryByText(HATA())).not.toBeNull();
  await canli(u, { bagli: true });
  expect(cozucu).toHaveLength(2);
  await yanitla(1, [SEANS(1)]);
  expect(satirlar(u)).toEqual(["1"]);
  expect(u.queryByText(HATA())).toBeNull();
});

it("KRİTİK SIRA: sayfa açıkken canlı seans BİTİNCE liste SESSİZ yenilenir (çark yok, eski satırlar durur) — 'Aktif' kalmaz", async () => {
  const u = render(<Sayfa />);
  await yanitla(0, [SEANS(2, "active"), SEANS(1)]);
  await canli(u, { aktif: true });
  expect(cozucu).toHaveLength(1); // başlangıç yenileme değildir
  await canli(u, { aktif: false });
  expect(cozucu).toHaveLength(2);
  expect(u.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(0);
  expect(satirlar(u)).toEqual(["2", "1"]);
  await yanitla(1, [SEANS(2), SEANS(1)]);
  expect(u.queryByText(new RegExp(T("seans.durum.active")))).toBeNull();
  await canli(u, {}); // durum değişmeden yeniden çizim istek ATMAZ
  expect(cozucu).toHaveLength(2);
});

it("KRİTİK SIRA: okunamayan sessiz yenileme eldeki listeyi SİLMEZ; eski isteğin GEÇ yanıtı yenisini ezmez", async () => {
  const u = render(<Sayfa />);
  await canli(u, { bagli: false });
  await canli(u, { bagli: true });
  expect(cozucu).toHaveLength(2);
  await yanitla(1, [SEANS(3), SEANS(1)]);
  await yanitla(0, [SEANS(1)]); // ilk istek sonradan döndü
  expect(satirlar(u)).toEqual(["3", "1"]);
  await canli(u, { bagli: false });
  await canli(u, { bagli: true });
  await yanitla(2, null);
  expect(satirlar(u)).toEqual(["3", "1"]);
  expect(u.queryByText(HATA())).toBeNull();
});

it("KRİTİK: hata satırında 'Tekrar Dene' — basınca çark, sonra liste", async () => {
  const u = render(<Sayfa />);
  await yanitla(0, null);
  await act(async () => { fireEvent.press(u.getByText(T("ortak.tekrarDene"))); });
  expect(u.queryByText(HATA())).toBeNull();
  expect(u.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(1);
  expect(cozucu).toHaveLength(2);
  await yanitla(1, [SEANS(1)]);
  expect(satirlar(u)).toEqual(["1"]);
});

it("KARŞIT (ev sahibi): seans bölümü verilmeyen sayfa bağlantı / seans değişiminde de seans İSTEMEZ (sızmaz)", async () => {
  mockBagli = false;
  const u = render(<Sayfa seanslar={false} />);
  await canli(u, { bagli: true, aktif: true }, false);
  await canli(u, { aktif: false }, false);
  expect(mockApiGet).not.toHaveBeenCalled();
});
