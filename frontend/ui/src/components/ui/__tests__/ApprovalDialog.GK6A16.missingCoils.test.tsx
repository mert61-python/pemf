// Author: mertaygn, cglrgrkn
/** GK6 YENİ-A16: canlı durumda bobin listesi hiç yokken de sürüşe dayanan soru çökmez; seans sürerken durur, seans bitince vazgeçilmiş sayılır. */
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { act, render, screen } from "@testing-library/react-native";
import { Platform, Text } from "react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { uygulamaIciOnay } from "@/services/okBridge";

const App = () => <ApprovalDialogProvider><Text>içerik</Text></ApprovalDialogProvider>;
const live = (isActive: boolean) => { mockLive = { snapshot: { stm: "online", activeTreatment: { isActive } } }; };

const realOS = Platform.OS;
const setOS = (os: string) => Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
beforeEach(() => setOS("android")); // iOS'ta sistem penceresi açılır
afterEach(() => setOS(realOS));

it("KRİTİK: bobin listesi yokken sürüşe dayanan soru seans sürerken durur, seans bitince kapanır ve arkasındaki iş yapılmaz", async () => {
  live(true);
  const { rerender } = render(<App />);
  let answer: Promise<boolean> | null = null;
  await act(async () => { answer = uygulamaIciOnay({ baslik: "Seans sürüyor", govde: "Durdurulsun mu?", tur: "onay", seansaBagli: true }); });
  expect(screen.queryByTestId("onay-penceresi")).not.toBeNull();
  live(false);
  await act(async () => rerender(<App />));
  expect(screen.queryByTestId("onay-penceresi")).toBeNull();
  await expect(answer).resolves.toBe(false);
});
