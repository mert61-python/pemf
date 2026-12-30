// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (Y809) — kart yazılımı bandı ne olacağını da söyler: «Kart yazılımı güncellenecek», «internet bekleniyor». Alanlar
 * `kartGuncelleme.durum / eylem / kartSurum / hedefSurum` (makine-okur; metin arayüz kataloğunda). Alan yoksa (eski sunucu) bant eskisi
 * gibidir. GEÇ GELEN VERİ: durum, ekran açıkken değişir. Bant hiçbir şeyi kapılamaz.
 */
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot }) }));

import { render } from "@testing-library/react-native";
import React from "react";
import { StmCompatBand, stmUyumBandiMetni } from "@/components/domain/StmCompatBand";
import type { KartGuncelleme } from "@/types/domain";

const kg = (o: Partial<KartGuncelleme>): KartGuncelleme => ({ kod: null, ...o });
const shown = (o: Partial<KartGuncelleme>, uyum: unknown = null) => {
  const b = stmUyumBandiMetni(uyum as never, kg(o));
  return b && [b.tur, b.mesaj, ...(b.plan ? [b.plan] : [])];
};
const INCOMPATIBLE = { uyumlu: false, kod: "FW-PAKET", mesaj: "x" };

it.each<[Partial<KartGuncelleme>, string, string]>([
  [{ durum: "guncellenecek", eylem: "yok", kartSurum: "2.4", hedefSurum: "2.6" }, "bilgi", "Kart yazılımı güncellenecek (2.4 → 2.6). Kendiliğinden yapılır, bir şey yapmanız gerekmez."],
  [{ durum: "guncellenecek", eylem: "seansi_bitir", kartSurum: "", hedefSurum: "2.6" }, "bilgi", "Kart yazılımı güncellenecek. Seans bitince kendiliğinden yapılır."],
  [{ durum: "guncellenecek", eylem: "kilidi_ac" }, "bilgi", "Kart yazılımı güncellenecek. Önce ACİL DURDUR kilidini açın."],
  [{ durum: "internet_bekleniyor", eylem: "internet" }, "sari", "Kart yazılımı güncellenecek, internet bekleniyor. Bilgisayarı internete bağlayın."],
  [{ durum: "guncelleniyor", eylem: "yok" }, "bilgi", "Kart yazılımı güncelleniyor. Bitene dek USB kablosunu çıkarmayın; seans bu sırada başlatılamaz."],
  [{ durum: "basarisiz", eylem: "destek" }, "sari", "Kart yazılımı güncellenemedi. Teknik desteği arayın."],
  [{ durum: "basarisiz", eylem: "yeni-eylem" as never }, "sari", "Kart yazılımı güncellenemedi."],
])("KRİTİK: %j → %s bant", (plan, tone, text) => {
  expect(shown(plan)).toEqual([tone, text]);
});

it("KRİTİK: söylenecek bir şey yoksa bant yok (uyumlu, durum yok, tanınmayan durum)", () => {
  for (const durum of ["uyumlu", null, undefined, "yeni-durum"] as KartGuncelleme["durum"][]) expect(shown({ durum, eylem: "internet" })).toBeNull();
});

it("KRİTİK: uyumsuz kartta bobinlerin çalışmadığı yine yazar; güncelleme bekleniyorsa destek aratmaz, yanında ne olacağını söyler", () => {
  expect(shown({ durum: "internet_bekleniyor", eylem: "internet" }, INCOMPATIBLE)).toEqual([
    "kirmizi", "Cihaz kartının yazılımı bu uygulama sürümüyle uyumsuz — bobinler çalışmaz.",
    "Kart yazılımı güncellenecek, internet bekleniyor. Bilgisayarı internete bağlayın.",
  ]);
  const support = "Cihaz kartının yazılımı bu uygulama sürümüyle uyumsuz — bobinler çalışmaz. Teknik desteği arayın (kod: FW-PAKET).";
  expect(shown({ durum: "basarisiz", eylem: "destek" }, INCOMPATIBLE)).toEqual(["kirmizi", support]);
  expect(shown({}, INCOMPATIBLE)).toEqual(["kirmizi", support]);
});

it("KRİTİK: kart yazılırken kimlik okunamaz; bant «SİYAH düğmeye basın» demez, kablonun çıkarılmayacağını söyler", () => {
  const unknown = { uyumlu: null, kod: "FW-KIMLIK", mesaj: "x" };
  expect(shown({ durum: "guncelleniyor", eylem: "yok" }, unknown)).toEqual(["bilgi", expect.stringContaining("USB kablosunu çıkarmayın")]);
  expect(shown({ durum: "guncellenecek", eylem: "yok" }, unknown)).toEqual(["sari", expect.stringContaining("SİYAH")]);
  expect(stmUyumBandiMetni(INCOMPATIBLE as never, kg({ durum: "guncelleniyor", eylem: "yok" }))?.ayrinti).toBe(""); // «yeniden açın» da demez
});

it("yakıcı / ST-Link eylemi kod gelmese de kendi metnini yazar; kod gelirse o metin durumdan önce gelir", () => {
  expect(shown({ durum: "basarisiz", eylem: "yakici" })).toEqual(["sari", expect.stringContaining("(kod: FW-YAKICI)")]);
  expect(shown({ durum: "basarisiz", eylem: "stlink" })).toEqual(["sari", expect.stringContaining("(kod: FW-STLINK)")]);
  expect(shown({ kod: "FW-STLINK", durum: "basarisiz", eylem: "stlink" })).toEqual(["sari", expect.stringContaining("(kod: FW-STLINK)")]);
});

it("KRİTİK SIRA: ekran açıkken durum değişince bant yeniden yazılır, uyumlu olunca kalkar", () => {
  mockSnapshot = { stm: "online", stmUyum: INCOMPATIBLE };
  const u = render(<StmCompatBand />);
  expect(u.queryByTestId("stm-uyum-plan")).toBeNull();
  const step = (o: Partial<KartGuncelleme>, uyum: unknown = INCOMPATIBLE) => { mockSnapshot = { stm: "online", stmUyum: uyum, kartGuncelleme: kg(o) }; u.rerender(<StmCompatBand />); };
  step({ durum: "internet_bekleniyor", eylem: "internet" });
  expect(u.getByTestId("stm-uyum-plan").props.children).toBe("Kart yazılımı güncellenecek, internet bekleniyor. Bilgisayarı internete bağlayın.");
  step({ durum: "guncelleniyor", eylem: "yok" });
  expect(u.getByTestId("stm-uyum-plan").props.children).toContain("güncelleniyor");
  step({ durum: "uyumlu", eylem: "yok" }, { uyumlu: true, kod: null });
  expect(u.queryByTestId("stm-uyum-bandi")).toBeNull();
});
