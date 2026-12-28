// Author: mertaygn, cglrgrkn
/**
 * B4 Geçmiş KABUĞU (istem 136 G5b-1a) KAPI — `screens/HistoryScreen.tsx`.
 *  - Veteriner / araştırma: sekme çubuğu [Seanslar | Yapay zekâ] (araştırmada "Analizler"); açılışta Seanslar; sekmeye basınca içerik değişir.
 *  - EV SAHİBİNE SEANS SIZMAZ: ev sahibinde sekme çubuğu YOK, yalnız yapay zekâ geçmişi; profil yerinde değişince seçili seans sekmesi
 *    ev sahibine taşınmaz (erişilebilen ilk sekmeye düşer).
 *  - Profil yok → hiçbir içerik.
 * GERÇEK: HistoryScreen + `config/access` (gecmisSekmeleri) + i18n kataloğu. SAHTE: profil bağlamı (girdi), içerik ekranları (ad yazan yer
 * tutucular — tembel fabrika `tembelEkranlar` sahte: jest `import()` çalıştıramaz).
 */
let mockKip: string | null = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip }) }));
jest.mock("@/lazyScreens", () => {
  const { Text } = require("react-native");
  const R = require("react");
  // Sekmeler açık ekranın araç satırındadır (`sections`).
  const ekran = (ad: string) => () => Promise.resolve({ default: (p: { sections?: unknown }) => R.createElement(R.Fragment, null, p.sections, R.createElement(Text, null, ad)) });
  return {
    tembelEkranlar: {
      TreatmentHistoryScreen: ekran("ICERIK:seanslar"),
      AiHistoryScreen: ekran("ICERIK:yapayZeka"),
    },
  };
});

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { HistoryScreen } from "@/screens/HistoryScreen";
import { touch } from "@/theme/tokens";

const ciz = async () => {
  const u = render(<HistoryScreen />);
  await act(async () => {});
  return u;
};
const secili = (u: Awaited<ReturnType<typeof ciz>>, s: string) => u.getByTestId(`gecmis-sekme-${s}`).props.accessibilityState?.selected;

beforeEach(() => {
  mockKip = "veterinarian";
});

describe("B4 — veteriner / araştırma: seans + yapay zekâ sekmeli", () => {
  it("KRİTİK: veteriner — [Seanslar | Yapay zekâ], açılışta Seanslar seçili ve içeriği; basınca yapay zekâ geçmişi", async () => {
    const u = await ciz();
    expect(u.getByTestId("gecmis-sekmeler").props.accessibilityLabel).toBe("Geçmiş türü");
    expect(u.getByTestId("gecmis-sekme-seanslar").props.accessibilityLabel).toBe("Seanslar");
    expect(u.getByTestId("gecmis-sekme-yapayZeka").props.accessibilityLabel).toBe("Yapay zekâ");
    expect(secili(u, "seanslar")).toBe(true);
    expect(secili(u, "yapayZeka")).toBe(false);
    expect(await u.findByText("ICERIK:seanslar")).toBeTruthy();
    expect(u.queryByText("ICERIK:yapayZeka")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-sekme-yapayZeka")); });
    // eşzamanlı iddialar ÖNCE (findBy atışı assert sayılmaz — mutant "ölçülemedi" kalırdı)
    expect(secili(u, "yapayZeka")).toBe(true);
    expect(secili(u, "seanslar")).toBe(false);
    expect(u.queryByText("ICERIK:seanslar")).toBeNull();
    expect(await u.findByText("ICERIK:yapayZeka")).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-sekme-seanslar")); });
    expect(secili(u, "seanslar")).toBe(true);
    expect(await u.findByText("ICERIK:seanslar")).toBeTruthy();
  });

  it("araştırma — yapay zekâ sekmesi 'Analizler' (menüdeki adla aynı)", async () => {
    mockKip = "researcher";
    const u = await ciz();
    expect(u.getByTestId("gecmis-sekme-yapayZeka").props.accessibilityLabel).toBe("Analizler");
    expect(u.getByText("Analizler")).toBeTruthy();
    expect(u.getByText("Seanslar")).toBeTruthy();
  });

  it("sekmeler dokunma hedefi ≥ 44 px, sekme rolünde", async () => {
    const u = await ciz();
    for (const s of ["seanslar", "yapayZeka"]) {
      const d = u.getByTestId(`gecmis-sekme-${s}`);
      expect(d.props.accessibilityRole).toBe("tab");
      const stil = StyleSheet.flatten(d.props.style);
      expect(stil.minHeight).toBeGreaterThanOrEqual(touch.min);
    }
  });
});

describe("B4 — EV SAHİBİNE SEANS SIZMAZ", () => {
  it("KRİTİK: ev sahibi — sekme çubuğu YOK, yalnız yapay zekâ geçmişi; seans içeriği hiç çizilmez", async () => {
    mockKip = "pet_owner";
    const u = await ciz();
    expect(u.queryByTestId("gecmis-sekmeler")).toBeNull();
    expect(u.queryByTestId("gecmis-sekme-seanslar")).toBeNull();
    expect(await u.findByText("ICERIK:yapayZeka")).toBeTruthy();
    expect(u.queryByText("ICERIK:seanslar")).toBeNull();
  });

  it("KRİTİK: profil yerinde ev sahibine geçince seçili seans sekmesi TAŞINMAZ — yapay zekâya düşer", async () => {
    const u = await ciz();
    expect(await u.findByText("ICERIK:seanslar")).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-sekme-seanslar")); }); // açıkça seçili
    mockKip = "pet_owner";
    u.rerender(<HistoryScreen />);
    await act(async () => {});
    expect(u.queryByText("ICERIK:seanslar")).toBeNull(); // seans içeriği ev sahibine HEMEN kapanır (bekleme öncesi iddia)
    expect(u.queryByTestId("gecmis-sekmeler")).toBeNull();
    expect(await u.findByText("ICERIK:yapayZeka")).toBeTruthy();
  });

  it("profil yok → hiçbir sekme / içerik", async () => {
    mockKip = null;
    const u = await ciz();
    expect(u.getByTestId("gecmis-ekrani")).toBeTruthy();
    expect(u.queryByTestId("gecmis-sekmeler")).toBeNull();
    expect(u.queryByText(/^ICERIK:/)).toBeNull();
  });
});
