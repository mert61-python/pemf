// Author: mertaygn, cglrgrkn
/** 2.4.5 #21 — AI modülü açıkken geri tuşu Ana Ekran'a atıyordu; artık modül listesine döner. Liste açıkken tuş kabuğundur. */
let mockMode: "veterinarian" | "pet_owner" = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(), selectedPatient: { id: "s245-21", name: "Pamuk" } }),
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
import { SubPageProvider, type SubPage } from "@/context/SubPageContext";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { isModuleOpen } from "./aiHubNavigation";

let page: SubPage | null = null;
const show = async () => {
  page = null;
  const u = render(<SubPageProvider value={(p) => { page = p; }}><AiHubScreen /></SubPageProvider>);
  await act(async () => {});
  return u;
};

it("KRİTİK: modül açılınca geri tuşu listeye döner; dönünce tuş kabuğa bırakılır", async () => {
  mockMode = "veterinarian";
  const u = await show();
  expect(page).toBeNull();
  const name = i18n.t("ai.modul.hastalik.ad" as never) as string;
  fireEvent.press(u.getByLabelText(name));
  expect(isModuleOpen(u, name)).toBe(true);
  expect(page).toEqual({ title: null, onBack: expect.any(Function) });
  act(() => page!.onBack());
  expect([isModuleOpen(u, name), page]).toEqual([false, null]);
});

it("ev sahibinin tek sayfalık ekranında geri tuşu kabuğundur", async () => {
  mockMode = "pet_owner";
  await show();
  expect(page).toBeNull();
});
