// Author: mertaygn, cglrgrkn
/**
 * TG 3 — geri alınamaz silme onayı: onay düğmesi KIRMIZI, İptal onayla EŞİT boyda ve okunur. Eskiden "Sil" pencere eninde parlak
 * camgöbeği, "İptal" küçük ve soluktu: tehlikeli iş, onaylanması beklenen iş gibi duruyordu.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { Alert, Platform, StyleSheet } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { OnayPenceresiSaglayici } from "@/components/ui/OnayPenceresiSaglayici";
import { platformConfirm } from "@/services/apiClient";
import { setOnayIsleyici } from "@/services/onayKoprusu";
import { colors, touch } from "@/theme/tokens";

const asilOS = Platform.OS;
afterEach(() => { (Platform as { OS: string }).OS = asilOS; setOnayIsleyici(null); });
const stil = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, unknown>;

/** WCAG karşıtlık oranı. */
function oran(a: string, b: string) {
  const l = (h: string) => {
    const [r, g, m] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * m;
  };
  const [x, y] = [l(a), l(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

it.each([[true, colors.dangerStrong], [false, colors.cyan]])("KRİTİK: tehlikeli=%s → onay düğmesinin zemini %s; İptal eşit boyda", async (tehlikeli, zemin) => {
  (Platform as { OS: string }).OS = "web";
  render(<OnayPenceresiSaglayici><></></OnayPenceresiSaglayici>);
  await act(async () => { void platformConfirm("Hasta Sil", "Zeytin silinecek.", "Sil", { tehlikeli }); });
  const onay = stil("onay-penceresi-onay"); const iptal = stil("onay-penceresi-vazgec");
  expect(onay.backgroundColor).toBe(zemin);
  expect([onay.flex, onay.minHeight, onay.paddingVertical]).toEqual([iptal.flex, iptal.minHeight, iptal.paddingVertical]);
  expect(iptal.minHeight).toBeGreaterThanOrEqual(touch.min);
  const yazi = StyleSheet.flatten(screen.getByText("Sil").props.style) as { color: string; fontSize: number };
  const iptalYazi = StyleSheet.flatten(screen.getByText("İptal").props.style) as { color: string; fontSize: number };
  expect(oran(yazi.color, zemin)).toBeGreaterThanOrEqual(4.5);
  expect([iptalYazi.fontSize, iptalYazi.color]).toEqual([yazi.fontSize, colors.text]);
});

it("açıklaması olmayan soruda boş satır çizilmez, düğmeler yine var", async () => {
  (Platform as { OS: string }).OS = "web";
  render(<OnayPenceresiSaglayici><></></OnayPenceresiSaglayici>);
  await act(async () => { void platformConfirm("Çıkılsın mı?", ""); });
  expect(screen.queryByTestId("onay-penceresi-govde")).toBeNull();
  expect(screen.getByTestId("onay-penceresi-onay")).toBeTruthy();
});

it.each([[{ tehlikeli: true }, "destructive"], [undefined, "default"]] as const)("telefon (yerli pencere): seçenek %j → düğme türü %s", async (secenek, tur) => {
  const pencere = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  void platformConfirm("Sil", "Emin misiniz?", "Sil", secenek);
  expect(pencere.mock.calls[0][2]?.map((d) => d.style)).toEqual(["cancel", tur]);
  pencere.mockRestore();
});

it("KAPI: silen / temizleyen / maskeleyen her onay `tehlikeli` ile sorulur (yeni silme düğmesi camgöbeği kalmaz)", () => {
  const kok = join(__dirname, "..", "..", "..");
  const dosyalar: string[] = [];
  const gez = (d: string) => readdirSync(d).forEach((ad) => {
    const p = join(d, ad);
    if (statSync(p).isDirectory()) { if (ad !== "__tests__") gez(p); } else if (/\.tsx?$/.test(ad)) dosyalar.push(p);
  });
  gez(kok);
  const cagrilar = dosyalar.flatMap((p) => {
    const k = readFileSync(p, "utf8");
    return Array.from(k.matchAll(/(?<!function )platformConfirm\(/g), (m) => {
      let derinlik = 0; let i = m.index! + m[0].length - 1;
      do { if (k[i] === "(") derinlik += 1; else if (k[i] === ")") derinlik -= 1; i += 1; } while (derinlik > 0);
      return k.slice(m.index, i);
    });
  });
  const silen = cagrilar.filter((c) => /ortak\.(sil|temizle)"|hepsiniSil|maskeBaslat|anonimBaslat|geriYukleDugme/.test(c));
  expect([cagrilar.length > 25, silen.length]).toEqual([true, 13]);
  expect(silen.filter((c) => !c.includes("tehlikeli: true"))).toEqual([]);
});
