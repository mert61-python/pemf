// Author: mertaygn, cglrgrkn
/**
 * BG24 (gerçek kullanıcı denemesi, V07 · S01) — "+ Hasta ekle" / "Hayvan Ekle" kayıt sayfasına götürüyor ama form kapalı geliyordu; kullanıcı
 * "Yeni kayıt"ı bir kez daha arıyordu. GERÇEK sağlayıcı + GERÇEK kapı / hızlı seçim / kayıt sayfası: istekle gelince form AÇIK, istek tek
 * kullanımlık (menüden gelişte kapalı).
 */
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean };
const mockApiGet = jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? { status: "success", data: [] } : null));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...(a as [string])),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
const mockOp = { operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false };
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true }) }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import React, { useState } from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { HastaHizliSecim } from "@/components/domain/HastaHizliSecim";
import { PatientGate } from "@/components/domain/PatientGate";
import { AppNavProvider } from "@/context/AppNavContext";
import { PatientScreen } from "@/screens/PatientScreen";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { ARASTIRMA, SAHIP, VET, type Kip } from "./hastaEkraniAparati";

function Kabuk({ kaynak }: { kaynak: "kapi" | "hizli" }) {
  const [rota, setRota] = useState<string>("control");
  return (
    <AppNavProvider navigateTo={(r) => setRota(r)}>
      {rota === "patients" ? <PatientScreen />
        : kaynak === "kapi" ? <PatientGate><Text>içerik</Text></PatientGate> : <HastaHizliSecim onKapat={jest.fn()} />}
      <Pressable testID="menu-seans" onPress={() => setRota("control")}><Text>Seans</Text></Pressable>
      <Pressable testID="menu-hastalar" onPress={() => setRota("patients")}><Text>Menü</Text></Pressable>
    </AppNavProvider>
  );
}
const ciz = async (kip: Kip, kaynak: "kapi" | "hizli" = "kapi") => {
  mockKip = kip;
  const u = render(<Kabuk kaynak={kaynak} />);
  await act(async () => {});
  return u;
};
const git = async (u: ReturnType<typeof render>, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const form = (u: ReturnType<typeof render>, baslik: string) => u.queryByText(String((i18n.t as any)(baslik)));

it.each([["veteriner", VET, "hasta.form.ekleBaslik"], ["ev sahibi", SAHIP, "hasta.form.sahip.ekleBaslik"], ["araştırma", ARASTIRMA, "hasta.form.arastirma.ekleBaslik"]] as const)(
  "KRİTİK SIRA (%s): kapıdaki 'Ekle' → form AÇIK; çıkıp menüden gelince KAPALI", async (_ad, kip, baslik) => {
    const u = await ciz(kip);
    await git(u, "kapi-ekle");
    expect(form(u, baslik)).not.toBeNull();
    await git(u, "menu-seans");
    await git(u, "menu-hastalar");
    expect(form(u, baslik)).toBeNull();
  });

it("KRİTİK: hızlı seçimin ve açık seçicinin 'Hasta ekle'si de formu açar", async () => {
  const u = await ciz(VET, "hizli");
  await git(u, "kontrol-hasta-hizli-ekle");
  expect(form(u, "hasta.form.ekleBaslik")).not.toBeNull();
  u.unmount();
  const y = await ciz(VET);
  fireEvent.press(y.getByLabelText(String(i18n.t("hasta.sozluk.klinik.secKisa" as never))));
  await act(async () => {});
  await act(async () => { fireEvent.press(y.getByLabelText(/ekranına git$/)); });
  expect(form(y, "hasta.form.ekleBaslik")).not.toBeNull();
});

it("KARŞIT: menüden gidiş formu açmaz", async () => {
  const u = await ciz(VET);
  await git(u, "menu-hastalar");
  expect(form(u, "hasta.form.ekleBaslik")).toBeNull();
});

it("KRİTİK (INC-A-60): tanıtım sırasında kurulan istek gerçek kullanıma TAŞINMAZ", async () => {
  mockKip = VET;
  let nav!: { yeniKayitIste?: (a: boolean) => void; yeniKayitIstegiOku?: () => boolean };
  const { useAppNav } = require("@/context/AppNavContext");
  function Oku() { nav = useAppNav(); return null; }
  render(<AppNavProvider navigateTo={jest.fn()}><Oku /></AppNavProvider>);
  const durum = jest.spyOn(tanitimDeposu, "durum").mockReturnValue({ ...tanitimDeposu.durum(), acik: true, nesil: 7 });
  act(() => { nav.yeniKayitIste!(true); });
  expect(nav.yeniKayitIstegiOku!()).toBe(true);
  durum.mockRestore();
  expect(nav.yeniKayitIstegiOku!()).toBe(false);
});
