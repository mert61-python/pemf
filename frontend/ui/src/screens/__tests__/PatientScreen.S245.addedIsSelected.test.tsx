// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #12 — bir iş için eklenen örnek / hasta KENDİLİĞİNDEN seçilir. ÖNCE: Seans ya da AI Pro «örnek seçin» diyor, kullanıcı «Örnek Ekle» ile
 * kaydedip geri dönüyor, ekran yine «örnek seçin» diyordu. KURAL: yalnız ekleme isteyen ekrana dönülürken; listeden (menüden) eklemek hekimin
 * seçimini değiştirmez. H4-2.2: yanıt beklenirken başka seçim yapıldıysa o ezilmez.
 */
import { ARASTIRMA, VET, type Kip } from "./patientScreenRig";

let mockKip: Kip = ARASTIRMA;
const mockPost = jest.fn(async (): Promise<unknown> => ({ status: "success", patient_id: "p9" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? { status: "success", data: [] } : null)),
  apiPost: () => mockPost(),
  platformConfirm: jest.fn(async () => false), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true }) }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import React, { useState } from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";

import { PatientGate } from "@/components/domain/PatientGate";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { PatientScreen } from "@/screens/PatientScreen";

let nav: ReturnType<typeof useAppNav>;
function Oku() { nav = useAppNav(); return null; }
function Kabuk() {
  const [rota, setRota] = useState<"control" | "patients">("control");
  return (
    <AppNavProvider navigateTo={(r) => setRota(r as "control")} route={rota} profil={mockKip.userMode as UserMode}>
      <Oku />
      {rota === "patients" ? <PatientScreen /> : <PatientGate><Text>icerik</Text></PatientGate>}
      <Pressable testID="menu-hastalar" onPress={() => setRota("patients")}><Text>Menü</Text></Pressable>
    </AppNavProvider>
  );
}
const bas = (id: string) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
/** Formda adı ve ilk türü doldurur, kaydeder. */
async function kaydet(ad: string) {
  fireEvent.changeText(screen.getByLabelText(i18n.t(mockKip === ARASTIRMA ? "hasta.form.ornekAdEtiketi" : "hasta.form.adEtiketi")), ad);
  fireEvent.press(screen.getAllByTestId(/^hasta-tur-/)[0]);
  await act(async () => { fireEvent.press(screen.getByText(i18n.t("ayarlar.kaydet"))); });
}
const ciz = async (kip: Kip) => { mockKip = kip; render(<Kabuk />); await act(async () => {}); };
beforeEach(() => { mockPost.mockReset().mockResolvedValue({ status: "success", patient_id: "p9" }); });

it.each([["araştırma", ARASTIRMA], ["veteriner", VET]] as const)("KRİTİK (%s): ekran istediği için eklenen kayıt seçili gelir, içerik açılır", async (_ad, kip) => {
  await ciz(kip);
  expect(screen.queryByText("icerik")).toBeNull(); // ön-doğrulama: seçim yok
  await bas("kapi-ekle");
  await kaydet("Örnek-9");
  expect(nav.selectedPatient).toMatchObject({ id: "p9", name: "Örnek-9" });
  expect(nav.selectedPatient).not.toHaveProperty("kendiliginden"); // kullanıcı bu iş için ekledi: elle seçilmiş sayılır
  expect(screen.getByText("icerik")).toBeTruthy();
});

it("KARŞIT: menüden açılan listede eklenen kayıt seçimi değiştirmez", async () => {
  await ciz(ARASTIRMA);
  await bas("menu-hastalar");
  fireEvent.press(screen.getAllByText(i18n.t("hasta.sozluk.arastirma.yeniKayit"))[0]);
  await kaydet("Örnek-9");
  expect(nav.selectedPatient).toBeNull();
});

it("KRİTİK SIRA: kayıt yanıtı beklenirken başka örnek seçilirse o seçim ezilmez", async () => {
  await ciz(ARASTIRMA);
  await bas("kapi-ekle");
  let coz: (v: unknown) => void = () => undefined;
  mockPost.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
  await kaydet("Örnek-9");
  await act(async () => { nav.setSelectedPatient({ id: "p1", name: "Örnek-1" }); });
  await act(async () => { coz({ status: "success", patient_id: "p9" }); });
  expect(nav.selectedPatient).toMatchObject({ id: "p1" });
});

it("eski sunucu kaydın numarasını göndermezse seçim kurulmaz (numarasız kayda analiz yazılmasın)", async () => {
  mockPost.mockResolvedValue({ status: "success" });
  await ciz(ARASTIRMA);
  await bas("kapi-ekle");
  await kaydet("Örnek-9");
  expect(nav.selectedPatient).toBeNull();
});
