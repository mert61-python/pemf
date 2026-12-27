/**
 * BG26 (GK1, düşük): telefonda da "Tekerlekle yakınlaştır" ve "fareyle sürükleyerek" yazıyordu. Ana araç parmaksa görüntü penceresi düğmeleri ve
 * parmağı söyler; sensör grafiğinin fare ipucu hiç yazılmaz (aralık düğmeleri zaten üstünde).
 */
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [] }, sensorHistory: {}, connectionQuality: "live", telemetryStale: false }),
}));
jest.mock("@/components/visual/RealtimeChart", () => ({ RealtimeChart: () => null }));

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { GorselSahne } from "@/components/ui/GorselSahne";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";
import { dokunmatikMi } from "@/utils/dokunmatik";

const g = globalThis as unknown as { matchMedia?: unknown };
const asil = g.matchMedia;
/** Tarayıcı ortamı: ana işaretleme aracı parmak mı (`kaba`) — `null`: tarayıcı `matchMedia` bilmiyor. */
function tarayici(kaba: boolean | null) {
  jest.replaceProperty(Platform, "OS", "web");
  g.matchMedia = kaba === null ? undefined : (s: string) => ({ matches: s === "(pointer: coarse)" && kaba });
}
afterEach(async () => {
  jest.restoreAllMocks();
  g.matchMedia = asil;
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", { setItem: async () => undefined }); });
});

const FARE = "Tekerlekle yakınlaştır · sürükleyerek gez";
const PARMAK = "+ ve − ile yakınlaştırın · parmağınızla sürükleyerek gezin";
function tamEkran() {
  const u = render(<GorselSahne sayfalar={[{ k: "a", ad: "Girdi", uri: "file:///a.jpg" }]} tavanY={400} testID="s" />);
  fireEvent.press(u.getByTestId("s-tam-ekran"));
  return u;
}

it("ana araç: telefon uygulaması ve parmaklı tarayıcı dokunmatik; bilgisayar tarayıcısı ve matchMedia bilmeyen tarayıcı değil", () => {
  expect(dokunmatikMi()).toBe(true);
  tarayici(true);
  expect(dokunmatikMi()).toBe(true);
  tarayici(false);
  expect(dokunmatikMi()).toBe(false);
  tarayici(null);
  expect(dokunmatikMi()).toBe(false);
});

it("görüntü penceresi: telefonda düğmeleri ve parmağı söyler (TR + EN), bilgisayarda tekerleği", async () => {
  const tel = tamEkran();
  expect(tel.getByText(PARMAK)).toBeTruthy();
  expect(tel.queryByText(FARE)).toBeNull();
  tel.unmount();
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec("en", { setItem: async () => undefined }); });
  const en = tamEkran();
  expect(en.getByText("Zoom with + and − · drag with your finger to pan")).toBeTruthy();
  en.unmount();
  await act(async () => { await dilSec("tr", { setItem: async () => undefined }); });
  tarayici(false);
  const pc = tamEkran();
  expect(pc.getByText(FARE)).toBeTruthy();
  expect(pc.queryByText(PARMAK)).toBeNull();
});

it("sensör grafiği: 'fareyle sürükleyerek' ipucu yalnız bilgisayarda", () => {
  tarayici(true);
  const tel = render(<SensorMonitorScreen />);
  expect(tel.queryByText(/fareyle/)).toBeNull();
  tel.unmount();
  tarayici(false);
  expect(render(<SensorMonitorScreen />).getByText(/fareyle sürükleyerek/)).toBeTruthy();
});
