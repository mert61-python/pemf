// Author: mertaygn, cglrgrkn
/**
 * INC-A-56 (1) (Y701 · R4a-16 GUV-1, ORTA — YAYINI TIKAR) — ev sahibinde INC-A-30 ile KENDİLİĞİNDEN seçilen tek hayvan, profil menüsünden
 * Veteriner / Araştırma'ya YERİNDE geçince (Y339: AppNavProvider sökülmez, seçim yalnız kimlik değişince düşer) seçili KALIYORDU → Kontrol'ün
 * "hasta seçilmeden tedavi başlamaz" kapısı (sahip 2026-08-07) açık geliyor, seans kimsenin seçmediği hayvana yazılıyordu.
 * KURAL: kendiliğinden seçim İŞARETLİDİR ve yalnız seçildiği profilde (ev sahibi) geçerlidir; başka profilde seçim YOK sayılır.
 * BG1 (2.4.4): ELLE yapılan seçim de yalnız seçildiği profilde geçerlidir. GERÇEK: AppNavProvider + PatientGate (ev sahibi kendiliğinden seçimi). Sahte: profil, kimlik, ağ.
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

  it("BG1 (gerçek kullanıcı denemesi V47): ELLE seçilen hasta da başka profilde GEÇERSİZ; kendi profiline dönülünce yine seçili", async () => {
    mockMod = "veterinarian";
    const u = render(<Agac profil="veterinarian" />);
    await act(async () => nav!.setSelectedPatient({ id: "p9", name: "Pamuk" }));
    expect(secili(u)).toBe("Pamuk");
    mockMod = "researcher";
    u.rerender(<Agac profil="researcher" />);
    expect(nav!.selectedPatient).toBeNull(); // seans araştırma profiline "Pamuk" adıyla yazılmaz — önce örnek seçilir
    await act(async () => nav!.setSelectedPatient({ id: "o1", name: "Petri 1" }));
    expect(secili(u)).toBe("Petri 1");
    mockMod = "veterinarian";
    u.rerender(<Agac profil="veterinarian" />);
    expect(nav!.selectedPatient).toBeNull(); // örnek de kliniğe geçmez
    await act(async () => nav!.setSelectedPatient({ id: "p9", name: "Pamuk" }));
    u.rerender(<Agac profil="researcher" />);
    expect(secili(u)).toBe("(yok)");
    u.rerender(<Agac profil="veterinarian" />);
    expect(secili(u)).toBe("Pamuk");
  });

  it("BG1 KRİTİK SIRA (geç gelen veri): veterinerde yola çıkan seçim yanıtı araştırmaya geçtikten SONRA gelir → araştırmada seçili OLMAZ", async () => {
    mockMod = "veterinarian";
    const u = render(<Agac profil="veterinarian" />);
    const gecYaz = nav!.setSelectedPatient; // istek yola çıkarken yakalanan işlev
    mockMod = "researcher";
    u.rerender(<Agac profil="researcher" />);
    await act(async () => gecYaz({ id: "p9", name: "Pamuk" }));
    expect(nav!.selectedPatient).toBeNull();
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
