// Author: mertaygn, cglrgrkn
/**
 * SHP-14 i (sahip 21-12, telefon turu) + UX-077 — Seans Detayı tarihi listeyle AYNI biçimde: kayıt "2026-12-21" ham yazılıyordu, listede
 * "21.12.2026". Artık `utils/tarihBicimi` (TR "21.12.2026" · EN "21/12/2026"); tarihsiz kayıt "—"; çözülemeyen değer ham.
 * Veri: GERÇEK `/api/history/{id}/details` yanıtı (`__fixtures__/alanDuzeltme.CH3.json`), yalnız `session_date` değiştirildi.
 * ⚠️ MUTASYON: özet satırı yeniden ham `session_date` gösterirse KIRMIZI.
 */
import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { dilSec } from "@/i18n";

const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(),
  platformAlert: jest.fn(),
}));

import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { setWindow } from "@/components/domain/__tests__/windowSize";

beforeAll(() => setWindow(1280)); // tam tablo geniş pencerede

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CH3: any = require("../../../screens/__tests__/__fixtures__/alanDuzeltme.CH3.json");
const depo = { setItem: async () => undefined };

afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function tarihHucresi(tarih: string | null): Promise<string[]> {
  const d = JSON.parse(JSON.stringify(CH3.eski));
  d.session.session_date = tarih;
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue(d);
  const u = render(<SessionDetailModal visible sessionId={d.session.id} onClose={() => {}} />);
  await waitFor(() => expect(u.queryByTestId(`seans-bobin-olculen-alan-${d.coil_runs[0].coil_id}`)).not.toBeNull());
  const degerler = u.queryAllByTestId("seans-ozet-tarih-metin").map((n) => String(n.props.children));
  u.unmount();
  return degerler;
}

describe("SHP-14 i — Seans Detayı tarihi", () => {
  it("KRİTİK: TR '21.12.2026' (ham '2026-12-21' DEĞİL)", async () => {
    expect(await tarihHucresi("2026-12-21")).toEqual(["21.12.2026"]);
  });

  it("KRİTİK: EN dile göre '21/12/2026'", async () => {
    await act(async () => {
      await dilSec("en", depo);
    });
    expect(await tarihHucresi("2026-12-21")).toEqual(["21/12/2026"]);
  });

  it("tarihsiz kayıt '—'; çözülemeyen değer ham (veri gizlenmez)", async () => {
    expect(await tarihHucresi(null)).toEqual(["—"]);
    expect(await tarihHucresi("bilinmiyor")).toEqual(["bilinmiyor"]);
  });
});
