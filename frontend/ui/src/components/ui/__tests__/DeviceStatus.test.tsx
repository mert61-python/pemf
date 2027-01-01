// Author: mertaygn, cglrgrkn
/** Üst çubuktaki cihaz durumu: yazı ve nokta canlı veriden, veri geç gelince kendiliğinden döner; dokununca bağlantı yenilenir. */
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));

import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DeviceStatus } from "@/components/ui/DeviceStatus";

const T = (k: string) => i18n.t(k as never) as unknown as string;
const mockReconnect = jest.fn();
const live = (stm: string, over: object = {}, snap: object = {}) => ({ snapshot: { coils: [], stm, ...snap }, connectionQuality: "live", haveRealData: true, reconnect: mockReconnect, ...over });

beforeEach(() => { mockLive = live("offline", { haveRealData: false }); });

it("KRİTİK SIRA (veri geç gelir): bekleniyor → cihaz bağlı → cihaz bağlı değil → çevrimdışı", () => {
  const u = render(<DeviceStatus showText />);
  expect(u.getByText(T("kabuk.baglanti.bekleniyor"))).toBeTruthy();
  mockLive = live("online");
  u.rerender(<DeviceStatus showText />);
  expect(u.getByText(T("kabuk.baglanti.cihazBagli"))).toBeTruthy();
  expect(u.getByTestId("device-dot-connected")).toBeTruthy();
  mockLive = live("offline");
  u.rerender(<DeviceStatus showText />);
  expect(u.getByText(T("kabuk.baglanti.cihazYok"))).toBeTruthy();
  mockLive = live("online", { connectionQuality: "offline" });
  u.rerender(<DeviceStatus showText />);
  expect(u.getByText(T("kabuk.baglanti.cevrimdisi"))).toBeTruthy();
});

it("KRİTİK SIRA (kablo çıkar, geri takılır): sunucu 'warning' yollar → 'Cihaz bağlı değil', takılınca döner; ilk durum gelmeden iddia edilmez", () => {
  const u = render(<DeviceStatus showText />);
  const text = (next: Record<string, unknown>) => { mockLive = next; u.rerender(<DeviceStatus showText />); return u.getByTestId("kabuk-cihaz-durumu").props.accessibilityValue.text; };
  expect([text(live("warning", { haveRealData: false })), text(live("online")), text(live("warning")), text(live("online"))])
    .toEqual(["bekleniyor", "cihazBagli", "cihazYok", "cihazBagli"].map((k) => T(`kabuk.baglanti.${k}`)));
});

it("dar üst çubukta yalnız nokta; durum ekran okuyucuda kalır, dokununca bağlantı yenilenir", () => {
  mockLive = live("online");
  const u = render(<DeviceStatus showText={false} />);
  expect(u.queryByText(T("kabuk.baglanti.cihazBagli"))).toBeNull();
  const dugme = u.getByLabelText(T("kabuk.baglanti.yenile"));
  expect(dugme.props.accessibilityValue).toEqual({ text: T("kabuk.baglanti.cihazBagli") });
  fireEvent.press(dugme);
  expect(mockReconnect).toHaveBeenCalledTimes(1);
  expect(mockToast.mock.calls).toEqual([["Bağlantı yenileniyor…", "info"]]); // YE-6: sağlam bağlantıda basıldığı anlaşılmıyordu
});

it("KRİTİK: kart bağlı ama yazılımı uyumsuz → nokta yeşil DEĞİL", () => {
  mockLive = live("online", {}, { stmUyum: { uyumlu: false } });
  expect(render(<DeviceStatus showText />).getByTestId("device-dot-attention")).toBeTruthy();
});
