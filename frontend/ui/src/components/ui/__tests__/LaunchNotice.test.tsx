// Author: mertaygn, cglrgrkn
import React from "react";
import { StyleSheet, Text } from "react-native";
import { KeyRound } from "lucide-react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Button } from "@/components/ui/Button";
import { LaunchNotice, LaunchNoticeRow } from "@/components/ui/LaunchNotice";
import { getDesign } from "@/theme/design";

const width = (px: number) =>
  jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width: px, height: 900, scale: 1, fontScale: 1 });
const later = jest.fn();
const notice = (extra: object = {}) => (
  <LaunchNotice icon={<KeyRound />} title="Başlık" text="Açıklama" action={<Button label="Göster" size="sm" variant="secondary" />}
    dismiss={{ label: "Sonra", hint: "Sonra: bu açılışta gizler", onPress: later, testID: "later" }} testID="notice" {...extra} />
);
beforeEach(() => later.mockClear());
afterEach(() => jest.restoreAllMocks());

it("geniş ekranda açıklama ve yazılı erteleme düğmesi; ekran okuyucu ne olacağını söyler", () => {
  width(1440);
  const u = render(notice());
  expect([u.queryByText("Açıklama"), u.queryByText("Sonra")]).not.toContain(null);
  fireEvent.press(u.getByLabelText("Sonra: bu açılışta gizler"));
  expect(later).toHaveBeenCalledTimes(1);
});

it("telefonda (s. 146) tek satır: açıklama ancak bölüm açılınca, erteleme X ile; meşgulken X basılmaz", () => {
  width(390);
  const u = render(notice());
  expect([u.queryByText("Açıklama"), u.queryByText("Sonra")]).toEqual([null, null]);
  fireEvent.press(u.getByLabelText("Sonra: bu açılışta gizler"));
  expect(later).toHaveBeenCalledTimes(1);
  u.rerender(notice({ dismiss: { label: "Sonra", onPress: later, disabled: true } }));
  fireEvent.press(u.getByLabelText("Sonra"));
  expect(later).toHaveBeenCalledTimes(1);
  u.rerender(notice({ children: <Text>İçerik</Text> }));
  expect([u.queryByText("Açıklama"), u.queryByText("İçerik")]).not.toContain(null);
});

it("KRİTİK: 320 px'te ve büyük yazıda sözcük ortadan bölünmez: yazıya yer kalmazsa düğmeler alta iner", () => {
  const words = (px: number, fontScale: number, title = "Başlık") => {
    jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width: px, height: 700, scale: 1, fontScale });
    const u = render(notice({ title }));
    const line = StyleSheet.flatten((u.getByTestId("notice").children[0] as unknown as { props: { style: object } }).props.style) as { flexWrap?: string };
    const main = StyleSheet.flatten(u.getByText(title).parent!.parent!.parent!.parent!.props.style) as { minWidth: number };
    u.unmount();
    return [line.flexWrap, main.minWidth];
  };
  const room = (title: string) => words(390, 1, title)[1] as number;
  expect(words(390, 1)[0]).toBe("wrap");
  // yer en UZUN sözcüğe göredir: kısa sözcük eklemek değiştirmez, uzun sözcük ve büyük yazı büyütür
  expect(room("Kayıtlarınızın yedeği")).toBe(room("Kayıtlarınızın"));
  expect(room("Kayıtlarınızın")).toBeGreaterThan(room("yedeği") + 50);
  expect(words(390, 1.2, "Kayıtlarınızın")[1]).toBeGreaterThan(room("Kayıtlarınızın"));
  expect(words(320, 2, "Kayıtlarınızınkilerdenmişçesine")[1]).toBe(320 - 2 * 14 - 2 * getDesign({ phone: true, owner: false, large: false }).space.lg); // satırdan geniş istenirse taşardı
});

it("satır açılıp kapanan bölümü duyurur; açıkken tam genişlik alır", () => {
  width(1440);
  const toggle = jest.fn();
  const u = render(notice({ onToggle: toggle, dismiss: undefined }));
  const line = () => u.getByRole("button", { name: /Başlık/ });
  expect(line().props.accessibilityState).toEqual({ expanded: false });
  expect(u.getByTestId("notice")).toHaveStyle({ flexBasis: 400 });
  fireEvent.press(line());
  expect(toggle).toHaveBeenCalledTimes(1);
  u.rerender(notice({ onToggle: toggle, dismiss: { label: "Sonra", onPress: later }, children: <Text>İçerik</Text> }));
  expect(line().props.accessibilityState).toEqual({ expanded: true });
  expect(u.getByTestId("notice")).toHaveStyle({ flexBasis: "100%" });
  expect([u.queryByText("İçerik"), u.queryByLabelText("Sonra")]).not.toContain(null);
});

it("hiç satır yokken kap yer tutmaz: satırların alt boşluğu kadar geri çekilir", () => {
  width(1440);
  const row = render(<LaunchNoticeRow>{null}</LaunchNoticeRow>).toJSON() as unknown as { props: { style: object } };
  expect(StyleSheet.flatten(row.props.style)).toMatchObject({ marginBottom: -getDesign({ phone: false, owner: false, large: false }).layout.gap });
});
