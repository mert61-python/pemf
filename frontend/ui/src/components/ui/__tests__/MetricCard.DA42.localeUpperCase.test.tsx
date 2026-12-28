// Author: mertaygn, cglrgrkn
/** DA-42 (INC-A-53 PLT-3) — büyük harfli etiket UYGULAMANIN diliyle: telefon İngilizceyken de "İPTAL" ("IPTAL" değil); İngilizcede "TIME". */
import React from "react";
import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { MetricCard } from "@/components/ui/MetricCard";

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it.each([
  ["tr", "Durdurulan / iptal", "DURDURULAN / İPTAL"],
  ["tr", "Çalışan bobin", "ÇALIŞAN BOBİN"],
  ["en", "Remaining time", "REMAINING TIME"],
])("KRİTİK (%s): %s → %s; ekran okuyucu özgün adı okur; büyütme cihaz diline bırakılmaz", async (dil, etiket, beklenen) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  const u = render(<MetricCard label={etiket} value="3" />);
  const yazi = u.getByText(beklenen, { includeHiddenElements: true });
  expect(StyleSheet.flatten(yazi.props.style).textTransform).toBeUndefined();
  expect(u.getByLabelText(`${etiket}: 3`)).toBeTruthy();
});
