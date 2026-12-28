// Author: mertaygn, cglrgrkn
/**
 * DT (istem 100 · Y440) — akış 5: AI Pro ONAY PENCERESİ = KARTA GİDECEK PLAN (ortak sözleşme `__fixtures__/davranis/aiPro.json`).
 *
 * Sözleşmedeki öneri yanıtı sunucunun GERÇEK çıktısıdır: pytest yarısı (`backend/server/tests/test_DT_davranis_ai_pro_UCTAN_UCA.py`) aynı gövdelerle
 * öneri → onay → başlat → kare zincirini GERÇEK uçlar + GERÇEK ODAK planlayıcıyla koşturur ve karta giden paketin bu planın bobin
 * başına duty / faz'ı olduğunu sınar. Burada hekimin onay penceresinde GÖRDÜĞÜ değerlerin AYNI plan olduğu sınanır (ODD B-2:
 * onaylanan = ekranda görünen).
 */
import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AiSpecApprovalModal } from "@/components/domain/AiSpecApprovalModal";
import { T } from "./davranisAparati";
import { textOf } from "@/components/ui/__tests__/textOf";

type Oneri = {
  specs: { coil_ids: number[]; D: number[]; P: number[]; model: string } & Record<string, unknown>;
  meta: Record<string, unknown>;
  hedefGosterim?: string;
  surusAcik: boolean;
};
const S = require("./__fixtures__/davranis/aiPro.json") as { fantom: { oneri: { yanit: Oneri } } };

it("KRITIK akış 5 — AI Pro onay penceresi her bobinin duty / faz'ını sunucunun planıyla AYNEN gösterir; onay düğmesi açık (fantom Y422)", async () => {
  const y = S.fantom.oneri.yanit;
  const onay = jest.fn();
  const u = render(
    <AiSpecApprovalModal
      visible
      specs={y.specs as never}
      meta={y.meta as never}
      hedefGosterim={y.hedefGosterim}
      onApprove={onay}
      onReject={jest.fn()}
      onDismiss={jest.fn()}
    />,
  );
  await act(async () => {});
  // UX-037 (G5b-3b): değerler sürüşten önce TEK satırda görünür (duty % · faz) — aynı plan; tam tablo "Ayrıntılar ▸" katında.
  expect(u.getByTestId("ai-onay-tablo-ozet").props.children).toBe(
    T("ai.pro.onay.tabloOzet", {
      duty: y.specs.D.map((d) => (d * 100).toFixed(0)).join(" · "),
      faz: y.specs.P.map((p) => `${p.toFixed(0)}°`).join(" / "),
    }),
  );
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  // Ayrıntı satırları bobin sırasıyla (1 → 7): duty en çok bir ondalık, faz tam derece.
  const satirlar = within(u.getByTestId("ai-onay-tablo"));
  const degerler = (id: string, ad: string) => textOf(satirlar.getByTestId(id)).slice(ad.length + 1).split(" · ").map((x) => Number(x.replace(",", ".")));
  expect(y.specs.coil_ids).toEqual(y.specs.coil_ids.map((_, i) => i + 1));
  expect(degerler("ai-onay-duty", T("ai.pro.onay.dutySatiri"))).toEqual(y.specs.D.map((d) => Number((d * 100).toFixed(1))));
  expect(degerler("ai-onay-faz", T("ai.pro.onay.fazSatiri"))).toEqual(y.specs.P.map((p) => Number(p.toFixed(0))));
  expect(Math.max(...y.specs.D)).toBeLessThanOrEqual(0.5); // plan kuralı: duty ≤ %50
  expect(y.surusAcik).toBe(true);
  await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
  expect(onay).toHaveBeenCalledTimes(1);
});
