// Author: mertaygn, cglrgrkn
/**
 * ODK11 (istem 45 · sahip 13 Kasım 2026, tezgâh B: "zaten hepsi dolu olmayacak ki … kaç tane bulursa ona göre başlamalı"): yarı dolu
 * plakada ODAK planı 24 kuyuyu verir; kamerada sıvı görülmeyen kuyular `bos` — haritada KESİK ÇİZGİLİ çizilir, erişilebilirlik etiketi "boş kuyu"
 * der ve altta kaç kuyunun boş olduğu + yerlerinin görülen kuyulardan hesaplandığı SÖYLENİR. Tam plakada açıklama YOK. ⚠️ Metinler sabit.
 */
import { render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";

import { colors } from "@/theme/tokens";
import { KuyuHaritasi } from "../aipro/FocusSummary";

const BOS = ["A6", "B5", "C1", "D3", "D6"];
const KUYULAR = Array.from({ length: 24 }, (_, i) => {
  const etiket = `${"ABCD"[Math.floor(i / 6)]}${(i % 6) + 1}`;
  return { etiket, px: [100 + 40 * (i % 6), 60 + 40 * Math.floor(i / 6)], mT: 0.6 + 0.01 * i, secili: etiket === "B3", bos: BOS.includes(etiket) };
});

afterEach(async () => {
  await i18n.changeLanguage("tr");
});

it("KRİTİK ODK11: boş kuyular KESİK ÇİZGİLİ + etiket 'boş kuyu' + açıklama (TR)", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<KuyuHaritasi kuyular={KUYULAR} />);
  expect(u.getByTestId("odak-bos-kuyu").props.children).toBe(
    "Kesik çizgili kuyular boş (5 kuyu; kamerada sıvı görülmedi) — yerleri plakanın görülen kuyularından hesaplandı.",
  );
  const d3 = u.getByTestId("odak-kuyu-D3");
  expect(d3.props.accessibilityLabel).toBe("D3: boş kuyu, 0,80 mT");
  expect(StyleSheet.flatten(d3.props.style)).toMatchObject({ borderStyle: "dashed", backgroundColor: colors.background });
  const a1 = u.getByTestId("odak-kuyu-A1");
  expect(StyleSheet.flatten(a1.props.style).borderStyle).toBeUndefined();
  expect(StyleSheet.flatten(a1.props.style).backgroundColor).not.toBe(colors.background);
  expect(u.getByTestId("odak-kuyu-secili")).toBeTruthy();
});

it("KRİTİK ODK11: EN metinleri (Y168: 'petri' yok)", async () => {
  await i18n.changeLanguage("en");
  const u = render(<KuyuHaritasi kuyular={KUYULAR} />);
  const metin = u.getByTestId("odak-bos-kuyu").props.children as string;
  expect(metin).toBe(
    "Dashed wells are empty (5 wells; no liquid seen by the camera) — their positions were computed from the plate's visible wells.",
  );
  expect(metin.toLowerCase()).not.toContain("petri");
  expect(u.getByTestId("odak-kuyu-D6").props.accessibilityLabel).toMatch(/^D6: empty well, /);
});

it("KARŞIT ODK11: tam plakada (boş yok) açıklama GÖSTERİLMEZ", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<KuyuHaritasi kuyular={KUYULAR.map((k) => ({ ...k, bos: false }))} />);
  expect(u.queryByTestId("odak-bos-kuyu")).toBeNull();
});

it("hiçbir kuyunun değeri hesaplanamadıysa harita yine çizilir; değer yerine '—' söylenir, 'NaN' yazılmaz", async () => {
  await i18n.changeLanguage("tr");
  const u = render(<KuyuHaritasi kuyular={KUYULAR.map((k) => ({ ...k, bos: false, mT: null as unknown as number }))} />);
  expect(u.getByTestId("odak-kuyu-A1").props.accessibilityLabel).toContain("—");
  expect(JSON.stringify(u.toJSON())).not.toMatch(/NaN|Infinity/);
});
