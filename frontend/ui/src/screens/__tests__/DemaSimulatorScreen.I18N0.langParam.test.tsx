// Author: mertaygn, cglrgrkn
/**
 * I18N-0 (Y159) · Simülasyon sayfası ayrı bir derlemedir (iframe / WebView) — dil başlığı taşıyamaz; dili `?dil=tr|en` parametresiyle
 * alır. Bayrak kapalıyken parametre hep `tr`; dil değişince çerçeve YENİDEN yüklenir (eski dilde kalmaz). SHP-12 e (sahip 21-12):
 * makinenin iç adresi ekranda HİÇ yazılmaz (eskiden parametresiz yazılıyordu).
 * GERÇEK `DemaSimulatorScreen` + gerçek i18n; sahte: WebView (yükleme sayısını ve adresini kaydeder), gerçek-cihaz E barı.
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
import { act, render } from "@testing-library/react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

// `yerel=1` (Y812): telefonun WebView'ı sayfayı üst belge olarak açar, sunucu orada CSP `sandbox` koymaz.
const ADRES = "http://127.0.0.1:8000/simulator/index.html?yerel=1";
const depo = { setItem: async () => undefined };

beforeEach(() => {
  yuklemeler.length = 0;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("bayrak KAPALI: çerçeve dil=tr ile yüklenir; adres ekranda YAZILMAZ (SHP-12 e)", () => {
  const u = render(<DemaSimulatorScreen />);
  expect(yuklemeler).toEqual([`${ADRES}&dil=tr`]);
  expect(u.queryByText(ADRES)).toBeNull();
});

it("bayrak AÇIK: İngilizceye geçince çerçeve dil=en ile YENİDEN yüklenir", async () => {
  __bayrakTestiAyarla(true);
  render(<DemaSimulatorScreen />);
  expect(yuklemeler).toEqual([`${ADRES}&dil=tr`]);
  await act(async () => {
    await dilSec("en", depo);
  });
  expect(yuklemeler).toEqual([`${ADRES}&dil=tr`, `${ADRES}&dil=en`]);
});
