// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Hastalar ekranı (PatientScreen): UX-076 (dokunma hedefi ≥ 44 px) · INC-D-5 ("Hastalarım" sekmesi kontrastı).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`) okunur; profil `useUserMode` sahtesiyle seçilir (ortak yardımcılar `hastaEkraniAparati`).
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockNavigate = jest.fn();
const mockSecHasta = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSecHasta }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
let mockMasaustu = true;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => mockMasaustu }));


import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { colors, touch } from "@/theme/tokens";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { ARASTIRMA, HASTA, VET, kontrast, stil, yukseklikTabani, type AgacDugumu, type Hasta, type Kip, ata, type Dugum } from "./hastaEkraniAparati";

function liste(hastalar: Hasta[]) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: hastalar } : null));
}

async function ekran(hastalar: Hasta[] = [HASTA("h1", "Mia")], kip: Kip = VET) {
  mockKip = kip;
  liste(hastalar);
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockKip = VET;
  mockMasaustu = true;
  mockToast.mockClear();
  mockNavigate.mockClear();
  mockSecHasta.mockClear();
  mockApiPost.mockClear();
});

describe("UX-076 · INC-D-5 — dokunma hedefi ≥ 44 px ve etkin kapsam sekmesi kontrastı", () => {
  it("KRİTİK UX-076: form giriş kutuları, arama kutusu, kapsam sekmeleri ve 'daha fazla' düğmesi touch.min tabanlı", async () => {
    const cok = Array.from({ length: 61 }, (_, i) => HASTA(`h${i}`, `Hayvan ${i}`));
    const u = await ekran(cok);
    // Arama kutusunun yazı alanı da, onu saran çerçeve de tabanın altına inmez.
    const arama = u.getByLabelText(profilSozlugu({ researcher: false }).araEtiketi) as unknown as Dugum;
    expect(yukseklikTabani(arama)).toBeGreaterThanOrEqual(44);
    expect(yukseklikTabani(ata(arama.parent!, (s) => s.borderWidth !== undefined)!)).toBeGreaterThanOrEqual(44);
    expect(yukseklikTabani(u.getByLabelText(i18n.t("hasta.liste.dahaFazlaEtiketi", { count: 1 })))).toBeGreaterThanOrEqual(44);
    expect(touch.min).toBeGreaterThanOrEqual(44);
    fireEvent.press(u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit")));
    const etiketler = [
      "hasta.form.adEtiketi", "hasta.form.irkEtiketi", "hasta.form.yasEtiketi", "hasta.form.kiloEtiketi",
      "hasta.form.sahipEtiketi", "hasta.form.sahipEpostaEtiketi",
    ] as const;
    for (const anahtar of etiketler) {
      const kutu = u.getByLabelText(i18n.t(anahtar)) as unknown as Dugum;
      expect([anahtar, yukseklikTabani(ata(kutu, (s) => s.minHeight !== undefined)!) >= 44]).toEqual([anahtar, true]);
    }
    for (const id of ["hasta-tur-kedi", "hasta-tur-diger", "hasta-yas-birimi-yil", "hasta-yas-birimi-ay"]) {
      expect([id, yukseklikTabani(u.getByTestId(id)) >= 44]).toEqual([id, true]);
    }
  });

  it("KRİTİK INC-D-5: etkin kapsam sekmesinin yazısı zemininde ≥ 4,5:1; öteki sekmeninki de", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    const sekmeler = u.root.findAll((n: AgacDugumu) => typeof n.type === "string" && n.props.accessibilityRole === "tab");
    expect(sekmeler.map((n: AgacDugumu) => (n.props.accessibilityState as { selected: boolean }).selected)).toEqual([true, false]);
    for (const n of sekmeler) {
      const yazi = n.findAll((x: AgacDugumu) => x.type === "Text" && stil(x).color !== undefined)[0];
      expect(kontrast(String(stil(yazi).color), String(stil(n).backgroundColor ?? colors.surface))).toBeGreaterThanOrEqual(4.5);
      expect(yukseklikTabani(n)).toBeGreaterThanOrEqual(44);
    }
  });

  // INC-D-7 (Y585 / Y720): araştırmanın "Benim Örneklerim" görünümü aynı ekrandır — UX-075 kalanı orada da ölçülür.
  it("KRİTİK INC-D-7: 'Benim Örneklerim'de her yazı ≥ 12 px; eski `primary` zemini yok", async () => {
    const u = await ekran([HASTA("o1", "HeLa-3", { species: "Petri", owner: "Deney" })], ARASTIRMA);
    expect(u.queryAllByText(new RegExp(`^${profilSozlugu({ researcher: true }).benimListe}`)).length).toBeGreaterThan(0);
    const yazilar = u.root.findAll((n: AgacDugumu) => n.type === "Text" && stil(n).fontSize !== undefined);
    expect(yazilar.length).toBeGreaterThan(5);
    expect(yazilar.map((n: AgacDugumu) => Number(stil(n).fontSize)).filter((p: number) => p < 12)).toEqual([]);
    const primaryZemin = u.root.findAll((n: AgacDugumu) => typeof n.type === "string" && !!n.props.style && stil(n).backgroundColor === colors.primary);
    expect(primaryZemin.map((n: AgacDugumu) => String(n.type))).toEqual([]);
  });
});
