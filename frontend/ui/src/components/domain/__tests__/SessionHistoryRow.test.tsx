// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 35, 143) — Geçmiş'in seans satırı: bilgisayarda tek satır (saat, ad, ayar, süre, rozet, PDF, ⋮), telefonda iki satır ve PDF ile
 * ayrıntı ⋮ yaprağında. Seçim kipinde satırın bütünü onay kutusudur, eylemleri çizilmez.
 */
let mockWindow: object;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
let mockMode = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));

import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { PastSessionPanel } from "@/components/domain/PastSessionPanel";
import { SessionHistoryRow, startLabel } from "@/components/domain/SessionHistoryRow";
import { sahteMasaustu, sahteTelefon } from "@/hooks/__tests__/responsiveMock";
import { colors } from "@/theme/tokens";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SESSION = {
  id: 7, patient_name: "Pamuk", patient_owner: "Ayşe", session_date: "2026-12-26", start_time: "16:40:00", session_status: "completed", baslatma_turu: "toplu",
  treatment_mode: "Manuel", frequency_hz: 50, duration_minutes: 20, treatment_duration: "20", patient_notes: " uyudu ",
};
const on = { onPress: jest.fn(), onDetails: jest.fn(), onNote: jest.fn(), onPdf: jest.fn(), onDelete: jest.fn() };
const draw = (p: object = {}, session: object = SESSION) => render(<SessionHistoryRow session={session} {...on} {...p} />);
const menuOf = (id = 7) => within(screen.getByTestId(`gecmis-diger-menu-${id}`));
beforeEach(() => {
  mockWindow = sahteMasaustu();
  mockMode = { userMode: "veterinarian", isExpert: true, isResearcher: false };
  Object.values(on).forEach((f) => f.mockClear());
});

it("KRİTİK (bilgisayar): saat, ad, sahip, ayar, süre, rozet ve PDF tek satırda; ⋮ menüsünde yalnız Not ve Sil", () => {
  draw();
  for (const text of ["16:40", "Pamuk", "20 dk", T("seans.durum.completed")]) expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByTestId("gecmis-tur-7").props.children).toBe(T("seans.gecmis.rozetToplu"));
  expect(screen.getByTestId("gecmis-ozet-7").props.children).toContain("50 Hz");
  expect(screen.getByTestId("gecmis-not-isareti-7")).toBeTruthy();
  expect(screen.getByTestId("gecmis-ac-7").props.accessibilityLabel).toContain(T("seans.gecmis.notVar"));
  fireEvent.press(screen.getByLabelText(T("seans.gecmis.pdfEtiketi")));
  expect(on.onPdf).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByTestId("gecmis-diger-7"));
  expect(menuOf().queryByTestId("gecmis-pdf-7")).toBeNull();
  fireEvent.press(menuOf().getByTestId("gecmis-not-7"));
  expect(on.onNote).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByTestId("gecmis-diger-7"));
  fireEvent.press(menuOf().getByTestId("gecmis-sil-7"));
  expect([on.onDelete.mock.calls.length, on.onPress.mock.calls.length]).toEqual([1, 0]);
  fireEvent.press(screen.getByTestId("gecmis-ac-7"));
  expect(on.onPress).toHaveBeenCalledTimes(1);
});

it("KRİTİK (telefon): PDF ve ayrıntı ⋮ yaprağında, süre ayar satırında; yaprağın başlığı hastayı ve zamanı söyler", () => {
  mockWindow = sahteTelefon();
  draw();
  expect(screen.queryByLabelText(T("seans.gecmis.pdfEtiketi"))).toBeNull();
  expect(screen.getByTestId("gecmis-sure-7").props.children).toBe("20 dk");
  fireEvent.press(screen.getByTestId("gecmis-diger-7"));
  expect(screen.getByText("Pamuk · 26.12.2026 16:40")).toBeTruthy();
  fireEvent.press(menuOf().getByTestId("gecmis-ayrinti-7"));
  fireEvent.press(screen.getByTestId("gecmis-diger-7"));
  fireEvent.press(menuOf().getByTestId("gecmis-pdf-7"));
  expect([on.onDetails.mock.calls.length, on.onPdf.mock.calls.length]).toEqual([1, 1]);
  fireEvent.press(screen.getByTestId("gecmis-diger-7"));
  fireEvent.press(screen.getByTestId("gecmis-diger-menu-7-perde"));
  expect(screen.queryByTestId("gecmis-diger-menu-7")).toBeNull();
});

it("GK6 YENİ-A21 / B25 (telefon): uzun durum yazısı daralıp iki satıra iner; baştan kesilmez, ⋮ düğmesini alt satıra itmez", () => {
  mockWindow = sahteTelefon();
  draw({}, { ...SESSION, session_status: "emergency_stopped", durdurma_nedeni: "stm_watchdog_uyku" });
  type Node = { props: { style?: unknown }; parent: Node | null; type: unknown };
  const css = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
  const chain: Record<string, unknown>[] = [];
  for (let n = screen.getByTestId("gecmis-durum-7") as unknown as Node | null; n && css(n).marginLeft !== "auto"; n = n.parent) if (typeof n.type === "string") chain.push(css(n));
  expect(chain).toHaveLength(3); // rozet, rozetin yeri, satırdaki kabı: üçü de daralır
  expect(chain.map((c) => c.flexShrink)).toEqual([1, 1, 1]);
  let end = screen.getByTestId("gecmis-durum-7") as unknown as Node;
  while (css(end).marginLeft !== "auto") end = end.parent as Node;
  expect(css(end).flexWrap).toBe("nowrap");
});

it("telefonda yalnız ayırt eden başlatma yazar (s. 143): Toplu ve Otomatik satırda yok, okunan etikette var; bobin ayarlı yazar", () => {
  mockWindow = sahteTelefon();
  const u = draw();
  const shown = (kind: string) => { u.rerender(<SessionHistoryRow session={{ ...SESSION, baslatma_turu: kind }} {...on} />); return screen.queryByTestId("gecmis-tur-7")?.props.children ?? null; };
  expect([shown("toplu"), shown("otomatik"), shown("bobin"), shown("ai_pro")]).toEqual([null, null, T("seans.gecmis.rozetBobin"), T("seans.gecmis.rozetAiPro")]);
  expect(shown("toplu")).toBeNull();
  expect(screen.getByTestId("gecmis-ac-7").props.accessibilityLabel).toContain(T("seans.gecmis.rozetToplu"));
});

it("KRİTİK: seçim kipinde satırın bütünü onay kutusudur; PDF ve ⋮ çizilmez", () => {
  const u = draw({ checked: false });
  const box = () => screen.getByTestId("gecmis-secim-7");
  expect([box().props.accessibilityRole, box().props.accessibilityState.checked]).toEqual(["checkbox", false]);
  expect(box().props.accessibilityLabel).toContain(T("seans.gecmis.kaydiSec"));
  expect([screen.queryByTestId("gecmis-diger-7"), screen.queryByLabelText(T("seans.gecmis.pdfEtiketi")), screen.queryByTestId("gecmis-ac-7")]).toEqual([null, null, null]);
  fireEvent.press(box());
  expect(on.onPress).toHaveBeenCalledTimes(1);
  u.rerender(<SessionHistoryRow session={SESSION} {...on} checked />);
  expect(box().props.accessibilityState.checked).toBe(true);
  expect(StyleSheet.flatten(screen.getByTestId("gecmis-satir-7").props.style).backgroundColor).toBe(colors.surfaceSelected);
});

it("sağdaki özeti gösteren satır işaretlenir (basılmamış satır işaretsiz)", () => {
  const u = draw({ selected: true });
  expect(screen.getByTestId("gecmis-ac-7").props.accessibilityState.selected).toBe(true);
  u.rerender(<SessionHistoryRow session={SESSION} {...on} selected={false} />);
  expect(screen.getByTestId("gecmis-ac-7").props.accessibilityState.selected).toBe(false);
  expect(StyleSheet.flatten(screen.getByTestId("gecmis-satir-7").props.style).backgroundColor).toBeUndefined();
});

it.each([["bilgisayar", sahteMasaustu()], ["telefon", sahteTelefon()]])("eksik kayıt (%s): olmayan alan yazılmaz, adsız kayıt adıyla anılır", (_n, w) => {
  mockWindow = w;
  mockMode = { userMode: "researcher", isExpert: false, isResearcher: true };
  draw({}, { id: 9, session_status: "stopped" });
  expect(screen.getByText(T("hasta.sozluk.arastirma.sahipsizKayit"))).toBeTruthy();
  for (const id of ["baslatma", "aralik", "ozet", "amac", "sure", "sahip", "not-isareti"]) expect([id, screen.queryByTestId(`gecmis-${id}-9`)]).toEqual([id, null]);
  expect(screen.getByTestId("gecmis-ac-9").props.accessibilityLabel).not.toMatch(/, ,|undefined|null|, $/);
  fireEvent.press(screen.getByTestId("gecmis-diger-9"));
  expect(screen.getByTestId("gecmis-diger-menu-9").props.accessibilityLabel).toBe(T("hasta.sozluk.arastirma.sahipsizKayit"));
});

it("başlatma türlerinin dördünün de adı var", () => {
  const names = (["toplu", "bobin", "ai_pro", "otomatik"] as const).map((k) => startLabel(i18n.t.bind(i18n) as never, k));
  expect(names).toEqual([T("seans.gecmis.rozetToplu"), T("seans.gecmis.rozetBobin"), T("seans.gecmis.rozetAiPro"), T("seans.gecmis.rozetOtomatik")]);
});

/** Yerleşim gerçek tarayıcıda ölçüldü (jest yerleşim yapmaz): 110 harflik boşluksuz ad 920 px yazıyor, süre / durum / PDF'in üstüne biniyordu. */
describe.each([["bilgisayar", sahteMasaustu()], ["telefon", sahteTelefon()]])("GK6 YENİ-C4 (%s): uzun hasta adı", (_n, w) => {
  const UNBROKEN = "Abcdefghij".repeat(11);
  const SPACED = "Pamuk Hanım'ın sarı kedisi ".repeat(4).trim();
  beforeEach(() => { mockWindow = w; });

  it("KRİTİK: boşluksuz ad tek satırda kısalır, sütunundan taşmaz; ekran okuyucu tamamını okur", () => {
    draw({}, { ...SESSION, patient_name: UNBROKEN, patient_owner: UNBROKEN });
    const [name, owner] = [screen.getByText(UNBROKEN), screen.getByTestId("gecmis-sahip-7")];
    expect([name.props.numberOfLines, StyleSheet.flatten(name.props.style).minWidth, StyleSheet.flatten(owner.props.style).minWidth]).toEqual([1, 0, 0]);
    expect(screen.getByTestId("gecmis-ac-7").props.accessibilityLabel).toContain(UNBROKEN);
  });
  it("KARŞIT: boşluklu ya da tireli ad kesilmez, alt satıra iner", () => {
    for (const name of [SPACED, "Karabaş-Pamuk-Zeytin-Duman-Boncuk-Mia"]) {
      draw({}, { ...SESSION, patient_name: name });
      expect([name, screen.getByText(name).props.numberOfLines]).toEqual([name, undefined]);
      screen.unmount();
    }
  });
});

/** Tarayıcıda ölçüldü (362 px): "Bobin ayarlı ·" / "Manuel · 100 Hz · 7 dk". */
it("GK6 YENİ-A13: ayar satırında \"·\" satır sonunda boşta kalmaz: parçasıyla iner, satır başına düşünce kırpılır", () => {
  mockWindow = sahteTelefon();
  draw({}, { ...SESSION, baslatma_turu: "bobin", bobin_ayar_araligi: { frequency: [76, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 4] } });
  type Node = { type: unknown; parent: Node | null; children: unknown[]; props: { style?: unknown } };
  const css = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
  const boxes = (n: Node) => { const out: Node[] = []; for (let p = n.parent; p; p = p.parent) if (typeof p.type === "string") out.push(p); return out; };
  const dots = screen.getAllByText("·") as unknown as Node[];
  expect(dots).toHaveLength(3); // tür · aralık · mod · süre
  for (const dot of dots) {
    const [part] = boxes(dot);
    expect(part.children).toHaveLength(2); // "·" ile ardındaki yazı tek parça
    const clip = boxes(dot).findIndex((b) => css(b).overflow === "hidden");
    expect([clip > 0, css(boxes(dot)[clip - 1]).marginLeft]).toEqual([true, -(css(dot).width as number)]);
  }
});

describe.each(["tr", "en"])("GK6 YENİ-B3 (%s): başlatma adı mod yazısının başında varsa bir kez yazar", (lang) => {
  beforeEach(async () => { await i18n.changeLanguage(lang); });
  afterEach(async () => { await i18n.changeLanguage("tr"); });
  const KINDS = { toplu: "rozetToplu", bobin: "rozetBobin", ai_pro: "rozetAiPro", otomatik: "rozetOtomatik" } as const;
  const count = (text: string, part: string) => text.split(part).length - 1;
  const rowText = () => within(screen.getByTestId("gecmis-ac-7")).getAllByText(/./).map((n) => n.props.children).join(" ");

  it.each([
    ["ai_pro", "AI Pro · Kedi · Böbrek"], ["ai_pro", "AI Pro"], ["otomatik", "Otomatik"],
    ["toplu", "Manuel"], ["bobin", "Manuel"],
  ] as const)("%s · %s", (kind, mode) => {
    const label = T(`seans.gecmis.${KINDS[kind]}`);
    const session = { ...SESSION, baslatma_turu: kind, treatment_mode: mode, target_condition: "Kas Spazmı", patient_notes: "" };
    draw({}, session);
    expect([rowText(), count(rowText(), label)]).toEqual([expect.stringContaining(label), 1]);
    expect(count(screen.getByTestId("gecmis-ac-7").props.accessibilityLabel, label)).toBe(1);
    screen.unmount();
    render(<PastSessionPanel session={session} onNote={jest.fn()} onDetails={jest.fn()} onPdf={jest.fn()} onCsv={jest.fn()} />);
    const repeated = kind === "ai_pro" || kind === "otomatik";
    expect(screen.queryAllByText(T("seans.detay.baslatma"))).toHaveLength(repeated ? 0 : 1);
    expect(screen.getAllByText(new RegExp(`^${T("kontrol.sekme.manuel")}|^AI Pro|^${T("kontrol.sekme.otomatik")}`))).toHaveLength(1);
  });

  it("mod yazısı başka bir adla başlıyorsa başlatma adı yazılır (yalnız baştaki tam ad sayılır)", () => {
    draw({}, { ...SESSION, baslatma_turu: "ai_pro", treatment_mode: "AI Project · AI Pro" });
    expect(screen.getByTestId("gecmis-tur-7").props.children).toBe(T("seans.gecmis.rozetAiPro"));
  });
});

it("KRİTİK (2.4.5 göz R1-18, R2-34): satırın yazısı kenara yapışmaz; seçim kipinde (⋮ yokken) durum etiketi kenar payı kadar içeride ve sağa hizalı", () => {
  const css = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, number | string>;
  for (const open of [sahteMasaustu, sahteTelefon]) {
    mockWindow = open();
    const plain = draw();
    const before = css("gecmis-satir-7");
    expect(Number(css("gecmis-ac-7").paddingVertical)).toBeGreaterThan(0);
    plain.unmount();
    const u = draw({ checked: false });
    expect(css("gecmis-satir-7").paddingRight).toBe(css("gecmis-satir-7").paddingLeft);
    expect(Number(css("gecmis-satir-7").paddingRight)).toBeGreaterThan(Number(before.paddingRight));
    u.unmount();
  }
  mockWindow = sahteMasaustu();
  draw({ checked: true });
  type Node = { props: { style?: unknown }; parent: Node | null };
  let n: Node | null = screen.getByTestId("gecmis-durum-7") as unknown as Node;
  while (n && !(StyleSheet.flatten(n.props.style as never) as { alignItems?: string; minWidth?: number } | undefined)?.minWidth) n = n.parent;
  expect(StyleSheet.flatten(n!.props.style as never)).toMatchObject({ alignItems: "flex-end" });
});
