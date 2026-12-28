// Author: mertaygn, cglrgrkn
/** Seans modu dağılımı (tasarım s. 60): çubuğun boyu yüzdesidir; tek mod çubuksuz tek satır (INC-D-37 e3); uzun ad kendi satırında. */
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { SessionModeShares } from "@/components/domain/SessionModeShares";
import { modeShares } from "@/utils/sessionReport";

const ciz = (d: Record<string, unknown>) => render(<SessionModeShares modes={modeShares(d)} />);
const en = (u: ReturnType<typeof ciz>, i: number) => StyleSheet.flatten(u.getByTestId(`report-mode-bar-${i}`).props.style).width;

it("iki mod: ad · çubuk · yüzde, altında sayılar; çok seanslı başta", () => {
  const u = ciz({ Otomatik: 2, Manuel: 8 });
  expect([en(u, 0), en(u, 1)]).toEqual(["80%", "20%"]);
  expect(u.getByLabelText("Manuel: %80")).toBeTruthy();
  expect(u.getByLabelText("Otomatik: %20")).toBeTruthy();
  expect(u.getByText("Manuel 8 seans · Otomatik 2 seans")).toBeTruthy();
  expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
});

it("tek mod: çubuk yok, 'Manuel · 4 seans'", () => {
  const u = ciz({ Manuel: 4 });
  expect(u.getByTestId("kpi-tek-mod").props.children).toBe("Manuel · 4 seans");
  expect(u.queryByTestId("report-mode-bar-0")).toBeNull();
});

it("uzun ad çubuğun soluna sıkışmaz: ad bütün satırı alır, çubuk altında", () => {
  const genislik = (u: ReturnType<typeof ciz>, ad: string) => StyleSheet.flatten(u.getByText(ad).props.style).width;
  expect(genislik(ciz({ Manuel: 3, Otomatik: 1 }), "Manuel")).toBe("26%");
  const u = ciz({ Manuel: 3, "AI Pro · Fantom Tümör · Tümör T1": 1 });
  expect(genislik(u, "Manuel")).toBeUndefined();
  expect(genislik(u, "AI Pro · Fantom Tümör · Tümör T1")).toBeUndefined();
  expect(en(u, 0)).toBe("75%");
});
