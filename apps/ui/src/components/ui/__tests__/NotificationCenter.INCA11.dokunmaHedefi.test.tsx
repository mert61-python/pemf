// Author: mertaygn, cglrgrkn
/**
 * INC-A-11 (Y583, A:G5-K kapanışı K9 · DÜŞÜK) — Ana Ekran bildirim satırı ≥ 44 px dokunma hedefi; uzun metin tek satıra KİLİTLİ değil.
 * ÖLÇÜLEN (SESSİZ ölçü 22-12, ekran taraması 5 boyut): satırın dokunulabilir öğesi (genişlet / daralt — `GenisletilebilirMetin`) 37 px; sıkışık
 * kipte (Ana Ekran) metin TEK satıra kilitli, "Seans alan kaydı başladı: C:\…" 207 / 936 px kesik. Bileşen (tablo dışı) değişmez: metnin kendi
 * yüksekliği en az dokunma hedefi (düğme = metin + varsa "Tümünü gör" → her durumda ≥ 44) · sıkışık kipte iki satır (tamamı yine dokununca açılır).
 */
jest.mock("@/services/apiClient", () => ({
  platformConfirm: jest.fn(async () => true),
}));

let mockBildirimler: unknown[] = [];
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { notifications: mockBildirimler },
    unreadCount: 0,
    markAllRead: jest.fn(),
    clearNotifications: jest.fn(),
  }),
}));

import React from "react";
import { StyleSheet } from "react-native";
import { render, waitFor } from "@testing-library/react-native";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { touch } from "@/theme/tokens";

const KISA = "Bağlandı";
const UZUN = "Seans alan kaydı başladı: alan_kaydi_2026-12-22_10-31-07_hasta-ornek_bobin1-7.csv — rapor klasöründe";

beforeEach(() => {
  mockBildirimler = [
    { id: 2, message: UZUN, level: "info", timestamp: "2026-12-22T10:31:07" },
    { id: 1, message: KISA, level: "success", timestamp: "2026-12-22T10:30:00" },
  ];
});

describe.each([true, false])("INC-A-11 — bildirim satırı dokunma hedefi (sıkışık=%s)", (sikisik) => {
  it("KRİTİK: her bildirimin metni (dolayısıyla genişlet düğmesi) en az dokunma hedefi yüksekliğinde", async () => {
    const u = render(<NotificationCenter compact={sikisik} />);
    await waitFor(() => u.getAllByTestId("bildirim-metni-metin"));
    const metinler = u.getAllByTestId("bildirim-metni-metin");
    expect(metinler).toHaveLength(2);
    for (const m of metinler) {
      const st = StyleSheet.flatten(m.props.style) as { minHeight?: number };
      expect(st.minHeight ?? 0).toBeGreaterThanOrEqual(touch.min);
    }
  });

  it("uzun metin TEK satıra kilitli değil (sıkışıkta ≥ 2 satır; tamamı dokununca)", async () => {
    const u = render(<NotificationCenter compact={sikisik} />);
    await waitFor(() => u.getByText(UZUN));
    expect(u.getByText(UZUN).props.numberOfLines).toBeGreaterThanOrEqual(2);
  });
});
