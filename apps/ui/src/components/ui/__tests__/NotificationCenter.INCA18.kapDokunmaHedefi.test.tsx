// Author: mertaygn, cglrgrkn
/**
 * INC-A-18 (Y596 · erken inceleme A:G5-K2 AG5K2-DG-3 + A-G5K2-PLT-4, DÜŞÜK) — INC-A-11 dokunma hedefini (≥ 44 px) satır sınırlı METNE
 * `minHeight` vererek sağlamıştı: web'de (WebView2) `numberOfLines` line-clamp + minHeight birlikte kırpılan 3. satırın üst yarısını
 * gösterebilir; ayrıca dokunulan öğe metin değil genişlet / daralt KABI. KURAL: minHeight dokunulabilir kapta (INC-D-55'ten beri
 * `GenisletilebilirMetin`'in kendi kabında — her kullanıcıda), satır sınırlı metinde YOK; kap her durumda ≥ dokunma hedefi.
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
import { GenisletilebilirMetin } from "@/components/ui/GenisletilebilirMetin";
import { touch } from "@/theme/tokens";

const UZUN = "Seans alan kaydı başladı: alan_kaydi_2026-12-22_10-31-07_hasta-ornek_bobin1-7.csv — rapor klasöründe";

beforeEach(() => {
  mockBildirimler = [
    { id: 2, message: UZUN, level: "info", timestamp: "2026-12-22T10:31:07" },
    { id: 1, message: "Bağlandı", level: "success", timestamp: "2026-12-22T10:30:00" },
  ];
});

describe.each([true, false])("INC-A-18 — dokunma hedefi kapta, satır sınırlı metinde değil (sıkışık=%s)", (sikisik) => {
  it("KRİTİK: kap ≥ dokunma hedefi; metnin kendisinde minHeight YOK", async () => {
    const u = render(<NotificationCenter compact={sikisik} />);
    await waitFor(() => u.getAllByTestId("bildirim-metni"));
    const kaplar = u.getAllByTestId("bildirim-metni");
    expect(kaplar).toHaveLength(2);
    for (const k of kaplar) {
      const st = (StyleSheet.flatten(k.props.style) ?? {}) as { minHeight?: number };
      expect(st.minHeight ?? 0).toBeGreaterThanOrEqual(touch.min);
    }
    for (const m of u.getAllByTestId("bildirim-metni-metin")) {
      expect((StyleSheet.flatten(m.props.style) as { minHeight?: number }).minHeight).toBeUndefined();
      expect(m.props.numberOfLines).toBeGreaterThanOrEqual(2);
    }
  });
});

it("INC-D-55: `kapStili` verilmeyen kullanıcılarda da (AI Pro, Ayarlar bilgi değeri, seans ayrıntısı …) kap ≥ dokunma hedefi; metinde minHeight YOK", () => {
  const u = render(<GenisletilebilirMetin testID="g">kısa</GenisletilebilirMetin>);
  expect(StyleSheet.flatten(u.getByTestId("g").props.style).minHeight).toBe(touch.min);
  expect(touch.min).toBeGreaterThanOrEqual(44);
  expect((StyleSheet.flatten(u.getByTestId("g-metin").props.style) as { minHeight?: number } | undefined)?.minHeight).toBeUndefined();
  const v = render(<GenisletilebilirMetin testID="k" kapStili={{ marginTop: 3 }}>kısa</GenisletilebilirMetin>);
  expect(StyleSheet.flatten(v.getByTestId("k").props.style)).toMatchObject({ minHeight: touch.min, marginTop: 3 }); // ek stil tabanı silmez
});
