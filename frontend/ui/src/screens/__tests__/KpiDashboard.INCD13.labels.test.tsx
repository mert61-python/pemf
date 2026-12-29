// Author: mertaygn, cglrgrkn
/**
 * INC-D-13 (erken inceleme D:G5-M G5M-PLT-5 / PLT-6) — Raporlar "Son 7 gün" grafiği: komşu tarihler birbirine BİNMEZ. Dar kartta tarihin yalnız
 * günü yazılır, ay başlığa geçer (tasarım s. 148); yedi günün hepsi her genişlikte yazılıdır. Kendi genişliği ölçülünce karar yenilenir.
 */
import { View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { DailySessionsChart, dateFits } from "@/components/domain/DailySessionsChart";
import { setWindow } from "@/components/domain/__tests__/windowSize";

const GUNLER = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((date, i) => ({ date, count: i + 1 }));
const GIZLI = { includeHiddenElements: true }; // tarih satırı ekran okuyucuya gizli: çubuk kendi tarihini söyler

async function ciz(genislik: number, days = GUNLER) {
  setWindow(genislik < 700 ? 390 : 1280);
  const u = render(<DailySessionsChart days={days} />);
  const olcen = u.UNSAFE_getAllByType(View).find((v) => typeof v.props.onLayout === "function")!;
  await act(async () => { fireEvent(olcen, "layout", { nativeEvent: { layout: { width: genislik, height: 200 } } }); });
  return u;
}
afterEach(() => setWindow(750, 1334, 2));

it.each([260, 300])("KRITIK INC-D-13: %i px telefon kartında yalnız gün yazılır, ay başlıkta; yedi gün de var", async (w) => {
  const u = await ciz(w);
  for (const g of ["15", "16", "17", "18", "19", "20", "21"]) expect(u.getByText(g, GIZLI)).toBeTruthy();
  expect(u.queryByText("21.12", GIZLI)).toBeNull();
  expect(u.getByText("Son 7 gün")).toBeTruthy();
  expect(u.getByText("Aralık")).toBeTruthy();
});

it("KARŞIT INC-D-13: geniş kartta tarih tam, başlıkta toplam", async () => {
  const u = await ciz(900);
  for (const g of ["15.12", "18.12", "21.12"]) expect(u.getByText(g, GIZLI)).toBeTruthy();
  expect(u.getByText("Son 7 gün — seans sayısı")).toBeTruthy();
  expect(u.getByText("Toplam 28")).toBeTruthy();
});

it("KRITIK: tam tarih ancak beş karakteri + payı sığarsa yazılır (karakter ≈ 0,62 em)", () => {
  expect(dateFits(5 * 0.62 * 14 + 4, 14)).toBe(true);
  expect(dateFits(5 * 0.62 * 14 + 3, 14)).toBe(false);
  expect(dateFits(60, 28)).toBe(false); // yazı büyütme 2,0
});

it("dar kartta tarih çözülemezse ay uydurulmaz, toplam yazar", async () => {
  const u = await ciz(300, GUNLER.map((g) => ({ ...g, date: "abc" })));
  expect(u.getAllByText("abc", GIZLI)).toHaveLength(7);
  expect(u.getByText("Toplam 28")).toBeTruthy();
});
