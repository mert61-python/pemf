// Author: mertaygn, cglrgrkn
/**
 * UX-106 (R243 D:G5-S) — ACİL DURDUR sonrası mandal kutusu tek elle kullanılır: [Kilidi aç] metnin ALTINDA ve TAM GENİŞLİK.
 *
 * Şikâyet: "Sıfırla sağ üst köşede, tek elle yetişmiyor." Bant yatay satırdı (kilit + metin + sağda küçük düğme). Artık kutu dikey: üstte
 * kilit + başlık + neden / eylem, altta kutunun tüm genişliğini kaplayan ≥ 44 px [Kilidi aç]. Onay penceresi KALIR (Y4, bilinçli eylem).
 * Kutunun Kontrol ekranındaki YERİ (seans kartının yerinde) şerit A'nın (A:G5b-2) — bu dosya yalnız BİLEŞEN yerleşimini ölçer.
 */
let mockSnapshot: Record<string, unknown> = { coils: [], activeTreatment: { isActive: false } };
const mockPost = jest.fn();
const mockConfirm = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot }) }));

import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { EstopMandalBandi } from "@/components/ui/EstopMandalBandi";
import { touch } from "@/theme/tokens";

const MANDALLI = { coils: [], activeTreatment: { isActive: false }, estopMandali: { aktif: true, neden: "manual" } };

beforeEach(() => {
  mockPost.mockReset().mockResolvedValue({ status: "success" });
  mockConfirm.mockReset().mockResolvedValue(true);
  mockSnapshot = MANDALLI;
});

/** Düğümün (ve üstlerinin) düzleştirilmiş stili — RN Testing Library'de `props.style` dizi / iç içe olabilir. */
const stil = (dugum: { props: { style?: unknown } }) => StyleSheet.flatten(dugum.props.style as never) as Record<string, unknown>;

it("KRITIK UX-106: kutu DİKEY — [Kilidi aç] metnin ALTINDA, kutunun tüm genişliğinde (alignSelf stretch), ≥ 44 px", () => {
  const u = render(<EstopMandalBandi />);
  const kutu = u.getByTestId("estop-mandal-kutusu");
  expect(stil(kutu).flexDirection).toBe("column");
  const dugme = u.getByTestId("estop-mandal-kilidi-ac");
  const d = stil(dugme);
  expect(d.alignSelf).toBe("stretch");
  expect(Number(d.minHeight)).toBeGreaterThanOrEqual(touch.min);
  // Sıra: kutunun SON çocuğu düğme (metnin altında), ilk çocuk kilit + metin satırı.
  const cocuklar = (kutu.children as { props: { testID?: string } }[]).map((c) => c.props.testID);
  expect(cocuklar[cocuklar.length - 1]).toBe("estop-mandal-kilidi-ac");
  expect(cocuklar[0]).toBe("estop-mandal-metin-satiri");
});

it("KRITIK UX-106: düğme yine ONAY ister (2 dokunuş: Kilidi aç + onay) — onaysız uç ÇAĞRILMAZ", async () => {
  mockConfirm.mockResolvedValueOnce(false);
  const u = render(<EstopMandalBandi />);
  fireEvent.press(u.getByTestId("estop-mandal-kilidi-ac"));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  expect(mockPost).not.toHaveBeenCalled();
  fireEvent.press(u.getByTestId("estop-mandal-kilidi-ac"));
  await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
  expect(mockConfirm).toHaveBeenCalledTimes(2);
});
