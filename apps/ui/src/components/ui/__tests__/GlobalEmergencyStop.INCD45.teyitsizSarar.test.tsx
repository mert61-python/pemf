// Author: mertaygn, cglrgrkn
/**
 * INC-D-45 (Y658 · YÜKSEK, yayını tıkar — erken inceleme D:G5-S PLT-1 / GY-2) · KRİTİK — teyitsiz ACİL DURDUR etiketi telefonda KESİLMEZ
 * =====================================================================================================================================
 * KUSUR: UX-011 (de43430f) teyitsiz etiketi "🚨 ACİL DURDUR (cihaz durduğunu bildirmedi)" / "🚨 EMERGENCY STOP (device did not confirm the
 * stop)" yaptı; YÜZEN çubuk (menü altı olmayan kip: telefon dikey, yatay compact, ray) hâlâ `numberOfLines={1} adjustsFontSizeToFit`.
 * Telefon da react-native-web'dir (tokens.ts) ve web `adjustsFontSizeToFit` UYGULAMAZ → tek satır CSS `text-overflow: ellipsis` olur:
 * 360 px'te "🚨 ACİL DURDUR (cihaz durduğunu …" — olumsuzluğu taşıyan "bildirmedi" düşer, metin TERSİNE okunabilir (sahip Y222: mobilde ACİL
 * DURDUR yazısı KESİLMEZ). Karşılama / Giriş / HesapMenusu / MobileUpdateGate de aynı yüzen çubuğu çizer.
 *
 * SÖZLEŞME (görünme koşulu, basış, STOP yolu, kabuk yerleşimi DEĞİŞMEZ — yalnız metin satırı): HER kipte (yüzen · compact · ray · menü altı)
 * ve HER etiket durumunda (teyitsiz · bağlantı yok · N bobin · durduruluyor) metin KISALTILMAZ (tam kritik metin), satır SINIRI YOK ve
 * küçültme YOK (iki yüzey — yerel / web — aynı davransın) → dar ekranda ortalı İKİNCİ satıra iner; düğme sabit yükseklik / taşma kırpması
 * TAŞIMAZ (yalnız `minHeight` — satır eklendikçe büyür). Metni kısaltmak yerine sarma (UX-011 kararı, K-5 anlam AYNEN).
 *
 * SIĞMA ÖLÇÜSÜ (320 / 360 px, TR + EN): jest'te düzen motoru yok → kaba ama TUTUCU ölçü: her harf kalın 800'de en geniş harf payıyla
 * (0,78 em) + harf aralığı; emoji 1,3 em. İddia: (a) hiçbir SÖZCÜK düğmenin iç genişliğini aşmaz (sarılınca sözcük içinden kesilmez /
 * yatay taşmaz) · (b) açgözlü satır kırmayla teyitsiz etiket ≤ 3 satır. Kap / iç boşluk / üst genişlik / punto ÇİZİLEN bileşenden okunur
 * (INC-D-53 G6a-6: sabit yazılınca stil daralması yeşil kalıyordu); compact kip (yatay telefon, en dar düğme) de ölçülür. Gerçek ekran: TELEFONDA-BAK-d (INC-D-45).
 *
 * ⚠️ MUTASYON: yüzen dalda `numberOfLines={1}` (ya da 2) geri gelirse 1. vaka · `adjustsFontSizeToFit` geri gelirse 1. vaka · metin
 * kısaltılırsa (anahtar / slice) tam eşleşme · `textAlign` kalkarsa ortalama vakası · düğmeye `height` / `overflow:hidden` eklenirse 3. vaka KIRILIR.
 */
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot, haveRealData: true }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockBelirsiz = false;
jest.mock("@/hooks/useStmBelirsiz", () => ({ useStmBelirsiz: () => mockBelirsiz }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn(() => new Promise(() => undefined)) }));
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/UstKatman", () => ({ UstKatman: ({ children }: { children: unknown }) => children }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { kritikMetin } from "@/i18n/kritik";
import { MAX_FONT_SCALE, OLCEK } from "@/theme/tokens";

const depo = { setItem: async () => undefined };

const TEYITSIZ = {
  stm: "online",
  coils: [{ id: 1, running: false, connected: true }],
  estopTeyit: { teyitli: false, calisiyordu: true, zaman: "2026-12-23T21:00:00" },
};
const BOBIN = { stm: "online", coils: [{ id: 1, running: true, connected: true }, { id: 2, running: true, connected: true }] };

/** Kipler: yüzen (telefon dikey, Y221 profil ekranı) · compact (yatay telefon) · ray (yan telefon / tablet) · menü altı (masaüstü). */
const KIPLER: [string, Record<string, unknown>][] = [
  ["yüzen", {}],
  ["compact", { compact: true }],
  ["ray", { sol: 84, compact: true }],
  ["menü altı", { sol: 12, genislik: 216 }],
];

beforeEach(() => {
  mockBelirsiz = false;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function dil(d: "tr" | "en") {
  __bayrakTestiAyarla(d === "en" ? true : null);
  await act(async () => {
    await dilSec(d, depo);
  });
}

function metinProplari(u: ReturnType<typeof render>, tam: string) {
  const el = u.getByText(tam); // TAM metin — kısaltılmış / farklı anahtar eşleşmez
  return { props: el.props as Record<string, unknown>, stil: StyleSheet.flatten(el.props.style) as Record<string, unknown> };
}

describe.each(["tr", "en"] as const)("INC-D-45 (%s) — etiket her kipte SARAR, kesilmez", (d) => {
  it.each(KIPLER)("KRİTİK: %s kipinde teyitsiz etiket TAM metin, satır sınırı / küçültme YOK, ortalı", async (_ad, prop) => {
    await dil(d);
    mockSnapshot = TEYITSIZ;
    const u = render(<GlobalEmergencyStop {...prop} />);
    const tam = kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz");
    expect(tam).toContain(d === "tr" ? "bildirmedi" : "did not confirm"); // olumsuzluk metinde (anlam AYNEN, K-5)
    const { props, stil } = metinProplari(u, tam);
    expect(props.numberOfLines).toBeUndefined();
    expect(props.adjustsFontSizeToFit).toBeFalsy();
    expect(stil.textAlign).toBe("center"); // ikinci satır ortalı iner
  });

  it("öteki etiket durumları da (bağlantı yok · N bobin · durduruluyor) yüzen çubukta satır sınırsız", async () => {
    await dil(d);
    mockSnapshot = { ...BOBIN, coils: [{ id: 1, running: false, connected: false }] };
    mockBelirsiz = true;
    let u = render(<GlobalEmergencyStop />);
    expect(metinProplari(u, kritikMetin("guvenlik.acilDurdur.dugmeBaglantiYok")).props.numberOfLines).toBeUndefined();
    u.unmount();
    mockBelirsiz = false;
    mockSnapshot = BOBIN;
    u = render(<GlobalEmergencyStop compact />);
    const bobin = kritikMetin("guvenlik.acilDurdur.dugmeBobin", { count: 2 });
    expect(metinProplari(u, bobin).props.numberOfLines).toBeUndefined();
    await act(async () => {
      fireEvent.press(u.getByLabelText(kritikMetin("guvenlik.acilDurdur.erisimEtiketi")));
    });
    const p = metinProplari(u, kritikMetin("guvenlik.acilDurdur.durduruluyor")).props;
    expect(p.numberOfLines).toBeUndefined();
    expect(p.adjustsFontSizeToFit).toBeFalsy();
  });
});

describe("INC-D-45 — düğme satır eklendikçe BÜYÜR (sabit yükseklik / kırpma yok)", () => {
  it.each(KIPLER)("%s kipinde düğmede height / maxHeight / overflow:hidden YOK, minHeight ≥ 44", (_ad, prop) => {
    mockSnapshot = TEYITSIZ;
    const u = render(<GlobalEmergencyStop {...prop} />);
    const st = StyleSheet.flatten(u.getByTestId("acil-durdur-cubugu").props.style) as Record<string, unknown>;
    expect(st.height).toBeUndefined();
    expect(st.maxHeight).toBeUndefined();
    expect(st.overflow).not.toBe("hidden");
    expect(Number(st.minHeight)).toBeGreaterThanOrEqual(44);
  });
});

// ── SIĞMA ÖLÇÜSÜ (kaba, tutucu) ─────────────────────────────────────────────────────────────────────────────────────────────────
const EN_GENIS_HARF_EM = 0.78; // kalın 800 büyük harf / geniş küçük harf üst sınırı (Inter / Roboto ≈ 0,62–0,74 em)
const EMOJI_EM = 1.3;
function sozcukPx(s: string, punto: number, aralik: number): number {
  let px = 0;
  for (const h of Array.from(s)) px += (/\p{Extended_Pictographic}/u.test(h) ? EMOJI_EM : EN_GENIS_HARF_EM) * punto + aralik;
  return px;
}
function satirSayisi(metin: string, genislik: number, punto: number, aralik: number): number {
  const bosluk = 0.3 * punto + aralik;
  let satir = 1;
  let dolu = 0;
  for (const s of metin.split(" ")) {
    const w = sozcukPx(s, punto, aralik);
    if (dolu === 0) dolu = w;
    else if (dolu + bosluk + w <= genislik) dolu += bosluk + w;
    else {
      satir += 1;
      dolu = w;
    }
  }
  return satir;
}

describe.each([320, 360])("INC-D-45 sığma ölçüsü — %i px telefon", (ekran) => {
  it.each([
    ["tr", "yüzen", {}],
    ["en", "yüzen", {}],
    ["tr", "compact", { compact: true }],
    ["en", "compact", { compact: true }],
  ] as const)("%s %s: hiçbir sözcük iç genişliği aşmaz, teyitsiz etiket ≤ 3 satır", async (d, _kip, prop) => {
    await dil(d);
    mockSnapshot = TEYITSIZ;
    const u = render(<GlobalEmergencyStop {...prop} />);
    const tam = kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz");
    const dugme = u.getByTestId("acil-durdur-cubugu");
    const st = StyleSheet.flatten(dugme.props.style) as Record<string, number>;
    const kap = StyleSheet.flatten(u.UNSAFE_getByProps({ pointerEvents: "box-none" }).props.style) as Record<string, number>;
    const yazi = metinProplari(u, tam).stil as Record<string, number>;
    // Bileşenin ölçeği geri alınır (320 px'te 0,85 alt sınırı) → ölçeksiz değerler: iç genişlik AZ, punto ÇOK sayılır (tutucu).
    const ham = (x: number) => x / OLCEK;
    const kapGenisligi = ekran - ham(kap.left) - ham(kap.right);
    const ic = Math.min(kapGenisligi, ham(st.maxWidth)) - 2 * ham(st.paddingHorizontal) - 2 * st.borderWidth;
    expect(ic).toBeGreaterThan(200);
    const punto = Math.max(15, ham(yazi.fontSize)) * MAX_FONT_SCALE; // erişilebilirlik büyütmesi dahil
    for (const s of tam.split(" ")) expect(sozcukPx(s, punto, yazi.letterSpacing)).toBeLessThan(ic);
    expect(satirSayisi(tam, ic, punto, yazi.letterSpacing)).toBeLessThanOrEqual(3);
  });
});
