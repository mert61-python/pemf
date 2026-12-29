// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-B17 — telefonda Hakkında'daki firma bilgisi: iki bilgi tek satıra sığmayınca «·» satır sonunda boşta kalıyor, «VKN:» numarasından
 * ayrı satıra düşüyordu. Telefonda her bilgi kendi satırındadır; geniş pencerede yan yana yazar. Etiket numarasından hiçbir ende ayrılmaz.
 */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, connectionQuality: "live" }) }));

import { act, render } from "@testing-library/react-native";
import { AboutPanel } from "@/components/domain/AboutPanel";
import { FIRMA } from "@/config/company";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";

const store = { setItem: async () => undefined };
const NB = "\u00a0";

/** Ekrandaki yazılar, çizildiği gibi satır satır. */
function lines(width: number): string[] {
  jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  const flat = (c: unknown): string => (Array.isArray(c) ? c.map(flat).join("") : c == null || typeof c === "object" ? "" : String(c));
  return render(<AboutPanel device={false} />).UNSAFE_getAllByType(jest.requireActual("react-native").Text).map((n) => flat(n.props.children));
}

afterEach(async () => {
  jest.restoreAllMocks();
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", store); });
});

it.each([
  ["tr", "Tel", "MERSİS", "VKN"],
  ["en", "Phone", "MERSIS", "Tax ID (VKN)"],
] as const)("telefon (%s): her bilgi kendi satırında; satır «·» ile başlamaz, bitmez; etiket numarasından ayrılmaz", async (lang, tel, mersis, vkn) => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec(lang, store); });
  const got = lines(360);
  expect(got).toEqual(expect.arrayContaining([
    `${tel}:${NB}${FIRMA.tel}`, FIRMA.eposta, `${mersis}:${NB}${FIRMA.mersis}`, `${vkn}:${NB}${FIRMA.vkn}`,
  ]));
  expect(got.filter((x) => x.includes("·"))).toEqual([]);
});

it("geniş pencere: ikişer ikişer yan yana, etiketler numarasıyla", () => {
  const got = lines(1440);
  expect(got).toContain(`Tel:${NB}${FIRMA.tel}  ·  ${FIRMA.eposta}`);
  expect(got).toContain(`MERSİS:${NB}${FIRMA.mersis}  ·  VKN:${NB}${FIRMA.vkn}`);
});
