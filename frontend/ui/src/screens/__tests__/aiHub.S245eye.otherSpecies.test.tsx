// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz bulguları R2-40, R2-44: seçili hasta köpekken kedi sesi, kedi organı ve kedi yüzü analizleri; seçili örnek fantomken petri analizi
 * uyarısız açılıyordu. Artık analizin hangi tür için hazırlandığı üstünde yazar; analiz engellenmez.
 */
let mockMode = "veterinarian";
let mockPatient: { id: string; name: string; species?: string };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(), selectedPatient: mockPatient }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({ useAudioRecorder: () => ({ uri: null }), RecordingPresets: { HIGH_QUALITY: {} } }));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" } }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-file-system/legacy", () => ({}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { AiHubScreen } from "@/screens/AiHubScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
let no = 0;
async function open(mode: string, module: string, species?: string) {
  mockMode = mode;
  mockPatient = { id: `eye-${(no += 1)}`, name: "Duman", species };
  const u = render(<AiHubScreen />);
  await act(async () => {});
  if (!u.queryByLabelText(T(`ai.modul.${module}.ad`))) fireEvent.press(u.getByTestId("gelismis-moduller"));
  fireEvent.press(u.getByLabelText(T(`ai.modul.${module}.ad`)));
  await act(async () => {});
  expect(u.queryByTestId("modul-geri")).not.toBeNull(); // uyarı analizi engellemez
  return u;
}

it.each([
  ["veterinarian", "kediSesi", "Köpek", "kedi", "Köpek"],
  ["veterinarian", "kediOrgan", "Dog", "kedi", "Köpek"],
  ["veterinarian", "yuzAgrisi", "Tavşan", "kedi", "Tavşan"],
  ["veterinarian", "segmentasyon", "Köpek", "kedi", "Köpek"],
  ["veterinarian", "hastalik", "Köpek", "kedi", "Köpek"], // model 18 kedi hastalığını tanır (`inference_cat_disease.py`)
  ["veterinarian", "termal", "Köpek", "kedi", "Köpek"],
  ["veterinarian", "retikulosit", "Köpek", "kedi", "Köpek"],
  ["researcher", "petriKuyu", "Fantom", "petri", "Fantom"],
  ["researcher", "fantomTumor", "Petri", "fantom", "Petri"],
])("KRİTİK: %s · %s · seçili kayıt %s → analizin hangi tür için hazırlandığı yazar", async (mode, module, species, key, shown) => {
  const u = await open(mode, module, species);
  expect(u.queryByText(T(`ai.hub.baskaTur.${key}`, { ad: "Duman", tur: shown }))).not.toBeNull();
});

it.each([
  ["veterinarian", "kediSesi", "Kedi"],
  ["veterinarian", "kediSesi", undefined], // türü yazılmamış
  ["researcher", "petriKuyu", "Petri"],
  ["researcher", "petriKuyu", "HeLa hücresi"], // araştırmanın serbest türü: uymadığı bilinmiyor
])("KARŞIT: %s · %s · %s → uyarı yok", async (mode, module, species) => {
  expect((await open(mode, module, species)).queryByTestId("modul-baska-tur")).toBeNull();
});
