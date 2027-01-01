// Author: mertaygn, cglrgrkn
/** 2.4.5 YE-6 — «Sistem durumunu yenile» sunucuya soruyor, değerler aynı kalınca ekranda hiçbir şey değişmiyordu. Basış yanıtlanır; 8 sn'lik yoklama susar. */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: "online", espEtkin: false }, wsConnected: true }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

it("KRİTİK: basınca neyin yenilendiği, okunamazsa nedeni ve çaresi; kendiliğinden yoklama ileti göstermez", async () => {
  jest.useFakeTimers();
  mockGet.mockResolvedValue({ networkOnline: true, hotspotActive: false });
  const u = render(<GatewayStatusPanel />);
  await act(async () => { jest.advanceTimersByTime(16_500); });
  expect([mockGet.mock.calls.length, mockToast.mock.calls.length]).toEqual([3, 0]);
  const press = () => act(async () => { fireEvent.press(u.getByLabelText("Sistem durumunu yenile")); });
  await press();
  mockGet.mockResolvedValue(null);
  await press();
  expect(mockToast.mock.calls).toEqual([["Sistem durumu yenilendi.", "success"], ["Güncellenemedi. Bağlantıyı kontrol edip yeniden deneyin.", "error"]]);
  u.unmount();
  jest.useRealTimers();
});
