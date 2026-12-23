// Author: mertaygn, cglrgrkn
/**
 * INC-D-9 (ORTA, erken inceleme D:G5-M G5M-PLT-1) — Seans Detayı bobin tablosunda "Alan şiddeti (kayıt)" başlığı rs(78) sütuna sığmıyordu:
 * "(kayıt)" kesiliyor, görünen "Alan şid…" yandaki "Alan (öl…" ile AYNI sözcükle başlıyordu → reçete (cihaza GİTMEYEN) ile ÖLÇÜLEN alan
 * ayrımı (D1.89) okunmuyordu. Artık iki mT sütunu geniş (başlık iki satıra da sarabilir) ve VERİ hücreleri (kabin satırı dahil) başlıkla
 * AYNI genişlikte (sütun kayması yok). Ölçü: Inter ExtraBold 12 px için kaba model karakter × 0,62 × punto (G5M-PLT-1 ölçüsü 112 px —
 * model 149 px: güvenli taraf).
 * INC-D-16 (G5M-PLT-2) — "Bu seansın CSV'si" dolu düğmesi beyaz 12 px yazıyla #4F8CFF zeminde 3,2 : 1 idi; UX-075 tokenı `primaryStrong`.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  apiDelete: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, render, waitFor } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { colors } from "@/theme/tokens";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const F: any = require("../../../screens/__tests__/__fixtures__/kayitGorunumu.D189.json");
const depo = { setItem: async () => undefined };

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (/^\/history\/\d+\/details/.test(yol) ? F.detay : fb ?? null));
});
afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});

const stil = (d: { props: { style?: unknown } }) => StyleSheet.flatten(d.props.style as never) as Record<string, number | string>;
const modelGenislik = (metin: string, punto: number) => metin.length * 0.62 * punto;

async function detay() {
  const u = render(<SessionDetailModal visible sessionId={1} onClose={() => {}} />);
  await waitFor(() => expect(u.queryByTestId("seans-bobin-satiri-1")).not.toBeNull());
  return u;
}

async function mtBasliklariSigar(recete: string, olculen: string) {
  const u = await detay();
  for (const metin of [recete, olculen]) {
    const h = u.getByText(metin);
    const s = stil(h);
    const ic = Number(s.width) - 2 * Number(s.paddingHorizontal ?? 0);
    const satir = Number(h.props.numberOfLines ?? 1);
    expect({ metin, sigar: ic * satir >= modelGenislik(metin, Number(s.fontSize)) }).toEqual({ metin, sigar: true });
  }
  // veri hücresi başlıkla AYNI genişlikte (sütun kayması yok)
  const olculenHucre = u.getByTestId("seans-bobin-olculen-alan-1");
  expect(stil(olculenHucre).width).toBe(stil(u.getByText(olculen)).width);
  u.unmount();
}

it("KRITIK INC-D-9: TR mT başlıkları ('Alan şiddeti (kayıt)' / 'Alan (ölçülen)') sütununa SIĞAR; veri hücresi aynı genişlikte", async () => {
  await mtBasliklariSigar("Alan şiddeti (kayıt)", "Alan (ölçülen)");
});

it("KRITIK INC-D-9: EN başlıkları da sığar ('Field strength (recorded)' / 'Field (measured)')", async () => {
  await act(async () => {
    await dilSec("en", depo);
  });
  await mtBasliklariSigar("Field strength (recorded)", "Field (measured)");
});

it("INC-D-16: 'Bu seansın CSV'si' dolu düğmesi UX-075 koyu birincil (primaryStrong) zeminde", async () => {
  const u = await detay();
  const metin = u.getByText("Bu seansın CSV'si");
  let d: any = metin.parent;
  while (d && d.props?.accessibilityRole !== "button" && !d.props?.onPress) d = d.parent;
  expect(stil(d).backgroundColor).toBe(colors.primaryStrong);
});
