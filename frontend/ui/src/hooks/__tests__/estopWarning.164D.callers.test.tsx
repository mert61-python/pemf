// Author: mertaygn, cglrgrkn
/** 164-D (6) — ACİL DURDUR uyarısının öteki iki çağıranı (seans ekranı, çıkış kapısı) aynı karardan geçer. */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(async () => null),
  apiGet: jest.fn(async () => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn() }));
jest.mock("@/services/exitStop", () => ({ stopForExit: jest.fn(async () => false) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true }, stm: "online" }, donanimBelirsiz: false }),
}));

import { act, renderHook } from "@testing-library/react-native";
import { platformAlert } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { setLiveStateReader } from "@/services/liveState";
import { useSessionControl } from "@/hooks/useSessionControl";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { kritikMetin } from "@/i18n/critical";

const TITLE = kritikMetin("guvenlik.acilDurdur.teyitsizBaslik");
const NEW = kritikMetin("guvenlik.acilDurdur.kartYaziliyorGovde");
const OLD = kritikMetin("guvenlik.acilDurdur.teyitsizGovde");
let clear: () => void;
beforeEach(() => {
  (platformAlert as jest.Mock).mockClear();
  clear = setLiveStateReader(() => ({ connected: true, unreachable: false, snapshot: { kartGuncelleme: { kod: null, durum: "guncelleniyor" } } as never }));
});
afterEach(() => clear());

describe.each([[true, NEW, OLD], [undefined, OLD, NEW]])("sunucu «yazılıyor» = %s", (kartYaziliyor, expected, other) => {
  beforeEach(() => {
    (performEmergencyStop as jest.Mock).mockResolvedValue({ confirmed: false, kartReddetti: false, calisiyordu: false, kartYaziliyor });
  });

  it("seans ekranı", async () => {
    const { result } = renderHook(() => useSessionControl());
    await act(async () => { await result.current.emergencyStop(); });
    expect((platformAlert as jest.Mock).mock.calls).toEqual([[TITLE, expected, { guvenlik: true }]]);
    expect(result.current.durdurmaTeyitsiz()).toBe(true); // yalnız metin değişir
  });

  it("çıkış kapısı: çıkış yine iptal, neden doğru", async () => {
    const { result } = renderHook(() => useTeardownGuard());
    await expect(result.current("Çıkış yapmak")).resolves.toBe(false);
    expect(performEmergencyStop).toHaveBeenLastCalledWith("exit");
    const [title, body, opts] = (platformAlert as jest.Mock).mock.calls[0];
    expect([title, opts]).toEqual([TITLE, { guvenlik: true }]);
    expect(body).toContain(expected);
    expect(body).not.toContain(other);
    expect(body).toContain("ekranda kalıyorsunuz");
  });
});
