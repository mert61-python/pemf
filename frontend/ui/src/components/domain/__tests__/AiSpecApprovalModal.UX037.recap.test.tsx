// Author: mertaygn, cglrgrkn
/**
 * UX-037 + UX-086 + UX-117 (istem 136B G5b-3b, B1 İDEAL; mercek B): AI Pro öneri penceresi 20+ satır sayı gösteriyordu (doz 1,22 · beklenen 1,20
 * · tavan 1,52 · çevre 1,28 · oran 0,9× · iki kip …), "Doz 1,16 / Beklenen 1,07 / Odaklı: hedefte 1,07" — hedefe hangisi gidecek belli
 * değildi; fantomda "komşu KUYULAR" deniyordu (fantomda kuyu yok) ve ne yapılacağı yazmıyordu; Onayla'nın üstünde üç yeniden hesap düğmesi.
 * SÖZLEŞME: araştırmada özet — tek sayı "Hedefte ≈ X mT (istenen Y mT)" + odak satırı (✓ / ⚠ zayıf + EYLEM "Hedefte en yüksek alanı dene");
 * bobin duty / faz TEK satır (değerler sürüşten önce görünür KALIR); hesap ayrıntısı (doz ± pay, beklenen / tavan, çevre, kaynak, iki kip,
 * amaç seçici, konum, rozet, tam tablo) "Ayrıntılar ▸"da. Konum ESKİYKEN "Konumu tazele" özet kipinde de görünür. Onay kapısı AYNEN.
 * KARŞIT: kedi önerisi AYNEN (her satır görünür). Y556: onay işi 1 tık AYNEN (Onayla); kaydırma azalır.
 */
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { textOf } from "@/components/ui/__tests__/textOf";

const KIPLER = {
  odakli: { doz_mT: 1.16, beklenen_mT: 1.07, tavan_mT: 1.45, cevre_mT: 1.19, oran: 0.9 },
  en_yuksek: { doz_mT: 1.61, beklenen_mT: 1.61, tavan_mT: 1.61, cevre_mT: 1.7, oran: 0.95 },
};
const FANTOM_ODAK = {
  kip: "KUYUCUK_YOK", doz_mT: 1.16, beklenen_mT: 1.07, tavan_mT: 1.45, cevre_mT: 1.19, oran: 0.9, pay_yuzde: 6, frek_hz: 100, kipler: KIPLER,
};
const SPECS = {
  organ_id: 1, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.5, 0.3, 0.5, 0.5, 0.5, 0.5, 0.5], P: [0, 73, 0, 0, 180, 180, 180],
  e_field: 0, model: "fantom", target_label: "Tümör 1",
};

function ac(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  return render(
    <AiSpecApprovalModal
      visible
      specs={{ ...SPECS, odak: FANTOM_ODAK, ...over } as never}
      meta={{ reliability: 0.93, method: "aruco_pnp", x_mm: -43.6, y_mm: -15, z_mm: -9.2 }}
      onApprove={jest.fn()}
      onReject={() => {}}
      onDismiss={() => {}}
      onYenidenHesapla={jest.fn()}
      {...props}
    />,
  );
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());

beforeEach(async () => {
  await i18n.changeLanguage("tr");
});

it("KRİTİK UX-086: tek sayı 'Hedefte ≈ 1,07 mT (istenen 1,16 mT)'; Doz / Beklenen / iki kip satırları Ayrıntılar'a dek YOK", () => {
  const u = ac();
  expect(textOf(u.getByTestId("odak-hedefte"))).toBe("Hedefte beklenen ≈ 1,07 mT istenen 1,16 mT · en çok 1,45 mT");
  expect(u.getByTestId("odak-hedefte").props.accessibilityLabel).toBe("Hedefte ≈ 1,07 mT (istenen 1,16 mT)");
  const m = metin(u);
  for (const yok of ["konum payı", "Beklenen (fizik denetimi)", "İki kip", "Çevre ortalaması", "Faz / duty:", "Konum (mm)"]) {
    expect(m).not.toContain(yok);
  }
  expect(u.queryByTestId("ai-onay-tablo")).toBeNull();
  expect(u.queryByTestId("odak-kipler")).toBeNull();
  expect(u.queryByTestId("odak-amac-odakli")).toBeNull();
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  expect(textOf(u.getByTestId("odak-doz-satiri"))).toBe("Doz 1,16 mT (± %6 konum payı)");
  expect(textOf(u.getByTestId("odak-beklenen"))).toBe("Beklenen (fizik denetimi) 1,07 mT · tavan 1,45 mT");
  expect(u.getByTestId("odak-kipler")).toBeTruthy();
  expect(u.getByTestId("ai-onay-tablo")).toBeTruthy();
  expect(u.getByTestId("ai-onay-konum")).toBeTruthy();
  expect(u.getByTestId("odak-amac-odakli")).toBeTruthy();
  laterPress();
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  expect(u.queryByTestId("ai-onay-tablo")).toBeNull();
});

it("KRİTİK UX-037: bobin değerleri sürüşten önce GÖRÜNÜR — tek satır duty / faz (tablo katlıyken)", () => {
  const u = ac();
  expect(u.getByTestId("ai-onay-tablo-ozet").props.children).toBe(
    "Bobin duty (%): 50 · 30 · 50 · 50 · 50 · 50 · 50 — faz 0° / 73° / 0° / 0° / 180° / 180° / 180°",
  );
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(false); // onay kapısı AYNEN
});

it("KRİTİK UX-037: fantomda odak zayıf → 'çevre doku' (kuyu DEĞİL) + eylem 'Hedefte en yüksek alanı dene (1,61 mT)' seçimi değiştirir", () => {
  const hesapla = jest.fn();
  const u = ac({}, { onYenidenHesapla: hesapla });
  const uyari = textOf(u.getByTestId("odak-odak-yok"));
  expect(uyari).toContain("çevre doku da benzer alan alır");
  expect(uyari).not.toMatch(/kuyu/i);
  const dene = u.getByTestId("odak-en-yuksek-dene");
  expect(metin(u)).toContain("Hedefte en yüksek alanı dene (1,61 mT)");
  fireEvent.press(dene);
  // seçim KİRLİ: onay pasif, altlıkta "Yeniden hesapla" en yüksek amaçla ve o amacın dozuyla ister
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(true);
  expect(u.queryByTestId("odak-en-yuksek-dene")).toBeNull();
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenCalledWith(1.61, "KUYUCUK_YOK", undefined, "en_yuksek");
});

it("UX-037: petride odak zayıf → 'komşu kuyular'; odak iyi → hedefin kaç kat güçlü olduğu, eylem yok", () => {
  const petri = { ...FANTOM_ODAK, kip: "KUYUCUK" };
  let u = ac({ model: "petri", odak: petri });
  expect(textOf(u.getByTestId("odak-odak-yok"))).toBe(
    "Bu dozda odak yok: komşu kuyular da benzer alan alır (oran 0,9×). Bu bobinlerle tek kuyu ayrılamaz.",
  );
  u.unmount();
  u = ac({ odak: { ...FANTOM_ODAK, oran: 1.6 } });
  expect(u.getByTestId("odak-odak-var").props.children).toBe("Hedef, çevresinden 1,6× güçlü");
  expect(u.queryByTestId("odak-odak-yok")).toBeNull();
  expect(u.queryByTestId("odak-en-yuksek-dene")).toBeNull();
});

it("UX-037: eylem yalnız hesaplanabildiyse — en yüksek kip engelliyse / yoksa / plan zaten en yüksekse / yeniden hesap yoksa çizilmez", () => {
  for (const [over, props] of [
    [{ odak: { ...FANTOM_ODAK, kipler: { ...KIPLER, en_yuksek: { ...KIPLER.en_yuksek, engel: "x" } } } }, {}],
    [{ odak: { ...FANTOM_ODAK, kipler: { odakli: KIPLER.odakli } } }, {}],
    [{ odak: { ...FANTOM_ODAK, kipler: { ...KIPLER, en_yuksek: { ...KIPLER.en_yuksek, beklenen_mT: null } } } }, {}],
    [{ odak: { ...FANTOM_ODAK, amac: "en_yuksek" } }, {}],
    [{}, { onYenidenHesapla: undefined }],
  ] as const) {
    const u = ac(over as Record<string, unknown>, props as Record<string, unknown>);
    expect(u.getByTestId("odak-odak-yok")).toBeTruthy();
    expect(u.queryByTestId("odak-en-yuksek-dene")).toBeNull();
    u.unmount();
  }
});

it("UX-086: beklenen yoksa tek sayı yerine doz satırı; düzgünlük kipinde odak satırı yok; oran yoksa odak satırı yok", () => {
  let u = ac({ odak: { ...FANTOM_ODAK, beklenen_mT: undefined } });
  expect(u.getByTestId("odak-hedefte").props.children).toBe("Doz: 1,16 mT (± %6 konum payı)");
  u.unmount();
  u = ac({ model: "petri", odak: { ...FANTOM_ODAK, kip: "TUM_PETRI" } });
  expect(u.queryByTestId("odak-odak-yok")).toBeNull();
  expect(u.queryByTestId("odak-odak-var")).toBeNull();
  u.unmount();
  u = ac({ odak: { ...FANTOM_ODAK, oran: undefined } });
  expect(u.queryByTestId("odak-odak-yok")).toBeNull();
  expect(u.queryByTestId("odak-odak-var")).toBeNull();
});

it("KRİTİK UX-117: taze konumda 'Konumu tazele' Ayrıntılar'da; konum ESKİYKEN özet kipinde de görünür (onayın tek çaresi)", () => {
  const tazele = jest.fn();
  let u = ac({}, { onKonumTazele: tazele });
  expect(u.queryByTestId("odak-konum-tazele")).toBeNull();
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  expect(u.getByTestId("odak-konum-tazele")).toBeTruthy();
  u.unmount();
  u = ac({}, { onKonumTazele: tazele, konumEski: true });
  expect(u.queryByTestId("odak-konum-eski")).not.toBeNull();
  const tazeleDugmesi = u.queryByTestId("odak-konum-tazele");
  expect(tazeleDugmesi).not.toBeNull(); // Ayrıntılar KAPALIYKEN görünür
  fireEvent.press(tazeleDugmesi!);
  expect(tazele).toHaveBeenCalledWith(1.16, "KUYUCUK_YOK", undefined, "odakli");
});

it("UX-037: olağan güven yüzdesi ve konum rozeti Ayrıntılar'da; DÜŞÜK güven her zaman görünür", () => {
  let u = ac();
  expect(metin(u)).not.toContain("Lokalizasyon güveni");
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  expect(textOf(u.getByTestId("ai-onay-guven"))).toBe("Lokalizasyon güveni %93");
  u.unmount();
  u = render(
    <AiSpecApprovalModal
      visible
      specs={{ ...SPECS, odak: FANTOM_ODAK } as never}
      meta={{ reliability: 0.3, method: "aruco_pnp" }}
      onApprove={jest.fn()}
      onReject={() => {}}
      onDismiss={() => {}}
    />,
  );
  expect(u.queryByTestId("ai-onay-ayrintilar-ac")).toBeTruthy();
  expect(textOf(u.getByTestId("ai-onay-guven-dusuk"))).toBe("Lokalizasyon güveni düşük (%30) — konumu doğrulayın."); // Ayrıntılar kapalıyken de
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
  expect(u.queryByTestId("ai-onay-guven")).toBeNull(); // aynı sayı iki yerde yazmaz
});

it("KARŞIT: kedi önerisi AYNEN — Ayrıntılar düğmesi yok, tablo ve doz satırları görünür", () => {
  const u = ac({ model: "kedi", odak: { ...FANTOM_ODAK, kip: "KEDI_TV" } });
  expect(u.queryByTestId("ai-onay-ayrintilar-ac")).toBeNull();
  expect(u.queryByTestId("ai-onay-tablo-ozet")).toBeNull();
  expect(u.getByTestId("ai-onay-tablo")).toBeTruthy();
  expect(textOf(u.getByTestId("odak-doz-satiri"))).toContain("Doz 1,16 mT");
  expect(u.queryByTestId("odak-hedefte")).toBeNull();
});

it("KARŞIT: kedi önerisinde (özet kipi yok) odağı zayıf plan — özet satırları yok, ayrıntı satırları görünür", () => {
  const u = ac({ model: "kedi", odak: FANTOM_ODAK });
  expect(u.queryByTestId("odak-hedefte")).toBeNull();
  expect(u.queryByTestId("odak-en-yuksek-dene")).toBeNull();
  expect(textOf(u.getByTestId("odak-odak-yok"))).toContain("komşu kuyular"); // özet kipi yokken petri metni
  expect(u.getByTestId("odak-amac-odakli")).toBeTruthy();
});

it("EN: özet metinleri", async () => {
  await i18n.changeLanguage("en");
  const u = ac();
  expect(textOf(u.getByTestId("odak-hedefte"))).toBe("Expected at the target ≈ 1.07 mT requested 1.16 mT · max 1.45 mT");
  expect(u.getByTestId("odak-hedefte").props.accessibilityLabel).toBe("At the target ≈ 1.07 mT (requested 1.16 mT)");
  expect(textOf(u.getByTestId("odak-odak-yok"))).toContain("the surrounding tissue receives a similar field");
  expect(metin(u)).toContain("Try the highest field at the target (1.61 mT)");
  expect(metin(u)).toContain("Details");
  expect(u.getByTestId("ai-onay-tablo-ozet").props.children).toContain("Coil duty (%): 50");
  await i18n.changeLanguage("tr");
});

it.each([["fantom, ayrıntı kapalı", {}, false], ["fantom, ayrıntı açık", {}, true], ["kedi", { model: "kedi", target_label: "Mide" }, false]] as const)(
  "KRİTİK Y860 (%s): bobin değerlerinin seansta yeniden hesaplanacağı, dozun aynı kalacağı onaydan önce BİR kez yazar", (_ad, over, ac_) => {
    const u = ac(over);
    if (ac_) fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
    expect(u.getAllByTestId("ai-onay-yeniden-hesap")).toHaveLength(1);
    expect(textOf(u.getByTestId("ai-onay-yeniden-hesap"))).toBe(
      `${"model" in over ? "Seans" : "Deney"} boyunca hedef kıpırdadıkça bobin güçleri ve fazları yeniden hesaplanır; onayladığınız doz aynı kalır.`);
    const m = metin(u);
    expect(m.indexOf("ai-onay-yeniden-hesap")).toBeGreaterThan(m.indexOf(u.queryByTestId("ai-onay-faz") ? "ai-onay-faz" : "ai-onay-tablo-ozet"));
  },
);
