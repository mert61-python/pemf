// Author: mertaygn, cglrgrkn
/**
 * SHP-12 e (sahip 21-12 ekran turu) — Simülasyon ekranı kullanıcıya HAM ADRES ("http://127.0.0.1:…/simulator/index.html") yazıyordu
 * (hekim için anlamsız, makinenin iç adresi). Artık yazılmaz; çerçeve yine aynı adresten (`?dil=`) yüklenir.
 * SHP-13 h-simulator (sahip 21-12 "full responsive"; tara.py ölçüsü) — "Yenile" düğmesi 38 px (< 44 dokunma hedefi) → ≥ touch.min.
 * GERÇEK `DemaSimulatorScreen` + i18n; sahte: WebView (yükleme adresi), gerçek-cihaz E barı. TR + EN, simülatör + ikiz paketi aynı kural.
 * ⚠️ MUTASYON: adres satırı geri gelirse ya da düğme tabanı silinirse KIRMIZI.
 */
const yuklemeler: string[] = [];
jest.mock("react-native-webview", () => {
  const R = require("react");
  return {
    WebView: ({ source }: { source: { uri: string } }) => {
      R.useEffect(() => {
        yuklemeler.push(source.uri);
      }, []);
      return null;
    },
  };
});
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "i18next";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";
import { touch } from "@/theme/tokens";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);

beforeEach(() => {
  yuklemeler.length = 0;
});

describe("SHP-12 e — ham adres yazılmaz", () => {
  it("KRİTİK: ekranda 'http://' / '127.0.0.1' / '/simulator/' geçen metin YOK; çerçeve yine yerel adresten yüklenir", () => {
    const u = render(<DemaSimulatorScreen />);
    expect(yuklemeler).toEqual(["http://127.0.0.1:8000/simulator/index.html?yerel=1&dil=tr"]);
    expect(u.queryAllByText(/http:\/\/|127\.0\.0\.1|\/simulator\//)).toHaveLength(0);
    expect(u.queryAllByText(T("dema.yukleniyor"))).toHaveLength(1);
  });
});

describe("SHP-13 h — Yenile düğmesi ≥ 44 px", () => {
  it("KRİTİK: 'Yenile' dokunma hedefi minWidth / minHeight ≥ touch.min (≥ 44)", () => {
    const u = render(<DemaSimulatorScreen />);
    const d = u.getByLabelText(T("dema.yenidenYukleEtiketi"));
    const s = StyleSheet.flatten(d.props.style) as { minWidth?: number; minHeight?: number };
    expect(touch.min).toBeGreaterThanOrEqual(44);
    expect(s.minWidth ?? 0).toBeGreaterThanOrEqual(touch.min);
    expect(s.minHeight ?? 0).toBeGreaterThanOrEqual(touch.min);
  });
});
