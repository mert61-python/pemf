// Author: mertaygn, cglrgrkn
/**
 * S-242.1 (Y499 · 2.4.1 R4-B.3): AI Pro onay penceresi KA KP6 %3–%8 bandındaki kuyu aralığı sapmasını KAPI UYARISI olarak gösterir
 * (sunucu `/ai/pro/propose` → `meta.kapi_uyarilari`; uçtan uca sunucu kolu `backend/ai/tests/test_S242_1_kuyu_araligi_UYARISI_onay_ekraninda.py`).
 * Eşik %8 sunucuda AYNEN; uyarı onayı KİLİTLEMEZ (hekim görür, karar verir). Bilinmeyen kod / ölçüsüz öğe gösterilmez. TR + EN.
 */
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";
import { textOf } from "@/components/ui/__tests__/textOf";

const SPECS = {
  organ_id: 9, duration_minutes: 5, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0.1, 0.3, 0, 0, 0.1, 0.2], P: [108, 0, 36, 0, 0, 72, 180],
  e_field: 0, model: "petri", target_label: "Kuyu B4",
};

function ac(meta: Record<string, unknown>) {
  const onApprove = jest.fn();
  const u = render(
    <AiSpecApprovalModal
      visible
      specs={SPECS as never}
      meta={{ reliability: 0.9, method: "sabit_duzlem", ...meta }}
      onApprove={onApprove}
      onReject={() => {}}
      onDismiss={() => {}}
    />
  );
  return { u, onApprove };
}
const uyarilar = (u: ReturnType<typeof render>) =>
  u.queryAllByTestId("ai-onay-kapi-uyarisi").map(textOf);

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK S-242.1: kuyu aralığı %5,2 saptı → onay penceresinde KAPI UYARISI (sapma + eylem); onay düğmesi yine ETKİN", () => {
  const { u } = ac({ kapi_uyarilari: [{ kod: "kuyu_araligi_sapti", sapma: 0.052 }] });
  expect(uyarilar(u)).toEqual([
    "Kuyu aralığı %5,2 saptı — hedef konumu kayık olabilir; plaka altlığı / örnek tabanı yüksekliğini denetleyin.",
  ]);
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState?.disabled ?? false).toBe(false);
});

it("S-242.1 EN: aynı uyarı İngilizce, ondalık nokta", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const { u } = ac({ kapi_uyarilari: [{ kod: "kuyu_araligi_sapti", sapma: 0.0712 }] });
  expect(uyarilar(u)).toEqual([
    "Well spacing deviates by 7.1% — the target position may be off; check the plate riser / sample base height.",
  ]);
});

it("KARŞIT S-242.1: uyarı yoksa / bilinmeyen kod / ölçüsüz / bozuk öğe → satır YOK", () => {
  for (const meta of [
    {},
    { kapi_uyarilari: [] },
    { kapi_uyarilari: [{ kod: "baska_kod", sapma: 0.05 }, { kod: "kuyu_araligi_sapti" }, null] },
  ]) {
    const { u } = ac(meta);
    expect(uyarilar(u)).toEqual([]);
    u.unmount();
  }
});
