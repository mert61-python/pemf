// Author: mertaygn, cglrgrkn
/**
 * TY2 (istem 85 · Y384, sahip 03-12: "tek yönlü kip eklensin"): onay özetinde SÜRÜŞ KİPİ ve DOZ TANIMI açıkça yazılır — çift yönlü
 * ("doz = tepe alan") · tek yönlü + doz tepe |B| (S-TY.1 varsayılanı; hedefte değişen alan (AC) ve tepeye oranı yanında) · tek yönlü + doz
 * değişen alan (S-TY.1 "ac" cevabı gelirse; tepe yanında). Eski mühür (`surus` yok) → satır YOK. ⚠️ Metinler sabit (TR + EN).
 */
import { render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { acPayi, FocusSummary, type OdakOzet, surusTuru } from "../aipro/FocusSummary";

const odak = (ek: Partial<OdakOzet>): OdakOzet => ({
  kip: "FANTOM",
  doz_mT: 0.6,
  beklenen_mT: 0.6,
  tavan_mT: 1.2,
  cevre_mT: 0.4,
  oran: 1.5,
  pay_yuzde: 8,
  frek_hz: 100,
  ...ek,
});

afterEach(async () => {
  await i18n.changeLanguage("tr");
});

it("KRİTİK TY2: çift yönlü plan — 'Sürüş kipi: çift yönlü · doz = tepe alan' (TR + EN)", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<FocusSummary odak={odak({ surus: "cift", doz_tanimi: "tepe" })} />);
  expect(u.getByTestId("odak-surus-kipi").props.children).toBe("Sürüş kipi: çift yönlü · doz = tepe alan (|B|)");
  await i18n.changeLanguage("en");
  const e = render(<FocusSummary odak={odak({ surus: "cift", doz_tanimi: "tepe" })} />);
  expect(e.getByTestId("odak-surus-kipi").props.children).toBe("Drive mode: two-way · dose = peak field (|B|)");
});

it("KRİTİK TY2: tek yönlü + doz tepe |B| — değişen alan (AC) ve tepeye oranı yazılır", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<FocusSummary odak={odak({ surus: "tek", doz_tanimi: "tepe", tepe_mT: 0.6, ac_mT: 0.27 })} />);
  expect(u.getByTestId("odak-surus-kipi").props.children).toBe(
    "Sürüş kipi: TEK YÖNLÜ (bütün bobinler) · doz = tepe alan (|B|, sabit kısım dahil) — hedefte değişen alan ≈ 0,27 mT (tepe alanın %45 kadarı)",
  );
  await i18n.changeLanguage("en");
  const e = render(<FocusSummary odak={odak({ surus: "tek", doz_tanimi: "tepe", tepe_mT: 0.6, ac_mT: 0.27 })} />);
  expect(e.getByTestId("odak-surus-kipi").props.children).toBe(
    "Drive mode: ONE-WAY (all coils) · dose = peak field (|B|, including the constant part) — changing field at the target ≈ 0.27 mT (about 45% of the peak field)",
  );
});

it("KRİTİK TY2: tek yönlü + doz değişen alan (S-TY.1 'ac') — tepe alan yanında", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<FocusSummary odak={odak({ surus: "tek", doz_tanimi: "ac", tepe_mT: 1.32, ac_mT: 0.6 })} />);
  expect(u.getByTestId("odak-surus-kipi").props.children).toBe(
    "Sürüş kipi: TEK YÖNLÜ (bütün bobinler) · doz = değişen alan (sabit kısım hariç) — hedefte tepe alan ≈ 1,32 mT",
  );
});

it("KARŞIT TY2: eski mühür (surus yok) → satır YOK; bilinmeyen değer → satır YOK", async () => {
  await i18n.changeLanguage("tr");
  expect(render(<FocusSummary odak={odak({})} />).queryByTestId("odak-surus-kipi")).toBeNull();
  expect(render(<FocusSummary odak={odak({ surus: "karma" })} />).queryByTestId("odak-surus-kipi")).toBeNull();
});

it("YAPISAL TY2: surusTuru / acPayi — eksik / sıfır tepede oran hesaplanmaz ('—')", async () => {
  expect(surusTuru(odak({ surus: "tek" }))).toBe("tekTepe");
  expect(surusTuru(odak({ surus: "tek", doz_tanimi: "ac" }))).toBe("tekAc");
  expect(acPayi(odak({ ac_mT: 0.3, tepe_mT: 0.6 }))).toBeCloseTo(50);
  expect(Number.isNaN(acPayi(odak({ ac_mT: 0.3 })))).toBe(true);
  expect(Number.isNaN(acPayi(odak({ ac_mT: 0.3, tepe_mT: 0 })))).toBe(true);
  expect(Number.isNaN(acPayi(odak({ tepe_mT: 0.6 })))).toBe(true);
  await i18n.changeLanguage("tr");
  const u = render(<FocusSummary odak={odak({ surus: "tek", doz_tanimi: "tepe" })} />);
  expect(u.getByTestId("odak-surus-kipi").props.children).toBe(
    "Sürüş kipi: TEK YÖNLÜ (bütün bobinler) · doz = tepe alan (|B|, sabit kısım dahil) — hedefte değişen alan ≈ — mT (tepe alanın %— kadarı)",
  );
});
