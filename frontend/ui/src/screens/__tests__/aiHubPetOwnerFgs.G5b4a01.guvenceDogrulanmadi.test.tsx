// Author: mertaygn, cglrgrkn
/**
 * INC-B-34 (2) G5b4a-01 (erken inceleme B:G5b-4a; istem 136B G5b-4a2 — Y688). ÖLÇÜLEN (r243/b 05881f5c): UX-054 ev sahibi FGS kartının İLK
 * satırı ("🙂 Belirgin ağrı işareti yok", büyük, yeşil) `nokta_gorunurlugu_dogrulanmadi`ya bakmıyordu; D1.E09 örtü uyarısı puanın ALTINDA,
 * küçük ve soluk kalıyordu — kartın en baskın öğesi uyarısız güvence. Sevk edilen modelde alan yüzü bulunan HER yanıtta true.
 * SÖZLEŞME: noktalar doğrulanmadıysa "ağrı yok" ilk satırı nötr ("ℹ️ … yüz tam doğrulanamadı", yeşil DEĞİL), uyarı başlığın HEMEN altında
 * (puandan ÖNCE) ve soluk değil; ağrı bantlarında başlık AYNEN, uyarı yine üstte; doğrulandıysa 🙂 güvence AYNEN.
 * INC-B-37 (2) (B-G5b-4a2 DOG-A / R1 / PUI-1): ilk satır nötrleşmişti ama hemen altındaki ÖNERİ kutusu "Oldukça rahat görünüyor!" demeyi
 * sürdürüyordu → doğrulanmadıysa öneri de güvence vermez (tek başına "iyi" demez, davranış değişirse hekim); ağrı bantlarında AYNEN.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  aiHataMesaji: jest.fn(() => "hata"),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api" } }));
jest.mock("@/components/ui/ToastProvider", () => {
  const fn = jest.fn();
  return { useToast: () => ({ showToast: fn }), __toast: fn };
});
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "pet_owner", hasAiHub: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "s@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "s@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "s@x.com" }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Pamuk" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///kedi.jpg" }] })),
  launchCameraAsync: jest.fn(),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "QUJD" })),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { StyleSheet } from "react-native";
import { colors } from "@/theme/tokens";

function duz(d: any): string {
  if (d == null || typeof d === "boolean") return "";
  if (typeof d === "string" || typeof d === "number") return String(d);
  if (Array.isArray(d)) return d.map(duz).join("");
  const ic = (d.children || []).map(duz).join("");
  return d.type === "Text" ? ic : ` ${ic} `;
}

async function sahipAnalizi(ek: object) {
  (global as any).fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      status: "success", detected: true, fgs_total: 0, pain_level: "None",
      raw_fgs: { action_units: {} }, action_units: {}, hw_status: "idle", hw_params: {}, ...ek,
    }),
  }));
  const u = render(<AiHubScreen />);
  if (u.queryAllByText("Galeriden Seç").length === 0) {
    await act(async () => { fireEvent.press(u.getAllByText("Yeni Fotoğraf")[0]); });
  }
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
  await act(async () => {});
  expect((global as any).fetch.mock.calls.filter((c: any[]) => String(c[0]).endsWith("/ai/vision/landmark"))).toHaveLength(1);
  return u;
}
const ozet = (u: ReturnType<typeof render>) => u.getByTestId("pet-fgs-ozet");
const ozetMetni = (u: ReturnType<typeof render>) => duz(ozet(u).props.children);
const oneri = (u: ReturnType<typeof render>) => duz(u.getByTestId("pet-fgs-oneri").props.children);
const ozetRengi = (u: ReturnType<typeof render>) => StyleSheet.flatten(ozet(u).props.style)?.color;
/** Uyarı puan satırından ÖNCE mi (ekran sırası). */
const uyariPuandanOnce = (u: ReturnType<typeof render>) => {
  const m = duz(u.toJSON());
  const i = m.indexOf("bir bölge örtülüyse puan yanıltıcı");
  return i >= 0 && i < m.indexOf("Ağrı puanı");
};

it("KRİTİK G5b4a-01: FGS 0 + noktalar doğrulanmadı → ilk satır NÖTR ('Belirgin ağrı işareti yok' YOK, yeşil DEĞİL); uyarı puandan ÖNCE, soluk değil", async () => {
  const u = await sahipAnalizi({ nokta_gorunurlugu_dogrulanmadi: true });
  expect(ozetMetni(u)).toBe("Ağrı işareti görülmedi — ancak yüz tam doğrulanamadı");
  expect(ozetRengi(u)).not.toBe(colors.success);
  expect(uyariPuandanOnce(u)).toBe(true);
  expect(oneri(u)).toBe(
    "Bu fotoğrafta ağrı işareti görülmedi; bu sonuç tek başına dostunuzun iyi olduğunu göstermez. İştahında, hareketinde ya da davranışında değişiklik görürseniz veteriner hekiminize danışın.",
  );
  expect(duz(u.toJSON())).not.toMatch(/rahat görünüyor/i); // kartın HİÇBİR yerinde güvence cümlesi
  expect(StyleSheet.flatten(u.getByTestId("pet-fgs-nokta-uyarisi").props.style)?.color).not.toBe(colors.textMuted);
});

it("KRİTİK G5b4a-01: ağrılı bantta (FGS 4) başlık AYNEN, uyarı yine puandan ÖNCE", async () => {
  const u = await sahipAnalizi({ fgs_total: 4, pain_level: "Moderate", nokta_gorunurlugu_dogrulanmadi: true });
  expect(ozetMetni(u)).toBe("Ağrı belirtisi — veterinerinizi arayın");
  expect(oneri(u)).toContain("Orta derecede ağrı veya stres belirtileri tespit edildi!"); // INC-B-37 (2): yalnız "ağrı yok" bandı nötrleşir
  expect(uyariPuandanOnce(u)).toBe(true);
});

it("KARŞIT: noktalar DOĞRULANDI (FGS 0) → 'Belirgin ağrı işareti yok', uyarı YOK", async () => {
  const u = await sahipAnalizi({ nokta_gorunurlugu_dogrulanmadi: false });
  expect(ozetMetni(u)).toBe("Belirgin ağrı işareti yok");
  expect(oneri(u)).toContain("Oldukça rahat görünüyor!");
  expect(ozetRengi(u)).toBe(colors.text); // ayrım SÖZDE: hiçbir bantta renk güvence vermez
  expect(u.queryByTestId("pet-fgs-nokta-uyarisi")).toBeNull();
});

it("KARŞIT: yüz yok → nötr cümle de uyarı da YOK (tespitYok başlığı)", async () => {
  const u = await sahipAnalizi({ detected: false, fgs_total: null, nokta_gorunurlugu_dogrulanmadi: true });
  expect(ozetMetni(u)).toBe("Yüz net görünmüyor — karşıdan çekin");
  expect(u.queryByTestId("pet-fgs-nokta-uyarisi")).toBeNull();
});
