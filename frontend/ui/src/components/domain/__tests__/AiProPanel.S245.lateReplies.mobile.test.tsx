// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #53 / 57 — TELEFON: hazırlık telefonun kendi kare akışıdır. Hasta değişince akış durur, önceki hastanın ölçümü silinir; yoldaki kare,
 * öneri ve yeniden konumlama yanıtı yeni hastanın ekranına yazılmaz.
 */
let mockDurum: Record<string, unknown> = { active: false };
const OK = { status: "success" };
const ONERI = { proposalId: "p1", specs: { model: "kedi", organ_id: 0, duration_minutes: 20 }, meta: {} };
const mockPost = jest.fn(async (_yol: string, _govde?: unknown): Promise<unknown> => OK);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => mockDurum),
  apiPost: (yol: string, govde: unknown) => mockPost(yol, govde),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "tel-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return {
    CameraView: React2.forwardRef((_p: unknown, ref: unknown) => {
      React2.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ base64: "AAAA" }) }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import { AppNavProvider, type SelectedPatient, useAppNav } from "@/context/AppNavContext";
import { platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const PAMUK: SelectedPatient = { id: "h-pamuk", name: "Pamuk" };
const MIA: SelectedPatient = { id: "h-mia", name: "Mia" };
const KARE = { ...OK, detected: true, catDetected: true, reliability: 0.9, image_base64: "QUJD" };
let nav: ReturnType<typeof useAppNav>;
let goster = true;
let ciz: (g: boolean) => Promise<void>;
function Tasiyici() {
  nav = useAppNav();
  if (!goster) return null;
  return <AiProPanel patientName={nav.selectedPatient?.name ?? ""} kullaniciKipi="veterinarian" />;
}
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k) => k[0] === yol);
const ilerlet = async (sn: number) => {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
const sec = (h: SelectedPatient | null) => act(async () => { nav.setSelectedPatient(h); });
const baslat = () => act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom seansı başlat")); });
const hazirlikta = () => screen.queryByTestId("ai-pro-hazirlik-durdur") !== null;
const pencere = () => screen.queryByLabelText("Yapay zekâ seans önerisi onay penceresi") !== null;
let kare: () => unknown = () => KARE;
/** `yol`a giden ilk istek testin elinde bekler. */
function askida(yol: string) {
  let coz: (v: unknown) => void = () => undefined;
  mockPost.mockImplementation((y) => (y === yol ? new Promise((r) => { coz = r; }) : Promise.resolve(y === "/ai/pro/propose" ? ONERI : OK)));
  return (v: unknown) => act(async () => { coz(v); await Promise.resolve(); });
}

const gercekFetch = global.fetch;
beforeEach(async () => {
  jest.useFakeTimers();
  mockDurum = { active: false };
  kare = () => ({ ...KARE, detected: false });
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => kare() })) as unknown as typeof fetch;
  mockPost.mockReset().mockImplementation(async (y) => (y === "/ai/pro/propose" ? ONERI : OK));
  (platformAlert as jest.Mock).mockClear();
  goster = true;
  const kabuk = () => <AppNavProvider navigateTo={() => {}} profil="veterinarian"><Tasiyici /></AppNavProvider>;
  const u = render(kabuk());
  ciz = (g) => act(async () => { goster = g; u.rerender(kabuk()); });
  await act(async () => {});
  await sec(PAMUK);
});
afterEach(() => { global.fetch = gercekFetch; jest.useRealTimers(); });

it("KRİTİK: hazırlık sürerken hasta değişir → kare akışı durur, görüntü ve ölçüm silinir, nedeni yazar; sunucuya web komutu gitmez", async () => {
  await baslat();
  await ilerlet(4);
  expect(JSON.stringify(screen.toJSON())).toContain("QUJD");
  await sec(MIA);
  expect(hazirlikta()).toBe(false);
  expect(screen.getByTestId("aipro-hazirlik-notu")).toHaveTextContent(/Hasta değiştiği için/);
  expect(JSON.stringify(screen.toJSON())).not.toContain("QUJD");
  expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  const once = (global.fetch as jest.Mock).mock.calls.length;
  await ilerlet(5);
  expect((global.fetch as jest.Mock).mock.calls).toHaveLength(once);
});

it("KRİTİK SIRA: önceki hastanın yoldaki karesi yeni hazırlıkta sonradan gelir → sayılmaz, çizilmez", async () => {
  let coz: (v: unknown) => void = () => undefined;
  (global.fetch as jest.Mock).mockImplementationOnce(() => new Promise((r) => { coz = r; }));
  await baslat();
  await ilerlet(2);
  await sec(MIA);
  await baslat();
  await act(async () => { coz({ ok: true, json: async () => ({ ...KARE, image_base64: "RVNLSQ" }) }); await Promise.resolve(); await Promise.resolve(); });
  expect(JSON.stringify(screen.toJSON())).not.toContain("RVNLSQ");
});

it("KRİTİK SIRA: öneri yoldayken hasta değişir → dönen öneri pencere açmaz", async () => {
  kare = () => ({ ...KARE });
  const yanitla = askida("/ai/pro/propose");
  await baslat();
  await ilerlet(5);
  expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
  await sec(MIA);
  await yanitla(ONERI);
  expect(pencere()).toBe(false);
});

it("KRİTİK SIRA: başlatma (konum isteği) yoldayken hasta değişir → yeni hasta için hazırlık başlamaz", async () => {
  const yanitla = askida("/ai/pro/calibrate");
  await baslat();
  await sec(MIA);
  await yanitla(OK);
  expect(hazirlikta()).toBe(false);
});

it("KRİTİK SIRA: pencere X ile kapanır, sürdürme isteği yoldayken hasta değişir → hazırlık yeniden başlamaz", async () => {
  kare = () => ({ ...KARE });
  await baslat();
  await ilerlet(5);
  expect(pencere()).toBe(true);
  const yanitla = askida("/ai/pro/calibrate");
  await act(async () => { fireEvent.press(screen.getByLabelText("Kapat")); });
  await sec(MIA);
  await yanitla(OK);
  expect(hazirlikta()).toBe(false);
});

it("KRİTİK SIRA: «Yeniden Konumla» yoldayken hasta değişir → yeni hasta için hazırlık başlamaz, eski isteğin hatası yazılmaz", async () => {
  await baslat();
  await ilerlet(2);
  const yanitla = askida("/ai/pro/calibrate");
  await act(async () => { fireEvent.press(screen.getByLabelText(/yeniden konumla/i)); });
  await sec(MIA);
  await yanitla(null);
  expect(hazirlikta()).toBe(false);
  expect(platformAlert).not.toHaveBeenCalled();
});

it("KARŞIT: hasta aynıyken konum bulunduktan sonra yeniden konumlanınca önceki ölçüm ve görüntü silinir, hazırlık sürer", async () => {
  kare = () => ({ ...KARE });
  askida("/ai/pro/propose"); // öneri yolda: pencere açılmaz
  await baslat();
  await ilerlet(5);
  expect(JSON.stringify(screen.toJSON())).toContain("QUJD"); // ön-doğrulama
  await act(async () => { fireEvent.press(screen.getByLabelText(/yeniden konumla/i)); });
  expect(JSON.stringify(screen.toJSON())).not.toContain("QUJD");
  expect(hazirlikta()).toBe(true);
});

it("KARŞIT: hasta aynıyken «Yeniden Konumla» yanıtı hazırlığı sürdürür, kareler akmaya devam eder", async () => {
  await baslat();
  await ilerlet(2);
  await act(async () => { fireEvent.press(screen.getByLabelText(/yeniden konumla/i)); });
  expect(hazirlikta()).toBe(true);
  const once = (global.fetch as jest.Mock).mock.calls.length;
  await ilerlet(4);
  expect((global.fetch as jest.Mock).mock.calls.length).toBeGreaterThan(once);
});

it("İNC A-1 KRİTİK: hazırlık sürerken çıkılıp hasta değişir, bilgisayarda hazırlık sürer → telefon onu durdurmaz, benimsemez", async () => {
  await baslat();
  await ilerlet(3);
  await ciz(false);
  await sec(MIA);
  mockDurum = { active: false, hazirlikActive: true, model: "kedi", hazirlikKimligi: { patient_id: "h-pamuk", client_mode: "veterinarian" } };
  await ciz(true);
  await ilerlet(7);
  expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  expect(hazirlikta()).toBe(false);
});

it("İNC A-1 KARŞIT: telefonun hazırlığı sunucuda sürmez; durum yanıtındaki «hazırlık yok» ya da başkasınınki onu kesmez", async () => {
  await baslat();
  mockDurum = { active: false, hazirlikActive: false };
  await ilerlet(4);
  expect(hazirlikta()).toBe(true);
  mockDurum = { active: false, hazirlikActive: true, hazirlikKimligi: { patient_id: "h-boncuk", client_mode: "veterinarian" } };
  await ilerlet(4);
  expect(hazirlikta()).toBe(true);
});
