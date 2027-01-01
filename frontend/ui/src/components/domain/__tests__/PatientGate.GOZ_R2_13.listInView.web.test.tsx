/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * Göz bulgusu R2 13 (2.4.5): Seans'ta hasta satırına basınca liste ACİL DURDUR'un altında açılır (tasarım s. 21). Seans sürerken araya seans kartı
 * girer, liste ekranın altında kalıyordu; kullanıcı açıldığını görmeyip yeniden basıyordu. KURAL: listenin başı görünmüyorsa sayfa ona gider.
 * ACİL DURDUR'un yeri değişmez; sayfanın tepesinde yapışık duran düğme listenin başını örtmez. GERÇEK: PatientGate, seçici, ölçü. SAHTE: ağ, bağlamlar.
 */
const mockNav = { selectedPatient: null as null | Record<string, string>, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: true, isResearcher: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com" }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true }) }));
let mockGive: (list: unknown) => void = () => {};
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(() => new Promise((done) => { mockGive = done; })) }));

import React, { act } from "react";
import { View } from "react-native";
import { PatientGate } from "@/components/domain/PatientGate";
import { PatientPickerOutlet } from "@/components/domain/PatientPickerOutlet";
import { STOP_BAR_MIN_HEIGHT } from "@/components/ui/stopBarPlacement";
import { ScrollToProvider, type ScrollTo } from "@/context/ScrollToContext";
import { dugmeAlandaMi, type Olculebilir } from "@/utils/visibleArea";
import { Sahne } from "../../../context/__tests__/operatorRig";

const AREA = { top: 60, height: 700 };
const BONCUK = { id: "1", name: "Boncuk", species: "Kedi" };
const LISTE = { total: 2, data: [BONCUK, { id: "2", name: "Maviş", species: "Kedi" }] };
/** Kabuğun yaptığı: hedef görünmüyorsa kaydır. Her çağrıda hedefin ölçüsü ve kararı. */
const calls: { top: number; height: number; moved: boolean }[] = [];
const shell: ScrollTo = (target, options) => {
  expect(options).toEqual({ ifHidden: true });
  const area: Olculebilir = { measureInWindow: (cb) => cb(0, AREA.top, 400, AREA.height) };
  target?.measureInWindow?.((_x, top, _w, height) => dugmeAlandaMi(area, 76, target, (visible) => calls.push({ top, height, moved: !visible })));
};
let listTop = 0;
let listHeight = 0;
let boxes: jest.SpyInstance;
let s: Sahne;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const screen = (props: object = {}) => (
  <ScrollToProvider value={shell}>
    <PatientGate soft pickerInContent {...props}><View testID="stop" /><PatientPickerOutlet /></PatientGate>
  </ScrollToProvider>
);
const openList = async () => {
  const label = mockNav.selectedPatient ? "Değiştir" : "Hasta seçin";
  const row = [...document.querySelectorAll('[role="button"]')].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(label));
  await act(async () => { (row as HTMLElement).click(); });
  await settle();
};
const arrive = async (height: number) => { listHeight = height; await act(async () => { mockGive(LISTE); }); await settle(); };

beforeEach(() => {
  calls.length = 0;
  mockNav.selectedPatient = BONCUK;
  listHeight = 106; // liste gelene dek dönen halka
  boxes = jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => (
    { x: 0, y: listTop, left: 0, top: listTop, right: 360, bottom: listTop + listHeight, width: 360, height: listHeight, toJSON: () => ({}) } as DOMRect));
  s = new Sahne();
});
afterEach(async () => { await s.sok(); boxes.mockRestore(); });

it("KRİTİK: seans sürerken ekranın altında açılan listeye sayfa gider; yapışık ACİL DURDUR'un boyu kadar pay kalır", async () => {
  listTop = 720;
  await s.ciz(screen({ seansSuruyor: true }));
  await openList();
  await arrive(900);
  expect(calls).toEqual([
    { top: 720 - STOP_BAR_MIN_HEIGHT, height: 106 + STOP_BAR_MIN_HEIGHT, moved: true },
    { top: 720 - STOP_BAR_MIN_HEIGHT, height: 240 + STOP_BAR_MIN_HEIGHT, moved: true },
  ]);
});

it("GEÇ GELEN VERİ: açılınca sığan kutu kayıtlar gelince taşıyorsa sayfa o zaman gider", async () => {
  listTop = 520;
  await s.ciz(screen({ seansSuruyor: true }));
  await openList();
  expect(calls.map((c) => c.moved)).toEqual([false]);
  await arrive(900);
  expect(calls.map((c) => c.moved)).toEqual([false, true]);
});

it("KARŞIT: seans yokken başı görünen liste sayfayı oynatmaz, liste ne kadar uzun olursa olsun", async () => {
  listTop = 212;
  mockNav.selectedPatient = null;
  await s.ciz(screen());
  await openList();
  await arrive(3000);
  expect(calls.map((c) => c.moved)).toEqual([false, false]);
});

it("KARŞIT: satırının hemen altında açılan liste (Yapay zekâ; seans sürerken seçilmemiş hasta) kaydırma istemez", async () => {
  listTop = 720;
  await s.ciz(screen({ pickerInContent: false }));
  await openList();
  await arrive(900);
  await s.sok();
  s = new Sahne();
  mockNav.selectedPatient = null;
  await s.ciz(screen({ seansSuruyor: true }));
  await openList();
  await arrive(900);
  expect(document.body.textContent).toContain("Maviş");
  expect(calls).toEqual([]);
});
