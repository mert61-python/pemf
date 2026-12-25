// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (4) (Y729 · SAD-1) — SİLİNEN hayvan, silme isteği sürerken TANITIM açılsa da seçili kalmaz.
 * KUSUR: yanıt tanıtım açıkken gelince seçim düşürme tanıtımın seçimine yazılıyordu → tanıtım kapanınca silinmiş hayvan yeniden seçili
 * geliyor, sonraki seans / analiz silinmiş kimliğe yazılıyordu (INC-D-65'in tanıtım kolu).
 * KURAL: silinen kimlik İKİ seçimden de düşer — YALNIZ kimlik eşleşirse (başka hastanın ve örnek hastanın seçimi AYNEN).
 * GERÇEK: PatientScreen + AppNavProvider + tanıtım deposu + ekranın nesille yeniden kurulması. SAHTE: ağ, onay, oturum / operatör.
 */
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => ({ status: "success", data: yol === "/patients" ? mockListe() : [] })),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/services/backendKonumu", () => ({ ...jest.requireActual("@/services/backendKonumu"), backendBuMakinede: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";
import { PatientScreen } from "@/screens/PatientScreen";
import { HASTA } from "./hastaEkraniAparati";

const mockListe = () => [HASTA("mia", "Mia"), HASTA("boncuk", "Boncuk")];
const T = (k: string) => i18n.t(k as never) as unknown as string;
let nav: ReturnType<typeof useAppNav>;
function Ekran() {
  nav = useAppNav();
  return <PatientScreen key={useTanitimDurumu().nesil} />;
}
type Cizim = ReturnType<typeof render>;
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const sec = (id: string, name: string) => act(async () => nav.setSelectedPatient({ id, name, species: "Kedi" }));
const kapat = () => act(async () => tanitimDeposu.kapat("kullanici"));

const SILMELER: [string, (u: Cizim) => Promise<void>][] = [
  ["tekil silme", async (u) => {
    await bas(u.getByTestId("hasta-kart-mia"));
    await bas(u.getByTestId("hasta-sayfasi-sil"));
  }],
  ["seçilenleri silme", async (u) => {
    await bas(u.getByText(T("hasta.liste.sec")));
    await bas(u.getByTestId("hasta-secim-mia"));
    await bas(u.getByTestId("hasta-secim-cubugu-sil"));
  }],
  ["tümünü silme", async (u) => {
    await bas(u.getByText(T("hasta.liste.sec")));
    await bas(u.getByText(T("hasta.sil.tumunuSil")));
  }],
];
/** Gerçek hasta seçili → silme isteği uçuşta → tanıtım açılır, örnek hasta seçilir → yanıt gelir. */
async function silerkenTanitim(sil: (u: Cizim) => Promise<void>, secili: [string, string], tanitimda: [string, string] = [ORNEK_HASTA_KIMLIGI, "Pamuk (örnek)"]) {
  const u = render(<AppNavProvider navigateTo={jest.fn()}><Ekran /></AppNavProvider>);
  await act(async () => {});
  await sec(...secili);
  let bitir: (v: unknown) => void = () => {};
  mockApiPost.mockImplementationOnce(() => new Promise((c) => { bitir = c; }));
  await sil(u);
  expect(mockApiPost).toHaveBeenCalledTimes(1);
  await act(async () => void tanitimDeposu.ac(null));
  await sec(...tanitimda);
  await act(async () => bitir({ status: "success" }));
}

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => void mockApiPost.mockReset());
afterEach(kapat);

describe("INC-A-71 (4) — silme sürerken tanıtım açılır", () => {
  it.each(SILMELER)("KRİTİK SIRA %s: tanıtım kapanınca silinen hayvan seçili GELMEZ; örnek hastanın seçimi tanıtımda durur", async (_ad, sil) => {
    await silerkenTanitim(sil, ["mia", "Mia"]);
    const tanitimda = nav.selectedPatient?.id;
    await kapat();
    expect([tanitimda, nav.selectedPatient]).toEqual([ORNEK_HASTA_KIMLIGI, null]);
  });

  it.each(SILMELER.slice(0, 2))("KRİTİK SIRA %s: BAŞKA hasta seçiliyse seçimi tanıtımdan sonra AYNEN geri gelir", async (_ad, sil) => {
    await silerkenTanitim(sil, ["boncuk", "Boncuk"]);
    await kapat();
    expect(nav.selectedPatient?.id).toBe("boncuk");
  });

  it("silinen kimlik tanıtımın seçimine geç gelen bir yanıtla girdiyse oradan da düşer", async () => {
    await silerkenTanitim(SILMELER[0][1], ["boncuk", "Boncuk"], ["mia", "Mia"]);
    expect(nav.selectedPatient).toBeNull();
  });
});
