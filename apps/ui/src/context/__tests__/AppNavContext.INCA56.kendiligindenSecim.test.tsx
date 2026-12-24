// Author: mertaygn, cglrgrkn
/**
 * INC-A-56 (1) (Y701 · R4a-16 GUV-1, ORTA — YAYINI TIKAR) — ev sahibinde INC-A-30 ile KENDİLİĞİNDEN seçilen tek hayvan, profil menüsünden
 * Veteriner / Araştırma'ya YERİNDE geçince (Y339: AppNavProvider sökülmez, seçim yalnız kimlik değişince düşer) seçili KALIYORDU → Kontrol'ün
 * "hasta seçilmeden tedavi başlamaz" kapısı (sahip 2026-08-07) açık geliyor, seans kimsenin seçmediği hayvana yazılıyordu.
 * KURAL: kendiliğinden seçim İŞARETLİDİR ve yalnız seçildiği profilde (ev sahibi) geçerlidir; başka profilde seçim YOK sayılır.
 * Elle yapılan seçim AYNEN korunur. GERÇEK: AppNavProvider + PatientGate (ev sahibi kendiliğinden seçimi). Sahte: profil, kimlik, ağ.
 */
let mockMod = "pet_owner";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({
    userMode: mockMod, isExpert: mockMod === "veterinarian", isResearcher: mockMod === "researcher", isPetOwner: mockMod === "pet_owner",
    setUserMode: jest.fn(),
  }),
}));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "sahip@ev.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol.split("?")[0] === "/patients" ? { data: [{ id: "b1", name: "Boncuk", operator_email: "sahip@ev.com" }] } : null,
  ),
  apiPost: jest.fn(async () => null),
}));

import React from "react";
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { PatientGate } from "@/components/domain/PatientGate";
import type { UserMode } from "@/context/UserModeContext";

let nav: ReturnType<typeof useAppNav> | null = null;
function Yakala() {
  nav = useAppNav();
  return <Text testID="secili">{nav.selectedPatient?.name ?? "(yok)"}</Text>;
}
const Agac = ({ profil }: { profil: UserMode }) => (
  <AppNavProvider navigateTo={jest.fn()} profil={profil}>
    <Yakala />
    {profil === "pet_owner" ? <PatientGate>{null}</PatientGate> : null}
  </AppNavProvider>
);
const secili = (u: ReturnType<typeof render>) => String(u.getByTestId("secili").props.children);

beforeEach(() => {
  mockMod = "pet_owner";
  nav = null;
});

describe("INC-A-56 (1) — kendiliğinden seçilen hayvan başka profilde GEÇERSİZ", () => {
  it("KRİTİK SIRA: ev sahibi → tek hayvan kendiliğinden seçilir → Veteriner'e geçilir → seçim YOK (Başlat hasta ister)", async () => {
    const u = render(<Agac profil="pet_owner" />);
    await act(async () => {});
    expect(secili(u)).toBe("Boncuk");
    mockMod = "veterinarian";
    u.rerender(<Agac profil="veterinarian" />);
    expect(secili(u)).toBe("(yok)");
    expect(nav!.selectedPatient).toBeNull(); // Kontrol requirePatient `selectedPatient?.id` → hasta ister
    mockMod = "researcher";
    u.rerender(<Agac profil="researcher" />);
    expect(nav!.selectedPatient).toBeNull();
  });

  it("KARŞIT: ELLE yapılan seçim profil değişiminde AYNEN korunur", async () => {
    mockMod = "veterinarian";
    const u = render(<Agac profil="veterinarian" />);
    await act(async () => nav!.setSelectedPatient({ id: "p9", name: "Pamuk" }));
    mockMod = "researcher";
    u.rerender(<Agac profil="researcher" />);
    expect(secili(u)).toBe("Pamuk");
  });

  it("KARŞIT: ev sahibine geri dönülünce kendiliğinden seçim yine geçerli (tek hayvan kuralı aynen); profilsiz sağlayıcı eski davranış", async () => {
    const u = render(<Agac profil="pet_owner" />);
    await act(async () => {});
    u.rerender(<Agac profil="veterinarian" />);
    expect(secili(u)).toBe("(yok)");
    u.rerender(<Agac profil="pet_owner" />);
    await act(async () => {});
    expect(secili(u)).toBe("Boncuk");
    const eski = render(
      <AppNavProvider navigateTo={jest.fn()}>
        <Yakala />
      </AppNavProvider>,
    );
    await act(async () => nav!.setSelectedPatient({ id: "x", name: "Tekir", kendiliginden: "pet_owner" }));
    expect(String(eski.getByTestId("secili").props.children)).toBe("Tekir"); // profil verilmeyen (eski) sağlayıcı süzmez
  });
});
