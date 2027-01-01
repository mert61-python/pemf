// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #42 — kabin kalibrasyonu HİÇ yapılmamış bilgisayarda öneri hiç gelmez. ÖNCE: ekran 120 sn boyunca ışığı, kamera açısını ve hayvanın
 * yerini suçluyordu; kullanıcı düzeltemeyeceği bir şeyi düzeltmeye çalışıyordu. SÖZLEŞME: sunucu `kapiEylemKodu: "kalibrasyon_yok"` gönderince
 * (kedide de) yalnız onun nedeni yazar; yerleştirme / ışık önerisi hiçbir yerde (şerit, süre sonu iletisi, yan not) yazmaz. Kod gelmezse eski davranış.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = {};
const mockPost = jest.fn(async (_yol: string, _g?: unknown, _y?: unknown, _s?: { onHttpError?: (d: number, x?: string) => void }): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: async (yol: string) => (yol === "/ai/hazirlik" ? { moduller: [{ modul: "petri_yolo", hazir: true }] } : mockDurum),
  apiPost: (yol: string, ...a: []) => mockPost(yol, ...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
let mockVision: Record<string, unknown> | undefined;
let mockBagli = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: mockBagli, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com" }),
}));
jest.mock("@/components/domain/CabinCameraCard", () => ({ CabinCameraCard: () => null }));
let mockKartKalibrasyonsuz = false;
jest.mock("@/components/domain/CabinCalibrationCard", () => {
  const React2 = require("react");
  return {
    CabinCalibrationCard: ({ onKalibrasyonYok }: { onKalibrasyonYok?: (yok: boolean) => void }) => {
      React2.useEffect(() => { onKalibrasyonYok?.(mockKartKalibrasyonsuz); }, [onKalibrasyonYok]);
      return null;
    },
  };
});
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { AppNavProvider, type SelectedPatient, useAppNav } from "@/context/AppNavContext";
import { platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const BOSTA = { active: false, localized: false };
let nav: ReturnType<typeof useAppNav>;
function Tasiyici({ profil }: { profil: "veterinarian" | "researcher" }) {
  nav = useAppNav();
  return (
    <AiProPanel patientName={nav.selectedPatient?.name ?? ""} secilebilirModeller={profil === "researcher" ? ["fantom", "petri"] : ["kedi"]} kullaniciKipi={profil} />
  );
}
function BaskaEkran() { nav = useAppNav(); return null; }
const Kabuk = ({ profil, goster = true }: { profil: "veterinarian" | "researcher"; goster?: boolean }) => (
  <AppNavProvider navigateTo={() => {}} profil={profil}>{goster ? <Tasiyici profil={profil} /> : <BaskaEkran />}</AppNavProvider>
);
const HASTA: SelectedPatient = { id: "h-1", name: "Pamuk" };
const bekle = async (ms = 3000) => {
  for (let t = 0; t < ms; t += 1000) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
const baslat = () => act(async () => { fireEvent.press(screen.getByLabelText(/^AI Pro otonom (seansı|deneyi) başlat$/)); });
const ekran = () => JSON.stringify(screen.toJSON());
async function ac(profil: "veterinarian" | "researcher", model?: RegExp) {
  const u = render(<Kabuk profil={profil} />);
  await act(async () => {});
  await act(async () => { nav.setSelectedPatient(HASTA); });
  if (model) await act(async () => { fireEvent.press(screen.getByLabelText(model)); });
  return u;
}
beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...BOSTA };
  mockVision = undefined;
  mockBagli = true;
  mockPost.mockReset().mockResolvedValue({ status: "success" });
  mockKartKalibrasyonsuz = false;
  (platformAlert as jest.Mock).mockClear();
});
afterEach(() => jest.useRealTimers());

const NEDEN = "Kabin kalibrasyonu yapılmamış — kurulumu yapan kişi yapmalı.";
const KALIBRASYONSUZ = { ...BOSTA, hazirlikActive: true, kapiEylemKodu: "kalibrasyon_yok", kapiEylem: NEDEN };
const ONERI_YAZILARI = /ışığı|ışık|ortasın|kamerayı|açı/i;
const serit = () => screen.getByTestId("aipro-hazirlik-metni").props.children ?? ekran();

describe.each([
  ["kedi (veteriner)", "veterinarian", undefined],
  ["petri", "researcher", /^Petri Kuyu/],
] as const)("#42 — %s", (_ad, profil, model) => {
  it("KRİTİK: tek neden yazar, ışık / yerleştirme önerisi yazmaz; gecikince ve süre dolunca da", async () => {
    await ac(profil, model);
    await baslat();
    mockDurum = { ...KALIBRASYONSUZ };
    await bekle();
    expect(screen.getAllByText(NEDEN, { exact: false })).toHaveLength(1);
    expect(serit()).toBeTruthy();
    await bekle(30000);
    expect(screen.getAllByText(NEDEN, { exact: false })).toHaveLength(1);
    const metin = ekran();
    for (const a of ["gecikmeIpucu", "gecikmeIpucuPetri", "gecikmeIpucuArastirma", "gecikmeIpucuKabin"]) expect(metin).not.toContain(i18n.t(`ai.pro.${a}` as never));
    expect(metin).not.toContain(i18n.t("ai.pro.hazirlikDurumu.surer")); // «Konum ölçülüyor»
    await bekle(100000);
    expect(platformAlert).toHaveBeenCalledTimes(1);
    const [baslik, govde] = (platformAlert as jest.Mock).mock.calls[0];
    expect(baslik).toBe("Konumlandırma tamamlanamadı");
    expect(govde).toContain(NEDEN);
    expect(govde).not.toMatch(ONERI_YAZILARI);
  });

  it.each(["kalibrasyon_bozuk", "kalibrasyon_kamera_oynamis", "kalibrasyon_kamera_farkli"])("%s: yalnız sunucunun nedeni yazar, süre dolunca da", async (kod) => {
    await ac(profil, model);
    await baslat();
    mockDurum = { ...KALIBRASYONSUZ, kapiEylemKodu: kod, kapiEylem: "Kabin kalibrasyonu okunamadı." };
    await bekle(30000);
    expect(screen.getAllByText("Kabin kalibrasyonu okunamadı.")).toHaveLength(1);
    for (const a of ["gecikmeIpucu", "gecikmeIpucuPetri", "gecikmeIpucuArastirma", "gecikmeIpucuKabin"]) expect(ekran()).not.toContain(i18n.t(`ai.pro.${a}` as never));
    await bekle(100000);
    expect((platformAlert as jest.Mock).mock.calls[0][1]).not.toMatch(ONERI_YAZILARI);
  });

  it("SIRA (geç gelen veri): neden sonradan gelince yazar, kalibrasyon yapılınca kalkar", async () => {
    await ac(profil, model);
    await baslat();
    mockDurum = { ...BOSTA, hazirlikActive: true };
    await bekle();
    expect(ekran()).not.toContain(NEDEN);
    mockDurum = { ...KALIBRASYONSUZ };
    await bekle();
    expect(ekran()).toContain(NEDEN);
    mockDurum = { ...BOSTA, hazirlikActive: true, kapiEylemKodu: "", kapiEylem: "" };
    await bekle();
    expect(ekran()).not.toContain(NEDEN);
    mockDurum = { ...BOSTA, hazirlikActive: true };
    await bekle(130000);
    expect((platformAlert as jest.Mock).mock.calls[0][1]).toMatch(ONERI_YAZILARI); // KARŞIT: kalibrasyon varken yerleştirme önerisi kalır
    expect((platformAlert as jest.Mock).mock.calls[0][1]).not.toContain(NEDEN);
  });
});

it("KRİTİK (petri): kart da «kalibre edilmedi» diyorsa aynı neden hazırlıkta iki kez yazmaz; hazırlık yokken kartınki kalır", async () => {
  mockKartKalibrasyonsuz = true;
  await ac("researcher", /^Petri Kuyu/);
  expect(screen.getByTestId("aipro-kalibrasyon-yok")).toBeTruthy();
  await baslat();
  expect(screen.getByTestId("aipro-kalibrasyon-yok")).toBeTruthy(); // sunucunun nedeni henüz gelmedi
  mockDurum = { ...KALIBRASYONSUZ, method: "sabit_duzlem" };
  await bekle();
  expect(screen.queryByTestId("aipro-kalibrasyon-yok")).toBeNull();
  expect(screen.getAllByText(NEDEN, { exact: false })).toHaveLength(1);
  expect(screen.queryByTestId("kalibrasyon-rozeti-duzlem-kotu")).toBeNull(); // rozet de aynı nedeni üçüncü kez yazmaz
});

it("fiziksel başka neden (kamera oynamış) eskisi gibi kendi metnini ve düğmesini gösterir", async () => {
  await ac("researcher", /^Petri Kuyu/);
  await baslat();
  mockDurum = { ...BOSTA, hazirlikActive: true, method: "sabit_duzlem", kapiEylemKodu: "kamera_oynamis", kapiEylem: "Kamera oynamış." };
  await bekle();
  expect(screen.getByTestId("aipro-isaret-denetle")).toBeTruthy();
});
