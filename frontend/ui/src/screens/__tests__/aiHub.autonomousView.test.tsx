// Author: mertaygn, cglrgrkn
/**
 * PARK edilmiş otonom görünüm (UX-029: anahtarı üründe gizli, config/fgsAutonomous.ts). Canlı kameraya anahtar AÇIKKEN geçilirse ekran, anahtar
 * kapanana dek SUNUCU kamerasını gösterir ve ne gösterdiğini dürüst söyler: donmuş kareye "aktif", hazırlık önizlemesine "sürülüyor" DEMEZ.
 * Görünüm yalnız o çizimde vardır: aynı anda yönlendirme iletisi çıkar, anahtar kapanır (`aiHubAutoApprovalGate`) → ekran iletinin anında okunur.
 */
type Kare = { imageBase64?: string; organName?: string; detected?: boolean; reliability?: number; eField?: number; remainingSec?: number; preview?: boolean };
let mockVeri: Kare | null = null;
let mockTaze = true;
let mockAninda: () => void = () => undefined;
jest.mock("@/components/ui/ToastProvider", () => {
  const showToast = () => mockAninda();
  return { useToast: () => ({ showToast }) };
});
jest.mock("@/config/fgsAutonomous", () => ({ FGS_OTONOM_DUGMELERI_GORUNUR: true }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: true }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: () => undefined, selectedPatient: { id: "o1", name: "Boncuk" } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: mockTaze, aiVisionData: mockVeri }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: unknown }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Image, StyleSheet } from "react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { colors } from "@/theme/tokens";
import { actionButton, isModuleOpen } from "./aiHubNavigation";

type Node = ReturnType<typeof screen.getByTestId>;

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

interface An { metinler: string[]; satirlar: string[]; kareler: string[]; uyariNoktasi: boolean; telefonKamerasi: boolean }

beforeEach(() => {
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "{}", headers: { get: () => "application/json" } })) as unknown as typeof fetch;
});

/** Anahtar açıkken canlı kameraya geçilen AN; dönüşte anahtar kapanmış, telefon kamerası gelmiştir. */
async function otonomAni(veri: Kare | null, taze = true): Promise<An> {
  mockVeri = veri;
  mockTaze = taze;
  const anlar: An[] = [];
  const u = render(<AiHubScreen />);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.modul.yuzAgrisi.ad"))); });
  expect(isModuleOpen(u, T("ai.modul.yuzAgrisi.ad"))).toBe(true);
  await act(async () => { fireEvent.press(u.getByLabelText(T("ai.otonom.etiket"))); });
  mockAninda = () => {
    anlar.push({
      metinler: screen.queryAllByText(/./).map((n) => [n.props.children].flat().join("")),
      satirlar: screen.root.findAll((n: Node) => typeof n.type === "string" && typeof n.props.accessibilityLabel === "string").map((n: Node) => n.props.accessibilityLabel),
      kareler: screen.UNSAFE_queryAllByType(Image).map((n) => String((n.props.source as { uri?: string }).uri)),
      uyariNoktasi: screen.root.findAll((n: Node) => typeof n.type === "string" && (StyleSheet.flatten(n.props.style) as { width?: number; height?: number; backgroundColor?: string } | undefined)?.backgroundColor === colors.warn && (StyleSheet.flatten(n.props.style) as { width?: number }).width === (StyleSheet.flatten(n.props.style) as { height?: number }).height).length > 0,
      telefonKamerasi: screen.queryByTestId("canli-onizleme-tam") !== null,
    });
  };
  await act(async () => { fireEvent.press(actionButton(u, T("ai.gorsel.canliKamera"))); });
  mockAninda = () => undefined;
  expect(anlar).toHaveLength(1);
  expect(u.getByLabelText(T("ai.otonom.etiket")).props.accessibilityState?.checked).toBe(false);
  expect(u.queryByTestId("canli-onizleme-tam")).not.toBeNull();
  await act(async () => { fireEvent.press(actionButton(u, T("ai.gorsel.canliyiDurdur"))); });
  return anlar[0];
}

const TAM: Kare = { imageBase64: "U1VOVUNV", organName: "Böbrek", detected: true, reliability: 0.8, eField: 1.234, remainingSec: 125 };

it("güncel sunucu karesi: 'aktif' rozeti, ölçülen değerler ve 'güncelleniyor'; telefon kamerası çizilmez", async () => {
  const an = await otonomAni(TAM);
  expect(an.telefonKamerasi).toBe(false);
  expect(an.kareler).toEqual(["data:image/jpeg;base64,U1VOVUNV"]);
  expect(an.metinler).toEqual(expect.arrayContaining([T("ai.otonom.aktifRozet"), T("ai.otonom.canliSonuc"), T("ai.otonom.guncelleniyor"), T("ai.otonom.sunucuKamerasiNotu")]));
  expect(an.uyariNoktasi).toBe(false);
  expect(an.satirlar).toEqual(expect.arrayContaining([
    `${T("ai.otonom.hedefOrgan")} · Böbrek`, `${T("ai.otonom.lokalizasyonGuveni")} · ${T("ai.ortak.yuzde", { deger: "80" })}`,
    `${T("ai.otonom.eAlan")} · 1.23`, `${T("ai.otonom.kalanSure")} · ${T("ai.otonom.kalanDakika", { dk: 2 })}`,
  ]));
});

it("KRİTİK: yayın durduysa donmuş kareye 'aktif' / 'güncelleniyor' DENMEZ; güncel olmadığı söylenir", async () => {
  const an = await otonomAni(TAM, false);
  expect(an.metinler).toEqual(expect.arrayContaining([T("ai.otonom.yayinDurdu"), `${T("ai.otonom.yayinDurduUyari")} ${T("ai.otonom.yayinDurduNot")}`]));
  expect(an.metinler).not.toContain(T("ai.otonom.aktifRozet"));
  expect(an.metinler).not.toContain(T("ai.otonom.guncelleniyor"));
  expect(an.uyariNoktasi).toBe(true);
});

it("KRİTİK: AI Pro hazırlık önizlemesinde bobinin SÜRÜLMEDİĞİ söylenir", async () => {
  const an = await otonomAni({ ...TAM, preview: true });
  expect(an.metinler).toEqual(expect.arrayContaining([T("ai.otonom.onizlemeRozet"), T("ai.otonom.onizleme")]));
  expect(an.metinler).not.toContain(T("ai.otonom.aktifRozet"));
  expect(an.metinler).not.toContain(T("ai.otonom.guncelleniyor"));
  expect(an.uyariNoktasi).toBe(true);
});

it("organ bulunamadıysa söylenir; gelmeyen ölçü satırı uydurulmaz", async () => {
  const an = await otonomAni({ imageBase64: "QQ==", detected: false });
  expect(an.satirlar).toContain(`${T("ai.otonom.hedefOrgan")} · — · ${T("ai.otonom.konumlandirilamadi")}`);
  for (const ad of ["lokalizasyonGuveni", "eAlan", "kalanSure"]) expect(an.metinler).not.toContain(T(`ai.otonom.${ad}`));
});

it("sunucudan kare gelmediyse 'bekleniyor' yazar; sonuç paneli yok, telefon kamerası onun yerine geçmez", async () => {
  const an = await otonomAni(null);
  expect(an.metinler).toContain(T("ai.otonom.sunucuKamerasiBekleniyor"));
  expect(an.metinler).not.toContain(T("ai.otonom.canliSonuc"));
  expect(an.kareler).toEqual([]);
  expect(an.telefonKamerasi).toBe(false);
});
