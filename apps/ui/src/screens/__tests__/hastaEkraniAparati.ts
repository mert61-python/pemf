// Author: mertaygn, cglrgrkn
/** R243 E:G5-H — Hastalar ekranı testlerinin ORTAK yardımcıları (sahteler her test dosyasında; burada yalnız saf yardımcılar). */
import { act } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

export const VET = { userMode: "veterinarian", isExpert: true, isResearcher: false };
export const SAHIP = { userMode: "pet_owner", isExpert: false, isResearcher: false };
export const ARASTIRMA = { userMode: "researcher", isExpert: false, isResearcher: true };
export type Kip = typeof VET;

export type Hasta = Record<string, string>;
export const HASTA = (id: string, ad: string, ek: Hasta = {}): Hasta => ({
  id, name: ad, species: "Kedi", breed: "Tekir", age: "3", weight: "4", owner: "Ayşe", vet_contact: "", owner_email: "", operator_email: "a@x.com",
  ...ek,
});

export const stil = (el: { props: { style?: unknown } }) => (StyleSheet.flatten(el.props.style as never) ?? {}) as Record<string, unknown>;
export type Dugum = { props: { style?: unknown }; parent: Dugum | null };
/** Test ağacı düğümü (`root.findAll` süzgeci için en küçük tip — react-test-renderer tipleri kurulu değil). */
export type AgacDugumu = { type: unknown; props: { style?: unknown; onPress?: unknown; [k: string]: unknown } };
/** Düğümden yukarı, koşulu sağlayan İLK ata (yoksa null). */
export function ata(d: Dugum, kosul: (s: Record<string, unknown>) => boolean): Dugum | null {
  for (let n: Dugum | null = d; n; n = n.parent) if (n.props?.style && kosul(stil(n))) return n;
  return null;
}
/** Button'ın 400 ms çift-tık koruması (aynı eylem) ardışık basışı yutar → basışlar arası bekle. */
export const ciftTikPayi = () => act(async () => { await new Promise((c) => setTimeout(c, 450)); });
export const yukseklikTabani = (el: { props: { style?: unknown } }) => {
  const s = stil(el);
  return Math.max(Number(s.minHeight ?? 0), Number(s.height ?? 0));
};

function luminans(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG göreli parlaklık oranı. */
export const kontrast = (a: string, b: string) => {
  const [x, y] = [luminans(a), luminans(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
