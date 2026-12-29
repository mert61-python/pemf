// Author: mertaygn, cglrgrkn
/**
 * Kabuğun açılan menüsü: bilgisayarda üst çubuğun altında kutu, telefonda alttan yaprak. Telefonda son satır ACİL DURDUR'un altında kalmaz,
 * kutu ekrandan taşmaz.
 */
let mockPhone = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockPhone ? m.sahteTelefon({ width: 320, height: 640 }) : m.sahteMasaustu();
  },
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({
  ModalEmergencyStop: (p: { onHeight: (space: number) => void }) => {
    const { Text: T } = jest.requireActual("react-native");
    return <T testID="cubuk" onPress={() => p.onHeight(64)}>dur</T>;
  },
}));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Bell, Settings } from "lucide-react-native";
import { MenuDivider, MenuItem, MenuPopup } from "@/components/ui/MenuPopup";

const card = (u: ReturnType<typeof render>) => StyleSheet.flatten(u.getByTestId("menu").props.style) as Record<string, number>;
const draw = (onClose = jest.fn()) =>
  render(
    <MenuPopup visible onClose={onClose} title="Bildirimler" actions={<Text>Temizle</Text>} testID="menu">
      <MenuItem label="Ayarlar" icon={Settings} onPress={jest.fn()} />
      <MenuDivider />
    </MenuPopup>,
  );

it("bilgisayarda düğmeler başlıkta, kapat düğmesi yok; kutu ekrandan taşmaz", () => {
  mockPhone = false;
  const u = draw();
  expect(u.getByText("Temizle")).toBeTruthy();
  expect(u.queryByLabelText("Kapat")).toBeNull();
  expect(card(u).maxWidth).toBeLessThanOrEqual(1280);
  const tall = card(u).maxHeight;
  expect(tall).toBeLessThan(800);
  // Rayda (yan telefon, tablet) çubuk ekranın altındadır: kutu onun üstünde biter.
  fireEvent.press(u.getByTestId("cubuk"));
  expect(card(u).maxHeight).toBe(tall - 64);
  // Bildirimler (s. 71): liste boşken de sağ sütun genişliğinde; düğmesiz menü adları kadar yer kaplar.
  expect(card(u).width).toBe(card(u).maxWidth);
  const plain = render(<MenuPopup visible onClose={jest.fn()} title="Profil" testID="menu"><Text>Hesap</Text></MenuPopup>);
  expect(card(plain).width).toBeUndefined();
});

it("KRİTİK: telefonda yaprak tam ende ve kapat düğmeli; ACİL DURDUR'un yeri altta ayrılır", () => {
  mockPhone = true;
  const kapat = jest.fn();
  const u = draw(kapat);
  const bos = card(u).paddingBottom;
  fireEvent.press(u.getByTestId("cubuk"));
  expect(card(u).paddingBottom - bos).toBe(64);
  expect(bos).toBeGreaterThanOrEqual(20); // güvenli alan
  expect(card(u).maxWidth).toBe(320);
  expect(u.getByText("Temizle")).toBeTruthy();
  fireEvent.press(u.getByLabelText("Kapat"));
  expect(kapat).toHaveBeenCalledTimes(1);
});

it("satır: seçili, kapalı, etkin rota ve uzun ad ekran okuyucuya doğru söylenir", () => {
  const bas = jest.fn();
  const u = render(
    <>
      <MenuItem label="Hastalar" icon={Settings} onPress={bas} selectable selected current testID="a" />
      <MenuItem label="Tanıtımlar · seans sürüyor" icon={Bell} onPress={bas} disabled testID="b" />
      <MenuItem label="E-posta hesapları · cok.uzun@klinik.com" icon={Bell} onPress={bas} accessibilityLabel="E-posta hesapları" testID="c" />
    </>,
  );
  expect(u.getByTestId("a").props.accessibilityState).toMatchObject({ selected: true });
  expect(u.getByTestId("a").props["aria-current"]).toBe("page");
  expect(u.getByTestId("b").props.accessibilityState).toMatchObject({ disabled: true });
  expect(u.getByTestId("b").props.onPress ?? null).toBeNull(); // kapalı satır dokunuş almaz
  expect(u.getByTestId("c").props.accessibilityLabel).toBe("E-posta hesapları");
  expect(u.getByText(/cok\.uzun/).props.numberOfLines).toBeUndefined(); // uzun e-posta ve açık hesap sayısı kesilmez, alt satıra iner
});
