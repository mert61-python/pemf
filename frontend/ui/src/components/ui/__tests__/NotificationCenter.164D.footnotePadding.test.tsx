// Author: mertaygn, cglrgrkn
/** Bildirim listesinin altındaki açıklama pencerenin sol kenarına yapışıktı (2.4.6, gerçek telefon): bildirim satırlarıyla aynı paydan başlar. */
import { StyleSheet, View, type ViewStyle } from "react-native";
import { render } from "@testing-library/react-native";
import { NotificationCenter } from "@/components/ui/NotificationCenter";

jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { notifications: [{ id: 1, message: "Bağlandı", level: "success", timestamp: "2026-12-22T10:30:00" }] } }),
}));

it("açıklama, bildirim satırlarının payından başlar; üstünde ve altında boşluk vardır", () => {
  const u = render(<NotificationCenter />);
  const satir = u.UNSAFE_getAllByType(View).map((v) => StyleSheet.flatten(v.props.style as ViewStyle) ?? {}).find((s) => s.borderTopWidth === 1)!;
  const yazi = StyleSheet.flatten(u.getByTestId("bildirim-butun-seanslar").props.style) as ViewStyle;
  expect(satir.paddingHorizontal).toBeGreaterThan(0);
  expect(yazi.paddingHorizontal).toBe(satir.paddingHorizontal);
  expect(yazi.paddingVertical).toBeGreaterThan(0);
});
