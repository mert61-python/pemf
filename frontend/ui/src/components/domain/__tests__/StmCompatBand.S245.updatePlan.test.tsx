// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (Y809) — kart yazılımı bandı ne olacağını da söyler: «Kart yazılımı güncellenecek», «internet bekleniyor». Alanlar
 * `kartGuncelleme.durum / eylem / kartSurum / hedefSurum` (makine-okur; metin arayüz kataloğunda). Alan yoksa (eski sunucu) bant eskisi
 * gibidir. GEÇ GELEN VERİ: durum, ekran açıkken değişir. Bant hiçbir şeyi kapılamaz.
 */
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot }) }));

import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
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

const YARIM = "Kart yazılımının güncellenmesi yarım kaldı; tamamlanana dek bobinler çalışmaz. Kartın USB kablosunu çıkarıp yeniden takın; güncelleme kendiliğinden tamamlanır.";
const ESKIYLE = "Kart yazılımının yeni sürümü yüklenemedi. Kart önceki yazılımıyla çalışıyor; seans başlatabilirsiniz.";

it.each([null, { uyumlu: null, kod: "FW-KIMLIK", mesaj: "x" }])("KRİTİK (Y843): yazma yarıda kesildiyse bobinlerin neden kapalı olduğu ve kablo yazar, «SİYAH düğme» yazmaz (kart kimliği %j)", (compat) => {
  expect(shown({ durum: "yarim_kaldi", eylem: "kabloyu_tak", hedefSurum: "2.7" }, compat)).toEqual(["sari", YARIM]);
});

it.each<[KartGuncelleme["eylem"], string]>([
  ["yok", "Program bir dahaki açılışta kendiliğinden yeniden dener."],
  ["destek", "Bir şey yapmanız gerekmez."],
])("KRİTİK (Y843): önerilen kart yazılımı yüklenemezse (eylem %s) uyarı bandı değil küçük satır çıkar, seansın başlatılabildiğini söyler", (eylem, next) => {
  mockSnapshot = { stm: "online", stmUyum: { uyumlu: true, kod: null }, kartGuncelleme: kg({ durum: "eski_surumle", eylem, kartSurum: "2.6", hedefSurum: "2.7", ayrinti: "[7] ham neden" }) };
  const u = render(<StmCompatBand />);
  expect(u.getByTestId("stm-uyum-satiri").props.children).toBe(`${ESKIYLE} ${next}`);
  expect(u.queryByTestId("stm-uyum-bandi")).toBeNull();
  // GEÇ GELEN VERİ: sonraki denemede yazılınca satır kalkar
  mockSnapshot = { ...mockSnapshot, kartGuncelleme: kg({ durum: "guncelleniyor", eylem: "yok" }) };
  u.rerender(<StmCompatBand />);
  expect(u.queryByTestId("stm-uyum-satiri")).toBeNull();
  expect(u.queryByTestId("stm-uyum-bandi")).not.toBeNull();
  mockSnapshot = { ...mockSnapshot, kartGuncelleme: kg({ durum: "uyumlu", eylem: "yok" }) };
  u.rerender(<StmCompatBand />);
  expect(u.toJSON()).toBeNull();
});

it("KRİTİK (Y843): uyumsuz ya da doğrulanamayan kartta «seans başlatabilirsiniz» yazılmaz", () => {
  expect(shown({ durum: "eski_surumle", eylem: "yok" }, INCOMPATIBLE)).toEqual(["kirmizi", expect.stringContaining("(kod: FW-PAKET)")]);
  expect(shown({ durum: "eski_surumle", eylem: "yok" }, { uyumlu: null, kod: "FW-KIMLIK", mesaj: "x" })).toEqual(["sari", expect.stringContaining("SİYAH")]);
});

it("KRİTİK (Y843) EN: iki yeni durum İngilizcede de tam yazar", async () => {
  await i18n.changeLanguage("en");
  try {
    expect(shown({ durum: "eski_surumle", eylem: "yok" })).toEqual(["satir", "The new board firmware could not be installed. The board is running its previous firmware; you can start a session. The app tries again on its own the next time it opens."]);
    expect(shown({ durum: "eski_surumle", eylem: "destek" })?.[1]).toMatch(/You do not need to do anything\.$/);
    expect(shown({ durum: "yarim_kaldi", eylem: "kabloyu_tak" })).toEqual(["sari", "The board firmware update was interrupted; the coils will not run until it is completed. Unplug the board's USB cable and plug it back in; the update completes on its own."]);
  } finally {
    await i18n.changeLanguage("tr");
  }
});

it.each([null, INCOMPATIBLE, { uyumlu: null, kod: "FW-KIMLIK", mesaj: "x" }])("KRİTİK #Z4: yazma asılı kaldıysa kilidin nasıl açılacağı yazar (kart kimliği %j)", (compat) => {
  expect(shown({ durum: "basarisiz", eylem: "yeniden_baslat" }, compat)).toEqual([
    "sari", "Kart yazılımı güncellenemedi. Bilgisayar yeniden başlatılana dek seans başlatılamaz; sorun sürerse teknik desteği arayın.",
  ]);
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
  expect(stmUyumBandiMetni(INCOMPATIBLE as never, kg({ durum: "guncelleniyor", eylem: "yok", ayrinti: "ham neden" }))?.ayrinti).toBe(""); // «yeniden açın» da demez
});

it("yakıcı / ST-Link eylemi kod gelmese de kendi metnini yazar; kod gelirse o metin durumdan önce gelir", () => {
  expect(shown({ durum: "basarisiz", eylem: "yakici" })).toEqual(["sari", expect.stringContaining("(kod: FW-YAKICI)")]);
  expect(shown({ durum: "basarisiz", eylem: "stlink" })).toEqual(["sari", expect.stringContaining("(kod: FW-STLINK)")]);
  expect(shown({ kod: "FW-STLINK", durum: "basarisiz", eylem: "stlink" })).toEqual(["sari", expect.stringContaining("(kod: FW-STLINK)")]);
});

/** Sunucu yazma aracı / ST-Link yokken «güncellenecek» + eylem + kod gönderir (`firmware_manager.py`): karta yazılamaz, kullanıcı aracı onarmalı. */
it.each([
  ["yakici", "FW-YAKICI", "kart yazılımı yakıcısı bulunamadı"],
  ["stlink", "FW-STLINK", "karta bağlanılamadı"],
])("KRİTİK (İNC K-1): uyumsuz kart + %s eksik → kırmızı bandın altında eksik araç ve yapılacak iş yazar, «güncellenecek» demez", (eylem, kod, neden) => {
  mockSnapshot = { stm: "online", stmUyum: INCOMPATIBLE, kartGuncelleme: kg({ durum: "guncellenecek", eylem: eylem as never, kod: kod as never, kartSurum: "2.3", hedefSurum: "2.6", ayrinti: "ham neden" }) };
  const u = render(<StmCompatBand />);
  expect(u.queryByText("Cihaz kartının yazılımı bu uygulama sürümüyle uyumsuz — bobinler çalışmaz.")).not.toBeNull();
  const plan = u.getByTestId("stm-uyum-plan").props.children as string;
  expect(plan).toContain(neden);
  expect(plan).toContain(`(kod: ${kod.replace("-", "\u2011")})`); // destek kodu satır sonunda bölünmez
  expect(plan).not.toContain("güncellenecek");
  expect(u.queryByText("ham neden")).toBeNull();
  fireEvent.press(u.getByLabelText("Teknik ayrıntıyı göster (destek için)"));
  expect(u.queryByText("ham neden")).not.toBeNull();
  // Araç takılınca (yeni denetim) bant güncellemeyi söyler, ayrıntı kalkar.
  mockSnapshot = { ...mockSnapshot, kartGuncelleme: kg({ durum: "guncelleniyor", eylem: "yok" }) };
  u.rerender(<StmCompatBand />);
  expect(u.getByTestId("stm-uyum-plan").props.children).toContain("güncelleniyor");
  expect(u.queryByText("ham neden")).toBeNull();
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
