// Author: mertaygn, cglrgrkn
/**
 * IK1 · Y386 (sahip 03-12: "ODAK modellerinin amacı hedefte en yüksek mT olmalı değil miydi?" → "iki kip olsun"): onay penceresinde
 * sürüş AMACI seçilir — "Odaklı" (VARSAYILAN) | "Hedefte en yüksek alan".
 *  - İki amacın hedef / çevre / oran değerleri yan yana (öneri `kipler`; öbür amaç kendi önerilen dozuyla); planın amacı kalın.
 *  - Amaç seçilince doz o amacın önerdiği doza geçer, "en çok" o amacın tavanı; seçim plandan farklıysa KİRLİ (onay pasif), "Yeniden
 *    hesapla" amacı da gönderir.
 *  - En yüksek kipte uyarı (çevre de güçlü alır, bobinler daha çok ısınır — KRİTİK metin) ve kaynak satırı "model kullanılmadı".
 *  - Kip / kuyu değişince karşılaştırma gizlenir; en yüksek kipte `tavanlar` (odaklı tavanı) başka hedefe UYGULANMAZ.
 *  - Eski mühür (amaç / karşılaştırma yok) → "Sürüş: Odaklı", seçici yok.
 * TR + EN.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";
import type { OdakOzet } from "../aipro/FocusSummary";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { textOf } from "@/components/ui/__tests__/textOf";

/** Ürünün tek çağıranı: onay penceresi ("Yeniden hesapla" ve kirli iletisi altlığında — UX-085). Kedi önerisi: bütün satırlar açık. */
type PencereOzellikleri = Partial<React.ComponentProps<typeof AiSpecApprovalModal>> & { odak: OdakOzet };
const Pencere = ({ odak: o, ...p }: PencereOzellikleri) => (
  <AiSpecApprovalModal
    visible
    specs={{ organ_id: 0, duration_minutes: 10, coil_ids: [1], D: [0.3], P: [0], e_field: 0.1, odak: o }}
    onApprove={jest.fn()} onReject={jest.fn()} onDismiss={jest.fn()} {...p}
  />
);

const KUYULAR = Array.from({ length: 24 }, (_, i) => {
  const etiket = `${"ABCD"[Math.floor(i / 6)]}${(i % 6) + 1}`;
  return { etiket, px: [100 + 40 * (i % 6), 60 + 40 * Math.floor(i / 6)], mT: 0.6, secili: etiket === "C2" };
});
const KIPLER = {
  odakli: { doz_mT: 0.99, beklenen_mT: 0.991, tavan_mT: 1.233, cevre_mT: 1.033, oran: 0.96, engel: null },
  en_yuksek: { doz_mT: 1.458, beklenen_mT: 1.458, tavan_mT: 1.458, cevre_mT: 1.642, oran: 0.89, engel: null },
};
const odak = (ek: Partial<OdakOzet> = {}): OdakOzet => ({
  kip: "KUYUCUK", amac: "odakli", doz_mT: 0.99, beklenen_mT: 0.991, tavan_mT: 1.233, cevre_mT: 1.033, oran: 0.96, pay_yuzde: 11,
  kuyular: KUYULAR, kipler: KIPLER, tavanlar: { TUM_PETRI: 0.8, KUYUCUK: { C2: 1.233, C6: 1.1 } }, ...ek,
});
const yazi = (u: ReturnType<typeof render>, id: string) => textOf(u.getByTestId(id));
const dozEtiketi = (u: ReturnType<typeof render>) => yazi(u, "odak-doz-etiket");

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK IK1: odaklı plan — amaç satırı, iki amaç YAN YANA (plan kalın), seçici odaklıda, uyarı YOK", () => {
  const u = render(<Pencere odak={odak()} onYenidenHesapla={jest.fn()} />);
  expect(yazi(u, "odak-amac")).toBe("Sürüş amacı Odaklı");
  expect(yazi(u, "odak-kipler-odakli")).toBe("Odaklı: hedefte 0,99 mT · çevre 1,03 mT · oran 1,0×");
  expect(yazi(u, "odak-kipler-en_yuksek")).toBe("Hedefte en yüksek alan: hedefte 1,46 mT · çevre 1,64 mT · oran 0,9×");
  expect(u.getByTestId("odak-kipler-odakli").props.style.fontWeight).toBe("600");
  expect(u.getByTestId("odak-kipler-en_yuksek").props.style.fontWeight).toBeUndefined();
  expect(u.getByTestId("odak-amac-odakli").props.accessibilityState).toMatchObject({ checked: true });
  expect(u.getByTestId("odak-amac-en_yuksek").props.accessibilityState).toMatchObject({ checked: false });
  expect(u.queryByTestId("odak-en-yuksek-uyari")).toBeNull();
  expect(u.queryByTestId("ai-onay-kirli")).toBeNull();
  expect(JSON.stringify(u.toJSON())).toContain("ODAK modeli (en yakın komşu + yerel alan)");
});

it("KRİTİK IK1: 'Hedefte en yüksek alan' seçilince doz o amacın dozu, 'en çok' onun tavanı, UYARI, kirli; yeniden hesap AMACI gönderir", () => {
  const hesapla = jest.fn();
  const u = render(<Pencere odak={odak()} onYenidenHesapla={hesapla} />);
  fireEvent.press(u.getByTestId("odak-amac-en_yuksek"));
  expect(u.getByTestId("odak-amac-en_yuksek").props.accessibilityState).toMatchObject({ checked: true });
  expect(u.getByTestId("odak-doz-girdi").props.value).toBe("1,46");
  expect(dozEtiketi(u)).toBe("Doz (mT, en çok 1,46)");
  expect(yazi(u, "odak-en-yuksek-uyari")).toBe(
    "Hedefte en yüksek alan: yön yalnız hedefteki alanı en büyük yapacak biçimde seçilir, çevre gözetilmez — çevre de güçlü alan alır" +
      " ve bobinler daha çok ısınır (tam güçte bütün bobinler %50).",
  );
  expect(u.getByTestId("ai-onay-kirli")).toBeTruthy();
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(true);
  // 2 basamaklı gösterim tavanı (1,458) yuvarlamayla aşar → yine geçerli (sunucu tavan yakınını tam güç sayar)
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenCalledWith(1.46, "KUYUCUK", undefined, "en_yuksek");
  // yuvarlama payından fazlası geçersiz
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "1,47");
  expect(yazi(u, "odak-doz-hata")).toBe("0'dan büyük ve en çok 1,46 mT bir doz girin.");
  // geri odaklı → planın dozu, kirli değil
  fireEvent.press(u.getByTestId("odak-amac-odakli"));
  expect(u.getByTestId("odak-doz-girdi").props.value).toBe("0,99");
  expect(u.queryByTestId("ai-onay-kirli")).toBeNull();
  expect(u.queryByTestId("odak-en-yuksek-uyari")).toBeNull();
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(false);
});

it("KRİTİK IK1: en yüksek PLAN — amaç satırı, kaynak 'model kullanılmadı', uyarı; odaklıya dönünce odaklının dozu ve tavanı", () => {
  const hesapla = jest.fn();
  const u = render(
    <Pencere odak={odak({ amac: "en_yuksek", doz_mT: 1.458, beklenen_mT: 1.458, tavan_mT: 1.458 })} onYenidenHesapla={hesapla} />,
  );
  expect(yazi(u, "odak-amac")).toBe("Sürüş amacı Hedefte en yüksek alan");
  const metin = JSON.stringify(u.toJSON());
  expect(metin).toContain("hedefte en güçlü yön deseni (128 desen tarandı; model kullanılmadı)");
  expect(metin).not.toContain("ODAK modeli (en yakın komşu");
  expect(u.getByTestId("odak-en-yuksek-uyari")).toBeTruthy();
  expect(u.getByTestId("odak-kipler-en_yuksek").props.style.fontWeight).toBe("600");
  expect(u.queryByTestId("ai-onay-kirli")).toBeNull();
  fireEvent.press(u.getByTestId("odak-amac-odakli"));
  expect(u.getByTestId("odak-doz-girdi").props.value).toBe("0,99");
  expect(dozEtiketi(u)).toBe("Doz (mT, en çok 1,23)");
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenCalledWith(0.99, "KUYUCUK", undefined, "odakli");
});

it("IK1: kip / kuyu değişince karşılaştırma GİZLİ; en yüksek kipte `tavanlar` (odaklı tavanı) başka hedefe UYGULANMAZ", () => {
  const u = render(<Pencere odak={odak()} onYenidenHesapla={jest.fn()} />);
  fireEvent.press(u.getByTestId("odak-kuyu-C6"));
  expect(u.queryByTestId("odak-kipler")).toBeNull();
  expect(dozEtiketi(u)).toBe("Doz (mT, en çok 1,10)"); // odaklı: önerinin kuyu tavanı (OTB T-1 aynen)
  fireEvent.press(u.getByTestId("odak-amac-en_yuksek"));
  expect(dozEtiketi(u)).toBe("Doz (mT) — bu kipin üst sınırı Yeniden hesapla'dan sonra görünür");
  fireEvent.press(u.getByTestId("odak-kip-TUM_PETRI"));
  expect(dozEtiketi(u)).toBe("Doz (mT) — bu kipin üst sınırı Yeniden hesapla'dan sonra görünür");
  fireEvent.press(u.getByTestId("odak-amac-odakli"));
  expect(dozEtiketi(u)).toBe("Doz (mT, en çok 0,80)");
});

it("IK1: öbür amaç hesaplanamadıysa söylenir; düzgünlük kipinde (TÜM PETRİ) satır en zayıf nokta + düzgünlük", () => {
  const engelli = { ...KIPLER, en_yuksek: { ...KIPLER.en_yuksek, engel: "modelEski" } };
  let u = render(<Pencere odak={odak({ kipler: engelli })} onYenidenHesapla={jest.fn()} />);
  expect(yazi(u, "odak-kipler-en_yuksek")).toBe("Hedefte en yüksek alan: bu konumda hesaplanamadı.");
  const tum = {
    odakli: { doz_mT: 0.64, beklenen_mT: 0.64, tavan_mT: 0.8, cevre_mT: null, oran: 0.62, engel: null },
    en_yuksek: { doz_mT: 0.95, beklenen_mT: 0.95, tavan_mT: 0.95, cevre_mT: null, oran: 0.55, engel: null },
  };
  u = render(<Pencere odak={odak({ kip: "TUM_PETRI", kipler: tum, cevre_mT: null })} onYenidenHesapla={jest.fn()} />);
  expect(yazi(u, "odak-kipler-odakli")).toBe("Odaklı: en zayıf noktada 0,64 mT · düzgünlük 0,62");
  expect(yazi(u, "odak-kipler-en_yuksek")).toBe("Hedefte en yüksek alan: en zayıf noktada 0,95 mT · düzgünlük 0,55");
});

it("IK1: dozu bilinmeyen amaç seçilince doz DEĞİŞMEZ; yalnız bir amacın özeti geldiyse yalnız o satır", () => {
  const dozsuz = { ...KIPLER, en_yuksek: { ...KIPLER.en_yuksek, doz_mT: null, engel: "modelYok" } };
  let u = render(<Pencere odak={odak({ kipler: dozsuz })} onYenidenHesapla={jest.fn()} />);
  fireEvent.press(u.getByTestId("odak-amac-en_yuksek"));
  expect(u.getByTestId("odak-doz-girdi").props.value).toBe("0,99");
  expect(u.getByTestId("ai-onay-kirli")).toBeTruthy(); // doz aynı, YALNIZ amaç değişti → yine kirli (onaylanan = ekrandaki)
  u = render(<Pencere odak={odak({ kipler: { odakli: KIPLER.odakli } })} onYenidenHesapla={jest.fn()} />);
  expect(u.getByTestId("odak-kipler-odakli")).toBeTruthy();
  expect(u.queryByTestId("odak-kipler-en_yuksek")).toBeNull();
});

it("IK1: eski mühür (amaç / karşılaştırma yok) → 'Sürüş amacı: Odaklı', seçici ve karşılaştırma YOK; salt gösterimde en yüksek plan uyarısı", () => {
  const eski = odak({ amac: undefined, kipler: undefined });
  let u = render(<Pencere odak={eski} onYenidenHesapla={jest.fn()} />);
  expect(yazi(u, "odak-amac")).toBe("Sürüş amacı Odaklı");
  expect(u.queryByTestId("odak-amac-odakli")).toBeNull();
  expect(u.queryByTestId("odak-kipler")).toBeNull();
  u = render(<Pencere odak={odak({ amac: "en_yuksek" })} />);
  expect(u.getByTestId("odak-en-yuksek-uyari")).toBeTruthy();
  expect(u.queryByTestId("odak-amac-odakli")).toBeNull();
  expect(u.getByTestId("odak-kipler")).toBeTruthy();
});

it("KRİTİK IK1: konum tazeleme de AMACI gönderir; yeni öneri gelince seçim onunla eşitlenir", () => {
  const tazele = jest.fn();
  const u = render(<Pencere odak={odak()} onYenidenHesapla={jest.fn()} konumEski onKonumTazele={tazele} />);
  fireEvent.press(u.getByTestId("odak-amac-en_yuksek"));
  fireEvent.press(u.getByTestId("odak-konum-tazele"));
  expect(tazele).toHaveBeenCalledWith(1.46, "KUYUCUK", undefined, "en_yuksek");
  u.rerender(
    <Pencere
      odak={odak({ amac: "en_yuksek", doz_mT: 1.458, tavan_mT: 1.458 })}
      onYenidenHesapla={jest.fn()}
      konumEski
      onKonumTazele={tazele}
    />,
  );
  expect(u.getByTestId("odak-amac-en_yuksek").props.accessibilityState).toMatchObject({ checked: true });
  expect(u.queryByTestId("ai-onay-kirli")).toBeNull();
  // haritadan başka kuyu seçildiyse tazeleme o kuyuyu da gönderir (amaçla birlikte)
  fireEvent.press(u.getByTestId("odak-kuyu-C6"));
  laterPress();
  fireEvent.press(u.getByTestId("odak-konum-tazele"));
  expect(tazele).toHaveBeenLastCalledWith(1.46, "KUYUCUK", "C6", "en_yuksek");
});

it("KRİTİK IK1: yeni öneri BAŞKA amaçla gelirse seçim onunla eşitlenir (kirli değil)", () => {
  const u = render(<Pencere odak={odak()} onYenidenHesapla={jest.fn()} />);
  expect(u.getByTestId("odak-amac-odakli").props.accessibilityState).toMatchObject({ checked: true });
  u.rerender(<Pencere odak={odak({ amac: "en_yuksek", doz_mT: 1.458, tavan_mT: 1.458 })} onYenidenHesapla={jest.fn()} />);
  expect(u.getByTestId("odak-amac-en_yuksek").props.accessibilityState).toMatchObject({ checked: true });
  expect(u.queryByTestId("ai-onay-kirli")).toBeNull();
});

it("KRİTİK IK1 EN: amaç adları, karşılaştırma ve uyarı İngilizce", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const u = render(<Pencere odak={odak()} onYenidenHesapla={jest.fn()} />);
  expect(yazi(u, "odak-amac")).toBe("Drive goal Focused");
  expect(yazi(u, "odak-kipler-en_yuksek")).toBe(
    "Highest field at target: 1.46 mT at the target · surroundings 1.64 mT · ratio 0.9×",
  );
  fireEvent.press(u.getByTestId("odak-amac-en_yuksek"));
  expect(yazi(u, "odak-en-yuksek-uyari")).toBe(
    "Highest field at target: the direction is chosen only to maximize the field at the target, ignoring the surroundings — the" +
      " surroundings also receive a strong field and the coils heat up more (at full power all coils run at 50%).",
  );
  expect(JSON.stringify(u.toJSON())).toContain("Both modes (each at its own suggested dose):");
});
