// Author: mertaygn, cglrgrkn
/**
 * BG2 (gerçek kullanıcı denemesi V11) — aynı adlı iki hasta: seçicide iki satır da "Zeytin · Köpek"ti, seçtikten sonra şeritte yalnız "Zeytin".
 * Sahibi satırda, seçili şeritte ve sesli okunan adda yazar. GERÇEK: PatientGate + OrnekSecici + QuickPatient + AppNavProvider. SAHTE: ağ, profil, kimlik.
 */
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMod, isExpert: mockMod === "veterinarian", isResearcher: mockMod === "researcher" }),
}));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com", operators: [] }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true }) }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ data: [
    { id: "z1", name: "Zeytin", species: "Köpek", owner: "Ayşe Deneme", age: "3", weight: "12", operator_email: "vet@klinik.com" },
    { id: "z2", name: "Zeytin", species: "Köpek", owner: "Murat Kaya", operator_email: "vet@klinik.com" },
    { id: "b1", name: "Boncuk", species: "Kedi", owner: "", operator_email: "vet@klinik.com" },
  ] })),
}));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { Check } from "lucide-react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { QuickPatient } from "@/components/domain/QuickPatient";
import { PatientGate } from "@/components/domain/PatientGate";

let nav: ReturnType<typeof useAppNav>;
function Yakala() {
  nav = useAppNav();
  return null;
}
const kur = async (icerik: React.ReactNode) => {
  const u = render(<AppNavProvider navigateTo={jest.fn()}><Yakala />{icerik}</AppNavProvider>);
  await act(async () => {});
  return u;
};
beforeEach(() => { mockMod = "veterinarian"; });

it("KRİTİK: seçicide iki Zeytin sahibiyle ayrılır; seçilen doğru kayıttır ve şeritte sahibi yazar", async () => {
  const u = await kur(<PatientGate><Text>MODUL</Text></PatientGate>);
  await act(async () => void fireEvent.press(u.getByLabelText("Hasta seçin")));
  await act(async () => {});
  expect(u.queryAllByText("Zeytin")).toHaveLength(2);
  expect(u.queryByText(/Sahip: Ayşe Deneme$/)).not.toBeNull();
  expect(u.queryAllByText(/(^| · )Sahip: /)).toHaveLength(2); // sahibi yazılmamış Boncuk'ta boş satır / tek başına "Sahip:" yok
  await act(async () => void fireEvent.press(u.getByLabelText(/Zeytin.*, Sahip: Murat Kaya$/)));
  expect(nav.selectedPatient).toMatchObject({ id: "z2", name: "Zeytin", owner: "Murat Kaya" });
  expect(u.getByTestId("hasta-seridi-sahip").props.children).toBe("Sahip: Murat Kaya");
});

it("KRİTİK: «Değiştir» listesinde seçili hastanın satırı onay simgesi ve seçili durumu taşır; aynı adlı öteki hasta taşımaz (2.4.5)", async () => {
  const u = await kur(<PatientGate><Text>MODUL</Text></PatientGate>);
  await act(async () => void fireEvent.press(u.getByLabelText("Hasta seçin")));
  await act(async () => {});
  const rows = () => u.getAllByLabelText(/^Seç: /).map((x) => [x.props.accessibilityLabel, x.props.accessibilityState?.selected, within(x).UNSAFE_queryAllByType(Check).length]);
  expect(rows().map(([, ...mark]) => mark)).toEqual([[false, 0], [false, 0], [false, 0]]); // seçim yokken işaret de yok
  await act(async () => void fireEvent.press(u.getByLabelText(/Zeytin.*, Sahip: Murat Kaya$/)));
  await act(async () => void fireEvent.press(u.getByLabelText(/Değiştir/)));
  await act(async () => {});
  expect(rows()).toEqual([["Seç: Zeytin, Sahip: Murat Kaya", true, 1], ["Seç: Zeytin, Sahip: Ayşe Deneme", false, 0], ["Seç: Boncuk", false, 0]]);
});

it("hızlı seçimde de (Başlat'ın üstü) sahibi yazar; yaş ve kilo seçime taşınır", async () => {
  const u = await kur(<QuickPatient onKapat={jest.fn()} />);
  expect(u.queryByText(/Sahip: Murat Kaya$/)).not.toBeNull();
  await act(async () => void fireEvent.press(u.getByLabelText(/Zeytin.*, Sahip: Ayşe Deneme$/)));
  expect(nav.selectedPatient).toMatchObject({ id: "z1", owner: "Ayşe Deneme", age: "3", weight: "12", species: "Köpek" });
});

it("araştırmada örneğin grubu yazar; ev sahibinde (hepsi kendi hayvanı) sahip satırı ve şerit eki YOK", async () => {
  mockMod = "researcher";
  const a = await kur(<><QuickPatient onKapat={jest.fn()} /><PatientGate>{null}</PatientGate></>);
  expect(a.queryByText(/Grup: Murat Kaya$/)).not.toBeNull();
  await act(async () => nav.setSelectedPatient({ id: "o1", name: "Petri 1", owner: "Kontrol" }));
  expect(a.getByTestId("hasta-seridi-sahip").props.children).toBe("Grup: Kontrol");
  a.unmount();
  mockMod = "pet_owner";
  const e = await kur(<><QuickPatient onKapat={jest.fn()} /><PatientGate>{null}</PatientGate></>);
  expect(e.queryAllByText(/Ayşe|Murat/)).toHaveLength(0);
  await act(async () => nav.setSelectedPatient({ id: "z1", name: "Zeytin", owner: "Ayşe Deneme" }));
  expect(e.queryByTestId("hasta-seridi-sahip")).toBeNull();
});
