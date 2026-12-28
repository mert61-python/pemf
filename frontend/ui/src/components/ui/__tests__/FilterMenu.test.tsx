// Author: mertaygn, cglrgrkn
/** TG2e (tasarım s. 143) — telefonda listenin süzgeci tek düğmenin menüsünde; etkin süzgeç çip olarak yazar, basınca kalkar. */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));

jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon() }));

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { FilterChip, FilterMenu } from "@/components/ui/FilterMenu";

it("düğme menüyü açar, seçim yapılınca menü kapanır; düğmenin adı ve açık olduğu ekran okuyucuda", () => {
  const onAll = jest.fn();
  render(<FilterMenu testID="f" items={[{ key: "all", label: "Tüm Klinik", onPress: onAll, selected: false, testID: "all" }]} />);
  const button = () => screen.getByTestId("f");
  expect(button().props.accessibilityLabel).toBe(i18n.t("kabuk.suzgec.ad"));
  expect([button().props.accessibilityState.expanded, screen.queryByTestId("f-menu")]).toEqual([false, null]);
  fireEvent.press(button());
  expect(button().props.accessibilityState.expanded).toBe(true);
  fireEvent.press(screen.getByTestId("all"));
  expect(onAll).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("f-menu")).toBeNull();
  fireEvent.press(button());
  fireEvent.press(screen.getByTestId("f-menu-perde"));
  expect(screen.queryByTestId("f-menu")).toBeNull();
});

it("listenin öteki işleri de menüdeyse düğmenin adı onu söyler", () => {
  render(<FilterMenu testID="f" more="Diğer işlemler" items={[{ key: "all", label: "Tümü", onPress: jest.fn(), testID: "all" }]} />);
  expect(screen.getByTestId("f").props.accessibilityLabel).toBe("Diğer işlemler");
  fireEvent.press(screen.getByTestId("f"));
  expect(screen.getByTestId("all")).toBeTruthy();
});

it("çip ne süzüldüğünü yazar, basınca kalkar; ayrı erişilebilirlik adı verilebilir", () => {
  const onRemove = jest.fn();
  const u = render(<FilterChip label="Tüm Klinik" onRemove={onRemove} testID="c" />);
  expect(screen.getByText("Tüm Klinik")).toBeTruthy();
  expect(screen.getByTestId("c").props.accessibilityLabel).toBe(i18n.t("kabuk.suzgec.kaldir", { ad: "Tüm Klinik" }));
  fireEvent.press(screen.getByTestId("c"));
  expect(onRemove).toHaveBeenCalledTimes(1);
  u.rerender(<FilterChip label="Hasta: Mia" accessibilityLabel="Mia süzgecini kaldır" onRemove={onRemove} testID="c" />);
  expect(screen.getByTestId("c").props.accessibilityLabel).toBe("Mia süzgecini kaldır");
});
