// Author: mertaygn, cglrgrkn
/**
 * UX-105 (B3 · A:G5b-2) — telefonda hasta seçici 190 px'lik kutuya sıkışıyordu: 6. hasta ve "Hasta Ekle" alt menünün arkasında kalıyor, satırlar
 * 35 px. KURAL (tam boy seçim): telefonda (alt menülü kabuk) liste kutusu yükseklik SINIRSIZ — sayfa akışında uzar, kabuğun kaydırmasıyla gezilir
 * (modal yok → kayan ACİL DURDUR örtülmez); satır ≥ 48 px; arama üstte, [+ Hasta ekle] altta AYNEN; seçili hasta başta. Geniş ekranda kutu AYNEN.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";

const mockNav = { selectedPatient: null as null | { id: string; name: string }, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
const mockMode = { isExpert: true, isResearcher: false };
const mockApiGet = jest.fn();
let mockKabuk: "bottom" | "sidebar" = "bottom";
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com" }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => (mockKabuk === "bottom" ? require("@/hooks/__tests__/responsiveMock").sahteTelefon() : require("@/hooks/__tests__/responsiveMock").sahteMasaustu()),
}));

import { PatientGate } from "../PatientGate";

const HASTALAR = ["Pamuk", "Boncuk", "Zeytin", "Duman", "Tarçın", "Fındık", "Mia"].map((name, i) => ({ id: `h${i}`, name, species: "Kedi" }));
const stil = (el: { props: { style?: unknown } }) => (StyleSheet.flatten(el.props.style as never) ?? {}) as { maxHeight?: number; minHeight?: number };

async function seciciAc() {
  const u = render(<PatientGate><Text>X</Text></PatientGate>);
  fireEvent.press(u.getByLabelText(mockNav.selectedPatient ? /Değiştir/ : "Hasta seçin"));
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockNav.selectedPatient = null;
  mockKabuk = "bottom";
  mockApiGet.mockReset().mockResolvedValue({ data: HASTALAR });
});

describe("UX-105 — telefonda tam boy hasta seçici", () => {
  it("KRİTİK: telefonda liste kutusu yükseklik sınırsız; her satır ≥ 48 px; 7 hastanın hepsi + 'Hasta Ekle' çizilir", async () => {
    const u = await seciciAc();
    expect(stil(u.getByTestId("hasta-secici-liste")).maxHeight).toBeUndefined();
    // GE-4: arama yazarken ilk dokunuş hastayı seçer; varsayılanda yalnız klavyeyi kapatırdı.
    expect(u.getByTestId("hasta-secici-liste").props.keyboardShouldPersistTaps).toBe("handled");
    for (const h of HASTALAR) expect(stil(u.getByLabelText(`Seç: ${h.name}`)).minHeight ?? 0).toBeGreaterThanOrEqual(48);
    expect(u.queryAllByLabelText(/Hasta Ekle/).length).toBeGreaterThan(0);
  });

  it("KRİTİK: seçili hasta listede BAŞTA (son kullanılan)", async () => {
    mockNav.selectedPatient = { id: "h5", name: "Fındık" };
    const u = await seciciAc();
    const adlar = u.getAllByLabelText(/^Seç: /).map((e) => String(e.props.accessibilityLabel));
    expect(adlar[0]).toBe("Seç: Fındık");
    expect(adlar).toHaveLength(7);
  });

  it("KARŞIT: geniş ekranda kutu sınırı AYNEN (190 px ölçekli)", async () => {
    mockKabuk = "sidebar";
    const u = await seciciAc();
    expect(stil(u.getByTestId("hasta-secici-liste")).maxHeight ?? 0).toBeGreaterThan(0);
  });
});
