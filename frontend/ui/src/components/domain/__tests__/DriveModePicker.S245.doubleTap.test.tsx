// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 çift basış — «Gelişmiş» açıkken hasta listesinden seçime çift basışın ikincisi, liste kapanınca parmağın altına gelen sürüş kipi düğmesine
 * düşüyordu: çift yönlüye geçiş SORULMADAN kaydediliyordu. İçerik az önce değiştiyse kip düğmeleri basış almaz.
 */
const mockPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as unknown);
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a), platformConfirm: (...a: unknown[]) => mockConfirm(...a) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import { DriveModePicker } from "@/components/domain/DriveModePicker";
import { markScreenChange, TAP_GUARD_MS } from "@/hooks/useTapGuard";
import type { CoilStatus } from "@/types/domain";

let now = 1_700_000_000_000;
beforeEach(() => { now += 60_000; jest.spyOn(Date, "now").mockImplementation(() => now); mockPost.mockClear(); mockConfirm.mockClear(); });
afterEach(() => jest.restoreAllMocks());
/** Bobinler kayıtlı istekte tek yönlü: çift yönlüye geçiş onay istemez, yanlış basış hemen kaydedilirdi. */
const coils = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, connected: true, running: false, bipolarYetenek: i < 5, unipolarIstek: true })) as unknown as CoilStatus[];

it.each([["tek bobinin kutusu", /^Bobin 3, unipolar/], ["«Hepsi Bipolar»", "Yetenekli tüm bobinleri bipolar sür"]])("KRİTİK: hasta seçiminin ikinci basışı %s üstüne düşerse kip değişmez; yarım saniye sonraki basış değiştirir", async (_n, label) => {
  const u = render(<DriveModePicker coils={coils} stmConnected />);
  const press = () => act(async () => { fireEvent.press(u.getByLabelText(label)); });
  markScreenChange(); // hasta listesi kapandı
  now += TAP_GUARD_MS - 1;
  await press();
  expect([mockPost.mock.calls.length, mockConfirm.mock.calls.length]).toEqual([0, 0]);
  now += 401; // Button aynı düğmenin ikinci basışını 400 ms yutar
  await press();
  expect(mockPost).toHaveBeenCalledTimes(1);
});
