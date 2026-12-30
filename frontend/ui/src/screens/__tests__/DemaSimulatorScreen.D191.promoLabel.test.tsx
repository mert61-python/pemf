// Author: mertaygn, cglrgrkn
/**
 * D1.91 · A-37 → Y812 (sahip 30-12) — Simülasyon ekranı "hesaplanmış değerlerdir, cihaz ölçümü değildir, seans ayarı önermez" der;
 * "canlı olarak izleyebilirsiniz" DEMEZ (sayfa ölçüm değil, hesap gösterir).
 * Etiket sayfa yüklenirken burada yazar, yüklenince simülasyon sayfasının altında SÜREKLİ durur (`note.calculated`;
 * kapısı `test_D191_dema_simulator_A37_promo_label_no_claim.py`). GERÇEK `DemaSimulatorScreen`; sahte: WebView ve gerçek-cihaz E barı (ayrı kapılarda).
 * ⚠️ MUTASYON: eski alt başlık geri konursa KIRMIZI.
 */
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import { render } from "@testing-library/react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";

it("KRİTİK: ekran 'hesaplanmış değerlerdir' cümlesini taşır, 'canlı izleme' iddiası YOK", () => {
  const u = render(<DemaSimulatorScreen />);
  expect(u.queryByText("Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez.")).not.toBeNull();
  expect(u.queryByText(/canlı olarak izleyebilirsiniz/i)).toBeNull();
});
