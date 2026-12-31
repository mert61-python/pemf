// Author: mertaygn, cglrgrkn
/** «Modüllerim»: her modülün durumu, bitiş günü ve nedeni; bilgi geç gelince, internetsizken ve okunamayınca ne yazdığı (2.4.5 · Y839). */
import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { MyModulesPanel } from "@/components/domain/MyModulesPanel";
import { AccessContext, type AccessContextValue } from "@/context/AccessContext";
import { readAccess } from "@/services/accessInfo";
import { accessBody, lockOf } from "@/services/__tests__/accessBody";
import { tarihSaatMetni } from "@/utils/dateFormat";
import { setWindow } from "./windowSize";

let mockPhone = false;
jest.mock("@/hooks/useDesign", () => {
  const { getDesign } = jest.requireActual("@/theme/design");
  const design = () => getDesign({ phone: mockPhone, owner: false, large: false });
  return { useDesign: design, useDesignStyles: (factory: (d: unknown) => unknown) => factory(design()) };
});

const refresh = jest.fn(async () => undefined);
const READ_AT = tarihSaatMetni("2027-03-01T08:00:00+00:00");
type Body = Parameters<typeof accessBody>[0];
let set: (body: Body | null, state?: Partial<AccessContextValue>) => void;
function Holder({ body, state }: { body: Body | null; state?: Partial<AccessContextValue> }) {
  const [now, setNow] = React.useState({ body, state });
  set = (b, st) => act(() => setNow({ body: b, state: st }));
  const value: AccessContextValue = { on: true, view: now.body ? readAccess(accessBody(now.body)) : null, failed: false, loading: false, refresh, refreshIfStale: jest.fn(), ...now.state };
  return <AccessContext.Provider value={value}><MyModulesPanel /></AccessContext.Provider>;
}
const draw = (body: Body | null, state?: Partial<AccessContextValue>) => render(<Holder body={body} state={state} />);
type Ui = ReturnType<typeof draw>;
const row = (u: Ui, id: string) => within(u.getByTestId(`modul-${id}`)).getAllByText(/./).map((n) => n.props.children as string);
beforeEach(() => { mockPhone = false; refresh.mockClear(); jest.useFakeTimers(); jest.setSystemTime(new Date(2027, 2, 1, 11)); });
afterEach(() => jest.useRealTimers());

it("sekiz modülün hepsi yazar: süresiz, bitiş günlü, ek sürede, süresi bitmiş, klinikte yok, kişiye açılmamış", () => {
  const u = draw({
    grace_days: 10, until: { "ai-pro-kedi": "2027-12-31", simulasyon: "2027-02-25", "on-degerlendirme": "2027-03-01" },
    locks: { bobrek: lockOf("module_not_licensed", "expired", "2026-12-01"), yara: lockOf("module_not_licensed", "clinic_not_licensed"), "petri-fantom": lockOf("module_not_licensed", "user_not_granted") },
  });
  expect(row(u, "seans")).toEqual(["Seans yönetimi", "Süresiz", "Açık"]);
  expect(row(u, "ai-pro-kedi")).toEqual(["AI Pro (kedi)", "31.12.2027 gününe kadar", "Açık"]);
  expect(row(u, "on-degerlendirme")[1]).toBe("01.03.2027 gününe kadar"); // son gün hâlâ süresinin içinde
  expect(row(u, "simulasyon")).toEqual(["Simülasyon", "Süresi 25.02.2027 günü bitti, 07.03.2027 gününe kadar açık kalır. Uzatılması için klinik yöneticinizle görüşün.", "Açık"]);
  expect(row(u, "bobrek")).toEqual(["Böbrek araştırma seti", "Böbrek araştırma seti: kullanım süresi 01.12.2026 günü bitti. Uzatılması için klinik yöneticinizle görüşün.", "Kapalı"]);
  expect(row(u, "yara")[2]).toBe("Kapalı");
  expect(row(u, "petri-fantom")[1]).toMatch(/size açılmamış/);
  expect(u.getByText("Örnek Klinik")).toBeTruthy();
  expect(u.getByText("Veteriner")).toBeTruthy();
});

it("klinik yöneticisine kendisiyle görüşmesi değil, destek ekibi yazılır (ek süre ve süresi bitmiş modül)", () => {
  const u = draw({ role: "clinic_admin", until: { simulasyon: "2027-02-25" }, locks: { bobrek: lockOf("module_not_licensed", "expired", "2026-12-01"), yara: lockOf("module_not_licensed", "expired") } });
  expect(row(u, "simulasyon")[1]).toBe("Süresi 25.02.2027 günü bitti, 27.03.2027 gününe kadar açık kalır. Uzatılması için destek ekibimize yazın.");
  expect(row(u, "bobrek")[1]).toBe("Böbrek araştırma seti: kullanım süresi 01.12.2026 günü bitti. Uzatılması için destek ekibimize yazın.");
  expect(row(u, "yara")[1]).toBe("Yara kapanma analizi: kullanım süresi bitti. Uzatılması için destek ekibimize yazın.");
});

it("açık modülün içinde kapalı kalan analizler adıyla yazar; başka modülün parçası karışmaz", () => {
  const closed = lockOf("part_not_licensed", "clinic_not_licensed");
  const u = draw({ partLocks: { thermal: closed, reticulocytes: closed, landmark: closed }, locks: { yara: lockOf("module_not_licensed", "clinic_not_licensed") } });
  expect(row(u, "klinik-goruntu")[1]).toBe("Süresiz\nKapalı analizler: Termal, Retikülosit");
  expect(row(u, "on-degerlendirme")[1]).toBe("Süresiz\nKapalı analizler: Yüz Ağrısı (FGS)");
  expect(row(u, "yara")[1]).not.toMatch(/Kapalı analizler/);
});

it("bölüm açılınca bilgi internetten yenilenir; «Bilgiyi yenile» yeniden ister, sürerken bekleme gösterir", () => {
  const u = draw({});
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(u.getByTestId("moduller-zaman").props.children).toBe(`Bilginin alındığı an: ${READ_AT}`);
  fireEvent.press(u.getByTestId("moduller-yenile"));
  expect(refresh).toHaveBeenCalledTimes(2);
  set({}, { loading: true });
  expect(u.getByTestId("moduller-yenile").props.accessibilityState.busy).toBe(true);
});

it("GEÇ GELEN BİLGİ: önce bekleme, gelince liste; okunamazsa neden yazar, hiçbir modül kapalı görünmez", () => {
  const u = draw(null, { loading: true });
  expect([u.queryByTestId("moduller-bekleniyor") !== null, !!u.queryByTestId("moduller-liste"), !!u.queryByTestId("moduller-zaman")]).toEqual([true, false, false]);
  set(null, { failed: true });
  expect([!!u.queryByTestId("moduller-bekleniyor"), u.queryByTestId("moduller-okunamadi") !== null, !!u.queryByText("Kapalı")]).toEqual([false, true, false]);
  set({});
  expect([!!u.queryByTestId("moduller-okunamadi"), u.queryByTestId("moduller-liste") !== null]).toEqual([false, true]);
});

it.each<[string, Body, Partial<AccessContextValue> | undefined, string | null]>([
  ["internet yok", { source: "file" }, undefined, `İnternet yok. Gösterilen bilginin alındığı an: ${READ_AT}`],
  ["yenileme başarısız", {}, { failed: true }, `Bilgi yenilenemedi, biraz sonra yeniden deneyin. Gösterilen bilginin alındığı an: ${READ_AT}`],
  ["okunma anı bilinmiyor", { as_of: null }, undefined, null],
])("%s: gösterilen bilginin ne zamandan kaldığı yazar", (_n, body, state, text) => {
  const u = draw(body, state);
  expect(u.queryByTestId("moduller-zaman")?.props.children ?? null).toBe(text);
});

it.each<[string, Body, RegExp]>([
  ["giriş tanınmadı", { signed_in: false, clinic: null }, /giriş yapmanız gerekiyor/],
  ["hak hiç okunamadı", { source: "none", clinic: null }, /okunamadı/],
  ["kliniği yok", { clinic: null, role: null as never }, /bir kliniğe bağlı değil/],
  ["klinik kapalı", { clinic: { id: "c", name: "Örnek Klinik", active: false } }, /Klinik hesabınız kapalı/],
])("%s: ne yapılacağı üstte BİR kez yazar, satırlarda yinelenmez", (_n, body, text) => {
  const closed = lockOf(body!.signed_in === false ? "sign_in_required" : body!.clinic ? "clinic_inactive" : "module_not_licensed", body!.source === "none" ? "unknown" : "clinic_not_licensed");
  const u = draw({ ...body, locks: { yara: closed, bobrek: closed } });
  expect(within(u.getByTestId("moduller-ortak-neden")).getByText(text)).toBeTruthy();
  expect(u.getAllByText(text)).toHaveLength(1);
  expect(row(u, "yara")).toEqual(["Yara kapanma analizi", "Kapalı"]);
});

it("KARŞIT: tek modülün nedeni satırında yazar, üstte ortak neden yok", () => {
  const u = draw({ locks: { yara: lockOf("module_not_licensed", "clinic_not_licensed") } });
  expect(!!u.queryByTestId("moduller-ortak-neden")).toBe(false);
  expect(row(u, "yara")[1]).toMatch(/kliniğinizde yok/);
});

it("KRİTİK (yazı büyütülmüş telefon): rozet alt satıra iner, modülün adı ortadan bölünmez; normal yazıda yan yana durur", () => {
  const drops = (fontScale: number) => {
    setWindow(360, 740, fontScale);
    const u = draw({});
    interface Node { type: unknown; props: { style?: unknown }; findAll: (f: (n: Node) => boolean) => Node[] }
    const wraps = (u.getByTestId("modul-petri-fantom") as unknown as Node).findAll((n) => n.type === "View" && (StyleSheet.flatten(n.props.style as never) as { flexWrap?: string } | undefined)?.flexWrap === "wrap");
    u.unmount();
    return wraps.length > 0;
  };
  expect([drops(1), drops(1.3), drops(2)]).toEqual([false, false, true]);
});

it("rolü olmayan kayıtta rol satırı yazılmaz; telefonda başlık üst çubuktadır", () => {
  mockPhone = true;
  const u = draw({ role: "" });
  expect(!!u.queryByText("Klinikteki rolünüz")).toBe(false);
  expect(!!u.queryByText("Modüllerim")).toBe(false);
  mockPhone = false;
  expect(draw({}).getByText("Modüllerim")).toBeTruthy();
});
