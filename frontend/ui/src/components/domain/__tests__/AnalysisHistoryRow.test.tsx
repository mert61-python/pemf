// Author: mertaygn, cglrgrkn
/** TG2e (tasarım s. 40, 121, 143) — Geçmiş'te bir yapay zekâ sonucu: geniş ekranda tek satır, telefonda ve hayvan sahibinde iki satırlı liste öğesi. */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));

import React from "react";
import { Text } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { ClipboardList, Crosshair, ScanSearch, Stethoscope } from "lucide-react-native";
import i18n from "i18next";
import { AnalysisHistoryRow, type AnalysisHistoryRowProps } from "@/components/domain/AnalysisHistoryRow";
import type { AnalysisRecord } from "@/utils/analysisRecord";
import { setWindow } from "./windowSize";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const record = (extra: Partial<AnalysisRecord> = {}): AnalysisRecord => ({
  id: 7, created_at: "2026-12-26T17:10:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Boncuk", operator_email: "a@x.com",
  input_type: "image", result_summary: "FGS 2/10 (hafif)", result_detail: { fgs_total: 2 }, confidence: null, review_status: "approved", ...extra,
});
const props = (extra: Partial<AnalysisHistoryRowProps> = {}): AnalysisHistoryRowProps => ({
  record: record(), owner: false, deleting: false, onPress: jest.fn(), onPdf: jest.fn(), onDelete: jest.fn(), ...extra,
});
beforeEach(() => setWindow(1280));
afterAll(() => setWindow(750, 1334, 2));
const main = () => screen.getByTestId("ai-ac-7");

it("geniş ekranda tek satır: saat, modül, hasta, sonuç, hekimin kararı; PDF ve ⋮ satırın basışından ayrı", () => {
  const p = props();
  render(<AnalysisHistoryRow {...p} />);
  for (const text of ["17:10", "Yüz Ağrısı", "Boncuk", "FGS 2/10 (hafif)", T("ai.pro.degerlendirme.hekimOnayladi")]) expect(screen.getByText(text)).toBeTruthy();
  fireEvent.press(screen.getByTestId("ai-pdf-7"));
  expect([jest.mocked(p.onPdf).mock.calls.length, jest.mocked(p.onPress).mock.calls.length]).toEqual([1, 0]);
  fireEvent.press(main());
  expect(p.onPress).toHaveBeenCalledTimes(1);
});

it("KRİTİK (UX-104): silme satırda düğme değil, ⋮ menüsündedir; ⋮ yeniden basılınca menü kapanır", () => {
  const p = props();
  render(<AnalysisHistoryRow {...p} />);
  const del = () => screen.queryByLabelText(T("ai.gecmis.kaydiSilEtiketi", { ad: "Yüz Ağrısı" }));
  const more = () => screen.getByTestId("ai-diger-7");
  expect([del(), more().props.accessibilityState.expanded]).toEqual([null, false]);
  fireEvent.press(more());
  expect(more().props.accessibilityState.expanded).toBe(true);
  fireEvent.press(more());
  expect(del()).toBeNull();
  fireEvent.press(more());
  fireEvent.press(del()!);
  expect(p.onDelete).toHaveBeenCalledTimes(1);
  expect(del()).toBeNull();
});

it("silinirken menüdeki satır 'Siliniyor…' yazar ve basılmaz", () => {
  const p = props({ deleting: true });
  render(<AnalysisHistoryRow {...p} />);
  fireEvent.press(screen.getByTestId("ai-diger-7"));
  fireEvent.press(screen.getByText(T("ai.gecmis.siliniyor")));
  expect(p.onDelete).not.toHaveBeenCalled();
});

it("KRİTİK: ayrıntı altta açılıyorsa açık / kapalı, sağda duruyorsa seçili diye bildirilir; altta açılan içerik basılan alanın dışında", () => {
  const u = render(<AnalysisHistoryRow {...props({ expanded: false })} />);
  expect([main().props.accessibilityState, main().props.accessibilityHint]).toEqual([{ expanded: false }, T("ai.gecmis.ayrintiAc")]);
  u.rerender(<AnalysisHistoryRow {...props({ expanded: true })}><Text testID="body">x</Text></AnalysisHistoryRow>);
  expect([main().props.accessibilityState, main().props.accessibilityHint]).toEqual([{ expanded: true }, T("ai.gecmis.ayrintiKapat")]);
  expect(main().props.accessibilityLabel).toBe(T("ai.gecmis.kayitEtiketi", { ad: "Yüz Ağrısı", acik: T("ai.gecmis.acikEk") }));
  expect([screen.queryByTestId("body") === null, within(main()).queryByTestId("body")]).toEqual([false, null]);
  u.rerender(<AnalysisHistoryRow {...props({ selected: true })} />);
  expect([main().props.accessibilityState, main().props["aria-current"], main().props.accessibilityHint]).toEqual([{ selected: true }, "true", undefined]);
  u.rerender(<AnalysisHistoryRow {...props()} />);
  expect(main().props["aria-current"]).toBeUndefined();
});

it("seçim kipinde satır onay kutusudur; PDF ve ⋮ yok", () => {
  const u = render(<AnalysisHistoryRow {...props({ checked: false })} />);
  const box = () => screen.getByTestId("ai-secim-7");
  expect([box().props.accessibilityRole, box().props.accessibilityState, box().props.accessibilityLabel]).toEqual(["checkbox", { checked: false }, T("ai.gecmis.secimEtiketi", { ad: "Yüz Ağrısı" })]);
  expect([screen.queryByTestId("ai-pdf-7"), screen.queryByTestId("ai-diger-7")]).toEqual([null, null]);
  u.rerender(<AnalysisHistoryRow {...props({ checked: true })} />);
  expect(box().props.accessibilityState).toEqual({ checked: true });
});

it("telefonda iki satır: üstte modül ve saat, altta hasta · sonuç · karar; alanı boş kayıtta ayraç kalmaz", () => {
  setWindow(390);
  const u = render(<AnalysisHistoryRow {...props({ expanded: false })} />);
  expect(screen.getByText(`Boncuk · FGS 2/10 (hafif) · ${T("ai.pro.degerlendirme.hekimOnayladi")}`)).toBeTruthy();
  expect(screen.getByText("17:10")).toBeTruthy();
  expect(screen.queryByTestId("ai-pdf-7")).toBeNull();
  u.rerender(<AnalysisHistoryRow {...props({ record: record({ patient_name: "", result_summary: "", review_status: undefined, created_at: "" }) })} />);
  expect(screen.queryByText(/·/)).toBeNull();
  expect(screen.queryByText("17:10")).toBeNull();
});

it("geniş ekranda alanı boş kayıtta boş yazı çizilmez", () => {
  render(<AnalysisHistoryRow {...props({ record: record({ patient_name: "", result_summary: "", review_status: "", created_at: "" }) })} />);
  expect(within(main()).queryAllByText(/.*/).map((x) => x.props.children)).toEqual(["Yüz Ağrısı"]);
});

it("KRİTİK: hayvan sahibinde sonuç günlük dille başlıktır, altında hayvan ve tarih (geniş ekranda da); hekim verdiyse kararı da", () => {
  render(<AnalysisHistoryRow {...props({ owner: true })} />);
  expect(screen.getByText(T("ai.hayvanSahibi.ozet.hafif"))).toBeTruthy();
  expect(screen.getByText(`Boncuk · 26.12.2026 17:10 · ${T("ai.pro.degerlendirme.hekimOnayladi")}`)).toBeTruthy();
  expect(screen.queryByText(/FGS/)).toBeNull();
});

it("simge modülündür; bilinmeyen modülde genel simge, hayvan sahibinde hastalık değerlendirmesi liste simgesi", () => {
  const icon = (module_id: string, owner = false, checked?: boolean) => {
    const u = render(<AnalysisHistoryRow {...props({ record: record({ module_id }), owner, checked })} />);
    const found = [ClipboardList, Crosshair, ScanSearch, Stethoscope].filter((I) => u.UNSAFE_queryAllByType(I).length > 0);
    u.unmount();
    return found;
  };
  expect([icon("cat_organ"), icon("yeni"), icon("disease"), icon("disease", true)]).toEqual([[Crosshair], [ScanSearch], [Stethoscope], [ClipboardList]]);
});
