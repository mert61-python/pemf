// Author: mertaygn, cglrgrkn
/**
 * DT (istem 100 · Y440) — davranış testlerinin ARAYÜZ yarısı için ortak aparat (jest toplamaz: `.test` eki yok).
 *
 * SAHTE EN ALT KATTA: yalnız `fetch` (ağ). `apiClient` (apiPost / apiGet, zaman aşımı, başlıklar, gövde ayrıştırma),
 * `useSessionControl`, `emergencyStop` ve ekran bileşenleri GERÇEK koşar → giden İSTEK GÖVDESİ, ortak sözleşme fikstürüyle
 * (`__fixtures__/behavior/<akış>.json`) karşılaştırılır. Aynı fikstürü pytest yarısı GERÇEK uca gönderip karta giden baytları sınar.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

export const ADRES = "http://192.168.1.50:8123/api"; // LAN (düz-HTTP kapısı izinli); fetch sahte — gerçek ağ YOK

export type Istek = { yol: string; yontem: string; govde: unknown };
type Yanit = { durum?: number; govde?: unknown };
type Yonlendirici = (yol: string, govde: unknown, yontem: string) => Yanit | undefined;

export const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

/** `global.fetch`'i kaydedici yapar. `yonlendirici` yol için yanıt verir; vermezse 200 + BOŞ gövde (apiClient → çağıranın
 *  varsayılanı; gerçek sunucuda olmayan alan uydurulmaz). */
export function sahteAg(yonlendirici: Yonlendirici = () => undefined) {
  const istekler: Istek[] = [];
  const fetchSahte = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const yol = String(url).replace(ADRES, "");
    const yontem = init?.method ?? "GET";
    const govde = init?.body !== undefined ? JSON.parse(init.body) : undefined;
    istekler.push({ yol, yontem, govde });
    const y = yonlendirici(yol, govde, yontem) ?? {};
    const durum = y.durum ?? 200;
    const metin = y.govde === undefined ? "" : JSON.stringify(y.govde);
    return {
      ok: durum >= 200 && durum < 300,
      status: durum,
      headers: { get: () => null },
      text: async () => metin,
      json: async () => JSON.parse(metin),
    };
  });
  (global as unknown as { fetch: unknown }).fetch = fetchSahte;
  return {
    istekler,
    /** Yalnız POST gövdeleri, verilen yol için. */
    gonderilen: (yol: string) => istekler.filter((i) => i.yontem === "POST" && i.yol === yol).map((i) => i.govde),
    postYollari: () => istekler.filter((i) => i.yontem === "POST").map((i) => i.yol),
  };
}

type Satir = { frekans?: string; duty?: string; faz?: string; sure_dk?: string };
export type Girdi = { ust_satir?: Satir; kartlar?: Record<string, Satir>; dugme: string };

const ALANLAR: [keyof Satir, string][] = [
  ["frekans", "kontrol.panel.frekansHz"],
  ["duty", "kontrol.panel.dutyYuzde"],
  ["faz", "kontrol.panel.fazDerece"],
  ["sure_dk", "kontrol.panel.sureDk"],
];

/** Kullanıcı gibi yaz: ÖNCE üst satır (Toplu Uygulama — etiket sırası 0), SONRA bobin N kartı (etiket sırası N). Üst satır
 *  değişince kartlar onu izler; bu yüzden sıra kullanıcının sırasıdır. */
export async function girdiyiYaz(u: ReturnType<typeof render>, g: Girdi) {
  const yaz = async (sira: number, s: Satir) => {
    for (const [alan, etiket] of ALANLAR) {
      const deger = s[alan];
      if (deger === undefined) continue;
      const kutu = u.getAllByLabelText(anyCoil(T(etiket)))[sira];
      await act(async () => { fireEvent.changeText(kutu, deger); });
    }
  };
  if (g.ust_satir) await yaz(0, g.ust_satir);
  for (const [bobin, s] of Object.entries(g.kartlar ?? {})) await yaz(Number(bobin), s);
}

/** Ekranda `anahtar` metinli düğmeye bas; aynı metinden birden çok varsa `sira`ıncısı (0 = ekranda ilk görünen). */
export async function bas(u: ReturnType<typeof render>, anahtar: string, sira = 0) {
  laterPress(); // her basış ayrı ve bilinçli: aynı düğmeye çift dokunuş koruması devreye girmesin
  const yazan = u.queryAllByText(T(anahtar));
  // Telefonda sekme kısa adını yazar; tam ad sesli okumadadır.
  await act(async () => { fireEvent.press(yazan.length ? yazan[sira] : u.getAllByLabelText(anyCoil(T(anahtar)))[sira]); });
  await act(async () => {}); // apiPost zincirinin mikro görevleri
}

/** Erişilebilirlik etiketiyle (ekran okuyucunun okuduğu) `sira`ıncı düğmeye bas — bobin kartları: sıra = bobin − 1. */
export async function etiketeBas(u: ReturnType<typeof render>, anahtar: string, sira: number) {
  await act(async () => { fireEvent.press(u.getAllByLabelText(anyCoil(T(anahtar)))[sira]); });
  await act(async () => {});
}
