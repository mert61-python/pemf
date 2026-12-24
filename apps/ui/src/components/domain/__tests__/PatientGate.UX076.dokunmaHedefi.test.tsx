// Author: mertaygn, cglrgrkn
/**
 * UX-076 (LISTE-243-TAMAM, B3 · A:G5b-2) — seans başlatmanın dokunma hedefleri 44 px altındaydı (ölçü: hasta satırı 38 px, "Hasta seçin" /
 * "Hasta Ekle" 36–38 px, seçili hasta şeridi 34 px; Kontrol sekmeleri 34 px, hedef çipleri 25 px). KURAL: PatientGate'in her dokunulabilir öğesi
 * (kapı düğmeleri, seçili hasta şeridi, arama kutusu, liste satırları) ≥ `touch.min`; Kontrol sekmeleri ≥ `touch.min`, hedef çipleri ≥ `touch.sm`.
 * (UX-105: telefonda satır 48 px'e yaklaşır — `touch.min` ölçekli; gerçek ölçü kapanış ekran taramasında.)
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { touch } from "@/theme/tokens";

const mockNav = { selectedPatient: null as null | { id: string; name: string }, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
const mockMode = { isExpert: true, isResearcher: false };
const mockApiGet = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com" }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));

import { PatientGate } from "../PatientGate";

const yukseklik = (el: { props: { style?: unknown } }) => (StyleSheet.flatten(el.props.style as never) as { minHeight?: number } | undefined)?.minHeight ?? 0;

beforeEach(() => {
  mockNav.selectedPatient = null;
  mockApiGet.mockReset().mockResolvedValue({ data: [{ id: "1", name: "Pamuk", species: "Kedi" }] });
});

describe("UX-076 — PatientGate dokunma hedefleri ≥ 44 px", () => {
  it("KRİTİK: kapı düğmeleri ('Hasta seçin', 'Hasta Ekle') ≥ touch.min", () => {
    const u = render(<PatientGate><Text>X</Text></PatientGate>);
    expect(yukseklik(u.getByLabelText("Hasta seçin"))).toBeGreaterThanOrEqual(touch.min);
    expect(yukseklik(u.getByLabelText("Hasta Ekle — Hastalar ekranına git"))).toBeGreaterThanOrEqual(touch.min);
  });

  it("KRİTİK: açık seçicide arama kutusu ve hasta satırları ≥ touch.min", async () => {
    const u = render(<PatientGate><Text>X</Text></PatientGate>);
    fireEvent.press(u.getByLabelText("Hasta seçin"));
    await act(async () => {});
    expect(yukseklik(u.getByLabelText("Seç: Pamuk"))).toBeGreaterThanOrEqual(touch.min);
    expect(yukseklik(u.getByPlaceholderText(/ara/i))).toBeGreaterThanOrEqual(touch.min);
  });

  it("KRİTİK: seçili hasta şeridi (Değiştir) ≥ touch.min", () => {
    mockNav.selectedPatient = { id: "1", name: "Pamuk" };
    const u = render(<PatientGate><Text>X</Text></PatientGate>);
    expect(yukseklik(u.getByLabelText(/Pamuk\. Değiştir/))).toBeGreaterThanOrEqual(touch.min);
  });
});
