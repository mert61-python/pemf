// Author: mertaygn, cglrgrkn
/**
 * HEKİM ONAY MODALI — XAI SATIRI (Faz 1 kalem 6, 2026-08-26) · Y369.
 *
 * Y369 (sahip 01-12 / 04-12): hocanın EM doz vekil modelleri silindi — backend /ai/pro/propose artık `meta.xaiSensitivity`
 * ("önerilen dozu en çok ne belirledi") göndermez. Eski backend gönderse bile modal satırı GÖSTERMEZ (açıklanan model yok).
 */
import { fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";
import { textOf } from "@/components/ui/__tests__/textOf";

const SPECS = {
  organ_id: 3,
  duration_minutes: 20,
  coil_ids: [1, 2, 3, 4, 5, 6, 7],
  D: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  P: [0, 0, 0, 0, 0, 0, 0],
  e_field: 0.07,
};

const bos = () => {};

/** Y369 öncesi backend'in onay meta'sı — kalkan alanlar (xaiSensitivity / ood) DOLU. */
const ESKI_META = {
  reliability: 0.8,
  method: "aruco_pnp",
  ood: true,
  xaiSensitivity: [
    { feature: "duty_sum", etki: 0.148 },
    { feature: "organ_id", etki: 0.06 },
    { feature: "achieved_B", etki: 0.054, egitim_disi: true },
    { feature: "x", etki: 0, ogrenilmemis: true },
  ],
};

it("KRİTİK (Y369): eski backend meta.xaiSensitivity gönderse de 'Dozu en çok belirleyen' / eğitim dışı / öğrenilmemiş satırları YOK (kedi + araştırma)", () => {
  const durumlar: { specs: typeof SPECS & { model?: string; target_label?: string }; organName?: string }[] = [
    { specs: SPECS, organName: "Karaciğer" },
    { specs: { ...SPECS, model: "fantom", target_label: "Tümör 1" } },
  ];
  for (const { specs, organName } of durumlar) {
    const u = render(
      <AiSpecApprovalModal visible specs={specs} meta={ESKI_META} organName={organName}
        onApprove={bos} onReject={bos} onDismiss={bos} />,
    );
    expect(u.getByLabelText(/^Öneriyi onayla ve (seansı|deneyi) başlat$/)).toBeTruthy(); // ARA DOĞRULAMA: modal çizildi
    for (const yok of [/Dozu en çok belirleyen/, /güç bütçesi/, /hedef alan/, /doku tipi/, /organ seçimi/, /Öğrenilmemiş girdi/, /eğitim aralığı/]) {
      expect(u.queryByText(yok)).toBeNull();
    }
    u.unmount();
  }
});

it("KARŞIT-KANIT: alan yoksa (eski backend / XAI zarif düşüşü) satır GİZLİ", () => {
  const u = render(
    <AiSpecApprovalModal
      visible
      specs={SPECS}
      meta={{ reliability: 0.8 }}
      organName="Karaciğer"
      onApprove={bos}
      onReject={bos}
      onDismiss={bos}
    />,
  );
  expect(u.queryByText(/Dozu en çok belirleyen/)).toBeNull();
});

/**
 * [S5 adım 10 / ekranB-10] ONAY SATIRI SABİT — HASTA GÜVENLİĞİ AKIŞI
 * ------------------------------------------------------------------
 * ÖLÇÜLEN DURUM: kart yüzde tabanlı `maxHeight: "88%"` ile kaydırılamıyordu (Yoga'da çocuklar
 * varsayılan flexShrink:0 → içerik tavanı aşınca TAŞIYOR, kırpılıyor). 8 bobinli öneride ve yatay
 * telefonda (yükseklik 360-430) "Onayla ve Başlat" kartın altında ekran DIŞINDA kalıyordu:
 * "otonom seans onaylanmadan başlamaz" ilkesi doğru çalışıyor ama hekim ONAY VEREMİYORDU.
 *
 * SÖZLEŞME: eylem satırı kaydırma gövdesinin DIŞINDA; onay/red handler'ları değişmedi.
 * ⚠️ MUTASYON: footer tekrar gövdenin içine alınırsa 1. vaka KIRILIR.
 */
const SEKIZ_BOBIN = {
  organ_id: 3,
  duration_minutes: 20,
  coil_ids: [1, 2, 3, 4, 5, 6, 7, 8],
  D: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  P: [0, 45, 90, 135, 180, 225, 270, 315],
  e_field: 0.07,
};

it("KRİTİK: 'Onayla ve Başlat' kaydırma gövdesinin DIŞINDA (kısa ekranda hep görünür)", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={SEKIZ_BOBIN} organName="Karaciğer"
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  const govde = u.getByTestId("ai-onay-govde");
  expect(within(govde).queryByLabelText("Öneriyi onayla ve seansı başlat")).toBeNull();
  expect(u.getByLabelText("Öneriyi onayla ve seansı başlat")).toBeTruthy();
});

it("KRİTİK: onay düğmesi hâlâ onApprove'u çağırıyor (yerleşim değişti, akış değişmedi)", () => {
  let onaylandi = 0;
  const u = render(
    <AiSpecApprovalModal visible specs={SEKIZ_BOBIN} organName="Karaciğer"
      onApprove={() => { onaylandi += 1; }} onReject={bos} onDismiss={bos} />,
  );
  fireEvent.press(u.getByLabelText("Öneriyi onayla ve seansı başlat"));
  expect(onaylandi).toBe(1);
});

it("red gerekçesi alanı da eylem satırında kalır (klavye açıkken erişilir)", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={SEKIZ_BOBIN} organName="Karaciğer"
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  fireEvent.press(u.getByLabelText("Öneriyi reddet"));
  const govde = u.getByTestId("ai-onay-govde");
  expect(u.getByLabelText("Red gerekçesi")).toBeTruthy();
  expect(within(govde).queryByLabelText("Red gerekçesi")).toBeNull();
});

it("8 bobinin tamamı tabloda listelenir (iç kaydırıcı kaldırıldı, satır kaybı yok)", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={SEKIZ_BOBIN} organName="Karaciğer"
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  expect(textOf(u.getByTestId("ai-onay-duty"))).toBe(`Bobin duty (%) ${SEKIZ_BOBIN.D.map((x) => String(Math.round(x * 100))).join(" · ")}`);
  expect(textOf(u.getByTestId("ai-onay-faz"))).toBe(`Faz (°) ${SEKIZ_BOBIN.P.join(" · ")}`);
  expect(SEKIZ_BOBIN.P).toHaveLength(8);
  expect(u.getByText("Sürülen bobin")).toBeTruthy();
});

/**
 * ARAŞTIRMA ÖNERİSİ (Faz 3, 2026-09-09) — fantom/petri onay ekranı.
 *
 * ⚠️ Model MÜHÜRDEN (`specs.model`) okunur, panelin o anki seçiminden DEĞİL: onay ekranı gerçekten
 * neyin onaylandığını göstermek zorundadır ("fantom önerisini onaylat, kediyi başlat" imkânsız).
 */
const FANTOM = {
  organ_id: 2,
  duration_minutes: 15,
  coil_ids: [1, 2, 3, 4, 5, 6, 7],
  D: [0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4],
  P: [0, 0, 0, 0, 0, 0, 0],
  e_field: 0.13,
  model: "fantom",
  target_label: "Tümör 2",
};

it("KRİTİK: araştırma önerisinde başlık MODEL + HEDEF, alt satırda 'araştırma amaçlı'", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={FANTOM} meta={{ reliability: 0.8, method: "aruco_pnp" }}
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  expect(u.getByText("Deney önerisi — Fantom Tümör · Tümör 2")).toBeTruthy();
  expect(u.getByText("Araştırma amaçlı model tahmini")).toBeTruthy();
  // 'Organ' etiketi araştırmada YANILTICI: hedef bir tümör odağıdır.
  expect(u.queryByText("Organ")).toBeNull();
  expect(u.getByText("Tümör")).toBeTruthy();
  expect(u.getByText("Tümör 2")).toBeTruthy();
});

it("KRİTİK: konum Türkçe ondalıkla; Y369: eski e_cancer / e_healthy gelse de 'Tahmini alan' (göreli E) satırı YOK", () => {
  // Y369 öncesi mühür: hedef / çevre göreli E'si dolu (hoca modelinin birimsiz E'si) — artık hesaplanmıyor, gösterilmez.
  const eskiMuhur = { ...FANTOM, e_cancer: 0.13, e_healthy: 0.06 };
  const u = render(
    <AiSpecApprovalModal visible specs={eskiMuhur}
      meta={{ reliability: 0.8, method: "aruco_pnp", x_mm: -42.5, y_mm: 7.25, z_mm: 0 }}
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac")); // UX-037 (G5b-3b): konum araştırmada "Ayrıntılar ▸" katında
  expect(textOf(u.getByTestId("ai-onay-konum"))).toBe("Konum (mm) x -42,5 · y 7,3 · z 0,0");
  expect(u.queryByText(/Tahmini alan/)).toBeNull();
  expect(u.queryByText(/hedefte|çevrede/)).toBeNull();
});

it("KRİTİK: kabin işareti rozeti görünür; Y369: eski `ood` gelse de eğitim aralığı uyarısı YOK", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={FANTOM} meta={ESKI_META}
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac")); // UX-037 (G5b-3b): konum rozeti araştırmada "Ayrıntılar ▸" katında
  expect(u.getByText(/kabin işaretiyle doğrulandı/)).toBeTruthy();
  expect(u.queryByText(/eğitim aralığı dışında olabilir/)).toBeNull();
});

it("KRİTİK: petri önerisinde sınıf ayrımı çekincesi YAZILI (fantomda yok)", () => {
  const petri = { ...FANTOM, model: "petri", target_label: "Kuyu 3 · Kanserli" };
  const u = render(
    <AiSpecApprovalModal visible specs={petri} meta={{ reliability: 0.8, method: "aruco_pnp" }}
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  expect(u.getByText(/Kanserli\/sağlıklı ayrımı bu modelde sınırlı doğrulanmıştır/)).toBeTruthy();
  const f = render(
    <AiSpecApprovalModal visible specs={FANTOM} meta={{ reliability: 0.8, method: "aruco_pnp" }}
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  expect(f.queryByText(/Kanserli\/sağlıklı ayrımı/)).toBeNull();
});

it("KARŞIT-KANIT: kedi önerisi (model alanı YOK) klinik görünümde; hep 0 olan 'E (öngörü)' kutusu yok (Y764)", () => {
  const u = render(
    <AiSpecApprovalModal visible specs={SPECS} meta={{ reliability: 0.8 }} organName="Karaciğer"
      onApprove={bos} onReject={bos} onDismiss={bos} />,
  );
  expect(u.getByText("Seans önerisi")).toBeTruthy();
  expect(u.getByText("Organ")).toBeTruthy();
  // Öneri yolu bu alanı doldurmaz (sunucu her zaman 0 yazar): "E (öngörü) 0.0000" hekime "alan yok" diye okunuyordu.
  expect(u.queryByText("E (öngörü)")).toBeNull();
  expect(u.queryByText(/^\d+[.,]\d{4}$/)).toBeNull(); // dört ondalıklı alan sayısı hiçbir kutuda yok
  expect(u.queryByText("Araştırma amaçlı model tahmini")).toBeNull();
  expect(u.queryByText(/Tahmini alan/)).toBeNull();
  expect(u.queryByText(/kabin işareti/)).toBeNull();
});
