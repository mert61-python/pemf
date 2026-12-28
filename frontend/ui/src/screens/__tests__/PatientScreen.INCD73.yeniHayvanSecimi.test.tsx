// Author: mertaygn, cglrgrkn
/**
 * INC-D-73 (1) (Y715 · erken inceleme D:G6a2 GUV-3) — ev sahibinin yeni eklediği hayvan KENDİLİĞİNDEN seçilir (UX-110); işaretsiz seçim ELLE
 * sayılıyordu → profil menüsünden Veteriner'e yerinde geçince hayvan seçili kalıyor, Kontrol'ün "hasta seçilmeden tedavi başlamaz" kapısı
 * (sahip 2026-08-07) kimsenin seçmediği hayvanla açılıyordu. KURAL (INC-A-56): kendiliğinden seçim yalnız ev sahibi profilinde geçerlidir.
 * GERÇEK: PatientScreen + AppNavProvider (`profil`). SAHTE: ağ, kimlik, profil.
 */
import { HASTA, SAHIP, VET, type Kip } from "./hastaEkraniAparati";

let mockKip: Kip = SAHIP;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/patients" ? { status: "success", data: mockListe } : null)),
  apiPost: jest.fn(async () => ({ status: "success", patient_id: "p9" })),
  platformConfirm: jest.fn(async () => false), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { PatientScreen } from "@/screens/PatientScreen";
import { openPatient } from "./patientSheet";

const mockListe = [HASTA("h1", "Mia"), HASTA("h2", "Zeytin")];
let nav: ReturnType<typeof useAppNav> | null = null;
function Yakala() { nav = useAppNav(); return null; }
const Agac = () => (
  <AppNavProvider navigateTo={() => {}} profil={mockKip.userMode as UserMode}><Yakala /><PatientScreen /></AppNavProvider>
);
type Ekran = ReturnType<typeof render>;
const profil = async (u: Ekran, kip: Kip) => { mockKip = kip; u.rerender(<Agac />); await act(async () => {}); };
beforeEach(() => { mockKip = SAHIP; nav = null; });

describe("INC-D-73 (1) — yeni eklenen hayvan klinik profile seçili GEÇMEZ", () => {
  it("KRİTİK SIRA: ev sahibi hayvan ekler (seçili) → Veteriner'e geçer → seçim YOK → ev sahibine döner → yine seçili", async () => {
    const u = render(<Agac />);
    await act(async () => {});
    fireEvent.press(u.getByText(i18n.t("hasta.sozluk.sahip.ekle")));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.sahip.adEtiketi")), "Pamuk");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(nav!.selectedPatient).toMatchObject({ id: "p9", name: "Pamuk" });
    await profil(u, VET);
    expect(nav!.selectedPatient).toBeNull(); // Kontrol hasta ister
    await profil(u, SAHIP);
    expect(nav!.selectedPatient).toMatchObject({ id: "p9", name: "Pamuk" });
  });

  it("BG1: hekimin 'Seans başlat'la ELLE seçtiği hasta başka profile GEÇMEZ; veterinere dönünce yine seçili", async () => {
    mockKip = VET;
    const u = render(<Agac />);
    await act(async () => {});
    await act(async () => { fireEvent.press(u.getByTestId("hasta-kart-h1")); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-sayfasi-baslat")); });
    expect(nav!.selectedPatient).toMatchObject({ id: "h1", name: "Mia" });
    await profil(u, SAHIP);
    expect(nav!.selectedPatient).toBeNull();
    await profil(u, VET);
    expect(nav!.selectedPatient).toMatchObject({ id: "h1", name: "Mia" });
  });

  it("KRİTİK BG37 (geç gelen veri): SEÇİLİ hayvanın veteriner telefonu düzenlenince seçim de tazelenir; başka hayvan düzenlenince seçim DEĞİŞMEZ", async () => {
    const u = render(<Agac />);
    await act(async () => {});
    await act(async () => { nav!.setSelectedPatient({ id: "h1", name: "Mia", kendiliginden: "pet_owner" }); });
    const duzenle = async (name: string, tel: string) => {
      await openPatient(u, name);
      await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name }))); });
      fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.vetTelEtiketi")), tel);
      await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
      await act(async () => { await new Promise((c) => setTimeout(c, TAP_GUARD_MS + 20)); }); // BG92: liste kısa süre dokunuş almaz
    };
    await duzenle("Zeytin", "0312 000 00 00");
    expect(nav!.selectedPatient).toEqual({ id: "h1", name: "Mia", kendiliginden: "pet_owner" });
    await duzenle("Mia", "0232 555 00 11");
    expect(nav!.selectedPatient).toMatchObject({ id: "h1", name: "Mia", vetContact: "0232 555 00 11", kendiliginden: "pet_owner" });
  });
});
