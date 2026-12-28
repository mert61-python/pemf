// Author: mertaygn, cglrgrkn
/**
 * SHP-9 (c) + (e2) — Raporlar "Son 7 gün":
 *  (c) gün etiketi AY-GÜN ("12-15") idi → etkin dilin gün.ay biçimi: TR "15.12", EN (en-GB) "15/12" (tek kaynak `utils/tarihBicimi.gunAyMetni`).
 *  (e2) sayı çubuğun tepesine biniyordu → açık renk ve tepeden boşluk. Seanssız gün "0" yazar (tasarım s. 60): çubuğu yoktur, sayısı taban
 *       çizgisinin üstünde durur — "veri mi yok, seans mı yok" sorusu kalmaz.
 */
import { StyleSheet, View } from "react-native";
import { act, render } from "@testing-library/react-native";
import { DailySessionsChart } from "@/components/domain/DailySessionsChart";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { colors } from "@/theme/tokens";
import { gunAyMetni } from "@/utils/tarihBicimi";

const depo = { setItem: async () => undefined };
const SON7 = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((date, i) => ({ date, count: i % 3 }));
const GIZLI = { includeHiddenElements: true };
const stil = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
beforeEach(() => setWindow(1280));
afterEach(async () => {
  setWindow(750, 1334, 2);
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("KRITIK SHP-9 c: TR gün etiketi gün.ay ('15.12' … '21.12'), ay-gün DEĞİL", () => {
  const u = render(<DailySessionsChart days={SON7} />);
  expect(u.getByText("15.12", GIZLI)).toBeTruthy();
  expect(u.getByText("21.12", GIZLI)).toBeTruthy();
  expect(u.queryByText("12-15", GIZLI)).toBeNull();
});

it("KRITIK SHP-9 c: EN (en-GB) '15/12'; saniye / ms epoch da aynı biçimde (tek kaynak gunAyMetni)", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  const u = render(<DailySessionsChart days={SON7} />);
  expect(u.getByText("15/12", GIZLI)).toBeTruthy();
  expect(u.getByText("21/12", GIZLI)).toBeTruthy();
  const ms = new Date(2026, 10, 7, 12).getTime();
  expect(gunAyMetni(ms)).toBe("07/11");
  expect(gunAyMetni("2026-11-07")).toBe("07/11");
  expect(gunAyMetni(null)).toBeNull();
  expect(gunAyMetni("abc")).toBeNull();
});

it("KRITIK SHP-9 e2: sayı AÇIK renk ve çubuğun tepesinden boşluklu; seanssız gün '0' yazar, çubuğu yoktur", () => {
  const u = render(<DailySessionsChart days={SON7} />);
  const sayi = u.getAllByText("2")[0];
  expect(stil(sayi).color).toBe(colors.text);
  const gunler = u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible);
  expect(Number(stil(gunler[2]).gap)).toBeGreaterThan(0);
  expect(u.getAllByText("0")).toHaveLength(3);
  expect(stil(u.getByTestId("report-day-bar-0")).height).toBe(0);
  expect(Number(stil(u.getByTestId("report-day-bar-2")).height)).toBe(2 * Number(stil(u.getByTestId("report-day-bar-1")).height));
});

it("SHP-9 c: geçersiz sayısal tarih (NaN epoch) '—' — uydurma gün yazılmaz", () => {
  expect(render(<DailySessionsChart days={[{ date: Number.NaN, count: 1 }]} />).getByText("—", GIZLI)).toBeTruthy();
});
