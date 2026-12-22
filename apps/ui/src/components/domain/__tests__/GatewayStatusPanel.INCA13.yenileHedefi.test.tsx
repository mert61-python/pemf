// Author: mertaygn, cglrgrkn
/**
 * INC-A-13 (A:G5-K kapanışı, Y583 · SHP-13 h kalanı): Ana Ekran › Sistem Durumu kartının "↻" (yenile) düğmesi ölçüde 31 px
 * (`ZINCIR/R242/ekran_turu_2112/tarama`) — dokunma hedefi tabanı 44 px (`touch.min`, WCAG / Android; ölçekle küçülmez). Düğme hem
 * genişlikte hem yükseklikte en az `touch.min` olmalı ve dokunulunca yoklamayı yeniden yapmalı (yenile işi kaybolmaz).
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { StyleSheet, type ViewStyle } from "react-native";
import { touch } from "@/theme/tokens";

const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: true }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const TEMEL = { mqttConnected: false, brokerRunning: false, bridgeConnected: false, networkOnline: true, hotspotActive: true };

test("INC-A-13: ↻ düğmesi en az touch.min (44 px) genişlik VE yükseklik; içerik ortada", async () => {
  mockGet.mockResolvedValue(TEMEL);
  const ekran = render(<GatewayStatusPanel />);
  await act(async () => {});
  const dugme = ekran.getByLabelText("Sistem durumunu yenile");
  const s = StyleSheet.flatten(dugme.props.style as ViewStyle) as ViewStyle;
  expect(touch.min).toBeGreaterThanOrEqual(44);
  expect(Number(s.minWidth)).toBeGreaterThanOrEqual(touch.min);
  expect(Number(s.minHeight)).toBeGreaterThanOrEqual(touch.min);
  expect(s.alignItems).toBe("center");
  expect(s.justifyContent).toBe("center");
});

test("INC-A-13: büyüyen ↻ dokunulunca yoklamayı YENİDEN yapar", async () => {
  mockGet.mockReset().mockResolvedValue(TEMEL);
  const ekran = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  await act(async () => {
    fireEvent.press(ekran.getByLabelText("Sistem durumunu yenile"));
  });
  expect(mockGet).toHaveBeenCalledTimes(2);
  expect(mockGet).toHaveBeenLastCalledWith("/gateway/status", null, { silent: true });
});
