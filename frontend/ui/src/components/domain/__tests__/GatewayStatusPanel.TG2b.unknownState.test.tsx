// Author: mertaygn, cglrgrkn
/** Sistem durumu: sunucunun bu arayüzün tanımadığı kart durumu (yeni sunucu, eski arayüz) "Aktif" ya da boş görünmez, "Bilinmiyor" yazar. */
import { render, waitFor } from "@testing-library/react-native";

let mockStm = "online";
const mockGet = jest.fn(async () => null);
jest.mock("@/services/apiClient", () => ({ apiGet: () => mockGet() }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { mqtt: "devre_disi", gateway: "online", stm: mockStm, espEtkin: false }, wsConnected: true }),
}));

import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";

const counts = async (stm: string) => {
  mockStm = stm;
  mockGet.mockClear();
  const u = render(<GatewayStatusPanel />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  const found = [u.queryAllByText("Aktif").length, u.queryAllByText("Bilinmiyor").length];
  expect(u.queryByText(stm)).toBeNull();
  u.unmount();
  return found;
};

it("tanınmayan kart durumunda donanım satırı 'Aktif'ten 'Bilinmiyor'a döner", async () => {
  const [active, unknown] = await counts("online");
  expect(await counts("yeni-durum")).toEqual([active - 1, unknown + 1]);
});
