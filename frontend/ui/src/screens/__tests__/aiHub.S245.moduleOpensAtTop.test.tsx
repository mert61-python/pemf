// Author: mertaygn, cglrgrkn
/** 2.4.5 — sayfa aşağı kaydırılmışken açılan modül ortasından açılıyor, başlığı ve geri oku görünmüyordu. Modül açılınca ve listeye dönünce sayfa başa
 *  gelir. Sonuca kayma (TG 5) ile sırası: `aiHub.scrollToResult.TG5.web`. */
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(), selectedPatient: { id: "s245-top", name: "Pamuk" } }),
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
import { PAGE_START, ScrollToProvider } from "@/context/ScrollToContext";
import { SubPageProvider, type SubPage } from "@/context/SubPageContext";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { isModuleOpen } from "./aiHubNavigation";

const name = (key: string) => i18n.t(key as never) as string;
const THERMAL = name("ai.modul.termal.ad"), DISEASE = name("ai.modul.hastalik.ad");
const scroll = jest.fn();
let page: SubPage | null = null;
const app = () => (
  <ScrollToProvider value={scroll}><SubPageProvider value={(p) => { page = p; }}><AiHubScreen /></SubPageProvider></ScrollToProvider>
);

it("KRİTİK: modül açılınca, listeye dönünce (düğme ve geri tuşu) ve sonraki modül açılınca sayfa başa gelir; başka hiçbir şeyde oynamaz", async () => {
  const u = render(app());
  await act(async () => {});
  expect(scroll).not.toHaveBeenCalled(); // ekranın kendisi zaten baştan açılır
  const moved = () => scroll.mock.calls.splice(0);

  fireEvent.press(u.getByLabelText(THERMAL));
  expect([isModuleOpen(u, THERMAL), moved()]).toEqual([true, [[PAGE_START]]]);
  u.rerender(app());
  await act(async () => {});
  expect(moved()).toEqual([]);

  fireEvent.press(u.getByTestId("modul-geri"));
  expect([isModuleOpen(u, THERMAL), moved()]).toEqual([false, [[PAGE_START]]]);

  fireEvent.press(u.getByLabelText(DISEASE));
  expect([isModuleOpen(u, DISEASE), moved()]).toEqual([true, [[PAGE_START]]]);
  act(() => page!.onBack());
  expect([isModuleOpen(u, DISEASE), moved()]).toEqual([false, [[PAGE_START]]]);
});
