// Author: mertaygn, cglrgrkn
/** DA-42 (INC-A-53 DV-2) — kısaltılmış bildirim listesinde OKUNMAMIŞ hata dışarıda kalmaz; Ana Ekran kırmızı özet gösterip hatayı göstermiyordu. */
jest.mock("@/services/apiClient", () => ({ platformConfirm: jest.fn(async () => true) }));
let mockListe: unknown[] | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { notifications: mockListe }, unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn() }),
}));

import React from "react";
import { render } from "@testing-library/react-native";
import { NotificationCenter } from "@/components/ui/NotificationCenter";

/** "i" bilgi · "E" okunmamış hata · "e" okunmuş hata; en yenisi başta. */
const liste = (s: string) => [...s].map((c, i) => ({ id: 100 - i, message: `${c}${i}`, level: c === "i" ? "info" : "error", read: c === "e", timestamp: "2026-12-28T10:00:00" }));
const gorunen = (n: number) => {
  const u = render(<NotificationCenter compact maxVisible={n} />);
  const s = u.queryAllByText(/^[iEe]\d$/).map((m) => String(m.props.children));
  u.unmount();
  return s;
};

it.each([
  ["hata 6. sırada → görünür, sıra değişmez", "iiiiiE", ["i0", "i1", "i2", "E5"]],
  ["hata zaten ilk dörtte → liste aynen", "iEiiii", ["i0", "E1", "i2", "i3"]],
  ["okunmuş hata öne geçmez", "iiiiie", ["i0", "i1", "i2", "i3"]],
  ["hata çoksa en yeni dördü", "iEEEEE", ["E1", "E2", "E3", "E4"]],
  ["kısa liste kesilmez", "iE", ["i0", "E1"]],
])("KRİTİK: %s", (_ad, s, beklenen) => {
  mockListe = liste(s);
  expect(gorunen(4)).toEqual(beklenen);
});

it("KRİTİK (2.4.5 #58): nedeni ortadan kalkan uyarı «Çözüldü» diye yazar ve öne geçmez; metni değişmez", () => {
  const error = { id: 9, message: "Bobinler durmamış olabilir. Gücü kesin.", level: "error", timestamp: "2026-12-30T10:00:00" };
  mockListe = [error];
  const u = render(<NotificationCenter compact maxVisible={4} />);
  expect(u.queryByText("Bobinler durmamış olabilir. Gücü kesin.")).toBeTruthy();
  mockListe = [{ ...error, cozuldu: true }];
  u.rerender(<NotificationCenter compact maxVisible={4} />);
  expect(u.queryByText("Çözüldü · Bobinler durmamış olabilir. Gücü kesin.")).toBeTruthy();
  mockListe = [...liste("iiiii"), { ...error, cozuldu: true }];
  u.rerender(<NotificationCenter compact maxVisible={4} />);
  expect(u.queryAllByText(/durmamış/).length).toBe(0);
});

it("KRİTİK SIRA: ekran açıkken hatanın ardından 4 bilgi gelince hata yerinde kalır; okununca yerini yeniye bırakır", () => {
  mockListe = liste("E");
  const u = render(<NotificationCenter compact maxVisible={4} />);
  const oku = () => u.queryAllByText(/^[iEe]\d$/).map((m) => String(m.props.children));
  expect(oku()).toEqual(["E0"]);
  mockListe = liste("iiiiE");
  u.rerender(<NotificationCenter compact maxVisible={4} />);
  expect(oku()).toEqual(["i0", "i1", "i2", "E4"]);
  mockListe = liste("iiiie");
  u.rerender(<NotificationCenter compact maxVisible={4} />);
  expect(oku()).toEqual(["i0", "i1", "i2", "i3"]);
  mockListe = undefined;
  u.rerender(<NotificationCenter compact maxVisible={4} />);
  expect(oku()).toEqual([]);
});
