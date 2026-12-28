// Author: mertaygn, cglrgrkn
/**
 * SHP-14 d (sahip 21-12 telefon turu) + SHP-9 b — Raporlar "Son 7 gün" grafiği:
 *  (1) SON GÜNÜN TARİHİ KESİK idi: grafik kitaplığı etiketi sabit bir sol pay ve çubuk oranıyla yerleştiriyordu. Artık her gün eşit pay alır,
 *      tarihi ve çubuğu o payın ortasındadır → son gün de kartın içindedir, genişlik ne olursa olsun.
 *  (2) SVG YAZISI TIRNAKLI idi: SVG <Text> uygulamanın yazı tipi köküne (theme/fonts.ts) uğramaz. Grafikte SVG yoktur; yazılar RN metnidir.
 * ⚠️ MUTASYON: günlerin payı eşit olmaktan çıkarsa ya da SVG geri gelirse KIRMIZI.
 */
import { StyleSheet, View } from "react-native";
import { render } from "@testing-library/react-native";
import { DailySessionsChart } from "@/components/domain/DailySessionsChart";

const SON7 = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((date, i) => ({ date, count: i + 1 }));
const stil = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;

it("KRİTİK: yedi gün eşit pay alır (çubuk ve tarih aynı ortada); çubuk payının yarısıdır", () => {
  const u = render(<DailySessionsChart days={SON7} />);
  const cubuklar = u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible);
  expect(cubuklar).toHaveLength(7);
  for (const s of cubuklar) expect(stil(s)).toMatchObject({ flex: 1, minWidth: 0, alignItems: "center" });
  for (const g of ["15.12", "21.12"]) expect(stil(u.getByText(g, { includeHiddenElements: true }))).toMatchObject({ flex: 1, minWidth: 0, textAlign: "center" });
  expect(stil(u.getByTestId("report-day-bar-6")).width).toBe("50%");
});

it("KRİTİK: grafikte SVG yok; ekran okuyucu her günü tarihi ve sayısıyla duyar", () => {
  const u = render(<DailySessionsChart days={SON7} />);
  expect(JSON.stringify(u.toJSON())).not.toMatch(/RNSVG/);
  expect(u.getByLabelText("21.12.2026: 7 seans")).toBeTruthy();
});
