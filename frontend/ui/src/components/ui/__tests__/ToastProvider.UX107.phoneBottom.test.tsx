// Author: mertaygn, cglrgrkn
/**
 * UX-107 (istem 134 UX2, telefon) — başarı iletisi (tost) telefonda BAŞLIĞIN TAMAMINI 4 sn örtüyordu: zil / dişli / profil dokunulamıyordu.
 * KARAR (LISTE §2): telefonda tost ALTTA, alt menünün üstünde; yüzen ACİL DURDUR çubuğu çiziliyse onun da ÜSTÜNDE (çubuğu örtmez).
 * Masaüstü / rayda (alt menü yok) tost üstte kalır.
 * Göz bulgusu R2-5 / R2-6: çubuk yokken de yeri boş bırakıldığı için ileti ekranın ortasında, basılacak düğmenin ve yazılan kutunun üstünde
 * duruyordu; açık menünün başlığını da örtüyordu → çubuk yokken alt menünün hemen üstünde, pencere açıkken ekranın üstünde.
 * SÖZLEŞME: alt menü kabuğunda (shellKind "bottom") `bottom` = güvenli alan + alt menü + boşluk (+ çubuğun boyu + boşluk), `top` YOK; giriş /
 * çıkış kayması aşağıdan. Öteki kabuklarda eski `top` konumu AYNEN.
 */
import React from "react";
import { Animated, Platform, StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";
import { rs, spacing, touch } from "@/theme/tokens";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 30, bottom: 20, left: 0, right: 0 }),
}));
let mockKlavye = { acik: false, yukseklik: 0 };
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => mockKlavye }));
let mockKabuk: "bottom" | "rail" | "sidebar" = "bottom";
let mockKisa = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    const taban = mockKabuk === "sidebar" ? m.sahteMasaustu() : mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
    return { ...taban, isShort: mockKisa };
  },
}));

import { openWindow, useReportFloatingStop } from "@/components/ui/openWindows";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";

let goster: ReturnType<typeof useToast>["showToast"];
function Tuketici() {
  goster = useToast().showToast;
  return null;
}

/** Yüzen ACİL DURDUR'un bildirdiği yükseklik (0: çizili değil). */
let cubuk = 0;
const CUBUK = {};
function Cubuk({ boy }: { boy: number }) {
  useReportFloatingStop(CUBUK, boy);
  return null;
}

function konum() {
  const u = render(
    <ToastProvider>
      <Tuketici />
      <Cubuk boy={cubuk} />
    </ToastProvider>,
  );
  act(() => goster("Kaydedildi", "success"));
  type Dugum = { parent?: unknown; props?: { style?: unknown } };
  let n: Dugum | undefined = u.getByText("Kaydedildi") as unknown as Dugum;
  for (let i = 0; i < 10 && n; i++) {
    const st = StyleSheet.flatten(n.props?.style as never) as Record<string, number | string> | undefined;
    if (st && st.position === "absolute") return st;
    n = n.parent as typeof n;
  }
  throw new Error("tost kabı bulunamadı");
}

beforeEach(() => {
  mockKabuk = "bottom";
  mockKisa = false;
  mockKlavye = { acik: false, yukseklik: 0 };
  cubuk = 0;
});

describe("UX-107 — telefonda tost altta, alt menünün ve ACİL DURDUR yerinin üstünde", () => {
  it("KRİTİK: alt menü kabuğunda tost ALTTA (başlığı örtmez) — top YOK", () => {
    const st = konum();
    expect(st.top).toBeUndefined();
    expect(st.bottom).toBe(20 + rs(76) + spacing.md);
  });

  it.each([Math.max(touch.min, rs(52)), 90])("KRİTİK: yüzen ACİL DURDUR çiziliyken (%s px) ileti onun ÜSTÜNDE", (boy) => {
    cubuk = boy;
    expect(konum().bottom).toBe(20 + rs(76) + boy + 2 * spacing.md);
  });

  it("KRİTİK: pencere açıkken ileti ekranın üstünde (menünün başlığını, yazılan kutuyu örtmez); kapanınca alta döner", () => {
    jest.replaceProperty(Platform, "OS", "web"); // telefon uygulamasında aynı ileti pencerenin içinde çizilir (ModalToast.GK6)
    let kapat = () => {};
    act(() => { kapat = openWindow({}); });
    const st = konum();
    act(() => kapat());
    expect([st.top, st.bottom]).toEqual([30 + spacing.md, undefined]);
    expect(konum().top).toBeUndefined();
    jest.restoreAllMocks();
  });

  it("kısa ekranda (alçak alt menü) aynı kural, alt menü payı rs(60)", () => {
    mockKisa = true;
    expect(konum().bottom).toBe(20 + rs(60) + spacing.md);
  });

  it("KRİTİK: giriş kayması aşağıdan (+spacing.md → 0; INC-A-1: ACİL DURDUR çubuğuna binmez), üstten değil", () => {
    const deger = jest.spyOn(Animated.Value.prototype, "setValue");
    konum();
    expect(deger.mock.calls.map((c) => c[0])).toContain(spacing.md);
    expect(deger.mock.calls.map((c) => c[0])).not.toContain(-20);
    deger.mockRestore();
  });

  it.each(["sidebar", "rail"] as const)("KARŞIT: %s kabuğunda tost üstte (eski konum AYNEN)", (k) => {
    mockKabuk = k;
    const st = konum();
    expect(st.top).toBe(30 + spacing.md);
    expect(st.bottom).toBeUndefined();
  });
});

// INC-A-2 (erken inceleme A-G5K-2 dogruluk + test + A-PLT-1, ORTA · UX-107): APK kenardan kenara (Android 11+) pencere klavyeyle DARALMAZ;
// kabuk ACİL DURDUR'u klavyenin ÜSTÜNE taşır ama tost sabit alt ofsette kalıp ≈ 300 px'lik klavyenin ARKASINDA çiziliyordu (eski üst konum
// klavye açıkken de görünürdü — gerileme). Tost da klavyeyi sayar: klavye açıkken alt menü payının YERİNE klavye yüksekliği (kabukla aynı kural).
describe("INC-A-2 — klavye açıkken alttaki tost klavyenin ve ACİL DURDUR'un ÜSTÜNDE", () => {
  // Android'in bildirdiği yükseklik gezinme çubuğunu saymaz, iPhone'unki alt güvenli alanı (20) sayar: ikisinde de tost klavyenin hemen üstünde (GE-5).
  it.each([["android", 20 + 300], ["ios", 300]] as const)("KRİTİK (%s): klavye açık (300 px) → bottom = klavyenin üst kenarı + ACİL DURDUR yeri + 2 boşluk", (os, keyboardTop) => {
    const real = Platform.OS;
    (Platform as { OS: string }).OS = os;
    try {
      mockKlavye = { acik: true, yukseklik: 300 };
      cubuk = Math.max(touch.min, rs(52));
      expect(konum().bottom).toBe(keyboardTop + Math.max(touch.min, rs(52)) + 2 * spacing.md);
    } finally {
      (Platform as { OS: string }).OS = real;
    }
  });

  it("KARŞIT: rayda klavye açıkken de tost üstte (eski konum AYNEN)", () => {
    mockKabuk = "rail";
    mockKlavye = { acik: true, yukseklik: 300 };
    const st = konum();
    expect(st.top).toBe(30 + spacing.md);
    expect(st.bottom).toBeUndefined();
  });
});

// INC-A-8: `showToast` gösterip göstermediğini döner — hata tostu görünürken info / success YUTULUR (false), çağıran buna göre davranır.
describe("INC-A-8 — showToast gösterildi mi döner", () => {
  it("tür verilmezse 'info' (varsayılan) ve gösterildi → true", () => {
    render(
      <ToastProvider>
        <Tuketici />
      </ToastProvider>,
    );
    let sonuc: unknown;
    act(() => {
      sonuc = goster("Bilgi");
    });
    expect(sonuc).toBe(true);
  });

  it("hata tostu varken info → false (yutuldu); yeni hata → true", () => {
    render(
      <ToastProvider>
        <Tuketici />
      </ToastProvider>,
    );
    let sonuc: unknown;
    act(() => {
      sonuc = goster("Kaydedildi", "info");
    });
    expect(sonuc).toBe(true);
    act(() => {
      sonuc = goster("Sunucu hatası", "error");
    });
    expect(sonuc).toBe(true);
    act(() => {
      sonuc = goster("Çıkmak için geri tuşuna tekrar basın", "info");
    });
    expect(sonuc).toBe(false);
  });
});
