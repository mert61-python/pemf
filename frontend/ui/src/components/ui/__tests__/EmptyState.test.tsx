// Author: mertaygn, cglrgrkn
/** Boş liste: ne olduğu, ne yapılacağı ve tek düğme (tasarım s. 120, 167). */
import React from "react";
import { render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { PawPrint } from "lucide-react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { colors } from "@/theme/tokens";
import { setWindow } from "../../domain/__tests__/windowSize";

it("simge, başlık, açıklama ve düğme birlikte çizilir; simgenin rengini parça verir", () => {
  const u = render(<EmptyState icon={<PawPrint />} title="Henüz hasta yok" text="İlk hastanızı ekleyin." action={<Text>Hasta ekle</Text>} testID="bos" />);
  for (const text of ["Henüz hasta yok", "İlk hastanızı ekleyin.", "Hasta ekle"]) expect(u.queryByText(text)).not.toBeNull();
  expect(u.UNSAFE_getByType(PawPrint).props.color).toBe(colors.textTertiary);
});

it("okunamayan liste boş listeden ayrılır: simge uyarı renginde ve ekran okuyucuya duyurulur", () => {
  const u = render(<EmptyState warn icon={<PawPrint />} title="Hastalar yüklenemedi" testID="hata" />);
  expect([u.UNSAFE_getByType(PawPrint).props.color, u.getByTestId("hata").props.accessibilityRole]).toEqual([colors.warn, "alert"]);
  u.rerender(<EmptyState icon={<PawPrint />} title="Henüz hasta yok" testID="hata" />);
  expect(u.getByTestId("hata").props.accessibilityRole).toBeUndefined();
});

it("bilgisayarda panel ekranı doldurur ama kısa pencerede de bir boyun altına inmez; telefonda içeriği kadardır", () => {
  const height = (w: number, h: number) => {
    setWindow(w, h);
    const u = render(<EmptyState icon={<PawPrint />} title="Henüz hasta yok" testID="bos" />);
    const { minHeight } = StyleSheet.flatten(u.getByTestId("bos").props.style);
    u.unmount();
    return minHeight;
  };
  expect([height(1280, 900), height(1280, 600), height(390, 844)]).toEqual([630, 420, 260]);
});

it("açıklama ve düğme yoksa yerleri de çizilmez", () => {
  const u = render(<EmptyState icon={<PawPrint />} title="Eşleşen kayıt yok" testID="bos" />);
  expect(u.UNSAFE_getAllByType(Text)).toHaveLength(1);
});
