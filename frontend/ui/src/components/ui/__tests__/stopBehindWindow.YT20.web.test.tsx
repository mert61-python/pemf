/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * YT-20 · HASTA GÜVENLİĞİ, tarayıcı: hangi pencere açık olursa olsun ekranda GÖRÜNEN ACİL DURDUR'a ilk basış durdurur. Ölçülen kusur (karttan, 4 / 4):
 * bildirim paneli ya da profil menüsü açıkken basış görünmez katmana gidiyor, yalnız panel kapanıyor, bobin ikinci basışta duruyordu.
 * GERÇEK: uygulamanın her pencere türü, react-native-web Modal'ı, `useStopPress`, `StopLabel`, stil sayfaları. SAHTE: noktadaki öğeler
 * (`elementsFromPoint`; jsdom yerleşim bilmez) ve kutuların yeri.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } } }) }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));

import { readdirSync, readFileSync, statSync } from "fs";
import { basename, join } from "path";
import React, { act } from "react";
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { createRoot, type Root } from "react-dom/client";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ImageStage } from "@/components/ui/ImageStage";
import { MenuItem, MenuPopup } from "@/components/ui/MenuPopup";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { watchStopsBehindWindows } from "@/components/ui/stopBehindWindow";
import { StopLabel } from "@/components/ui/StopLabel";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { useStopPress } from "@/hooks/useStopPress";
import { click, CLICK_WAIT_MS, pass, SETTLE_MS, tap, tapWhileScrolling } from "@/hooks/__tests__/scrollTapRig";
import { countEmergencyStop } from "@/services/emergencyStopCount";
import { uygulamaIciOnay } from "@/services/okBridge";
import { Bell } from "lucide-react-native";

const calls: string[] = [];
function Page() {
  const emergency = useStopPress(() => { countEmergencyStop(); calls.push("acil"); });
  const stop = useStopPress(() => void calls.push("durdur"));
  return (
    <>
      <TouchableOpacity testID="acil" accessibilityRole="button" {...emergency}><StopLabel text="ACİL DURDUR — TÜM BOBİNLER" textStyle={{}} /></TouchableOpacity>
      <Pressable testID="baslat" accessibilityRole="button" onPress={() => void calls.push("baslat")}><Text>Başlat</Text></Pressable>
      <Pressable testID="durdur" accessibilityRole="button" {...stop}><Text>Durdur</Text></Pressable>
    </>
  );
}

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const up = (el: Element | null): Element[] => (el ? [el, ...up(el.parentElement)] : []);
const solid = (el: Element) => getComputedStyle(el).backgroundColor.startsWith("rgb(");
const inWindow = () => [...document.querySelectorAll('[aria-modal="true"] *')];
/** Pencerenin dolu zeminli kutusu ve onun arkasındaki saydam perde. */
const card = () => inWindow().find(solid)!;
const veil = () => card().parentElement!;
/** Noktada üstten alta: pencerenin öğesi, sonra sayfanın düğmesi. Basış almayan katman (`pointer-events: none`) sayılmaz. */
const aim = (over: Element | null, under: string) => {
  const leaf = byId(under).querySelector("*") ?? byId(under);
  const silent = (el: Element) => up(el).some((e) => getComputedStyle(e).pointerEvents === "none" && !up(e).slice(1).some((p) => getComputedStyle(p).pointerEvents === "auto"));
  document.elementsFromPoint = () => [...new Set([...up(over).filter((e) => e !== document.body && e !== document.documentElement && !silent(e)), ...up(leaf)])];
};

const down = (el: Element, x = 100, y = 100) => act(async () => { el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: x, clientY: y })); });

const upAt = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 100, clientY: 100 })); });

let root: Root;
let off: () => void;
const close = jest.fn(() => void calls.push("kapat"));
const anchor = { current: { measureInWindow: (cb: (...n: number[]) => void) => cb(700, 100, 40, 40) } as unknown as View };
const show = async (window: React.ReactNode) => {
  await act(async () => root.render(<ToastProvider><ApprovalDialogProvider><Page />{window}</ApprovalDialogProvider></ToastProvider>));
  await pass(1000);
};
beforeEach(() => {
  jest.useFakeTimers();
  calls.length = 0;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  off = watchStopsBehindWindows();
});
afterEach(async () => {
  await pass(SETTLE_MS);
  await act(async () => root.unmount());
  off();
  document.body.innerHTML = "";
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** Dosya → o dosyadaki pencere türü. Yeni pencere dosyası buraya eklenmeden envanter testi geçmez. */
const WINDOWS: Record<string, [React.ReactNode, boolean]> = {
  "MenuPopup.tsx": [<MenuPopup key="m" visible onClose={close} title="Bildirimler"><Text>g</Text></MenuPopup>, true],
  "ActionMenu.tsx": [<ActionMenu key="a" visible onClose={close} anchor={anchor} title="Menü" items={[{ key: "n", label: "Not", onPress: () => void calls.push("not") }]} testID="w" />, true],
  "ScrollableModalCard.tsx": [<ScrollableModalCard key="s" visible onRequestClose={close} title="Kart"><Text>g</Text></ScrollableModalCard>, false],
  "DevicePairingGuide.tsx": [<DevicePairingGuide key="d" visible onClose={close} />, false],
};

describe.each(Object.entries(WINDOWS))("%s", (_file, [window, closes]) => {
  it("KRİTİK: perdenin altında görünen ACİL DURDUR'a ilk basış durdurur, bir kez; pencere kendi işini yapar", async () => {
    await show(window);
    aim(veil(), "acil");
    await click(veil());
    expect(calls).toEqual(closes ? ["acil", "kapat"] : ["acil"]);
  });

  it("KRİTİK: kartın örttüğü düğmeye, «Başlat»a ve «Durdur»a bu yoldan basılmaz", async () => {
    await show(window);
    aim(card(), "acil");
    await click(card());
    for (const other of ["baslat", "durdur"]) {
      aim(veil(), other);
      await click(veil());
    }
    expect(calls.filter((c) => c !== "kapat")).toEqual([]);
  });
});

it("KRİTİK: onay sorusu açıkken de ilk basış durdurur", async () => {
  await show(null);
  await act(async () => { void uygulamaIciOnay({ baslik: "Hastayı sil", govde: "?", tur: "onay" }); });
  await pass(1000);
  aim(veil(), "acil");
  await click(veil());
  expect(calls).toEqual(["acil"]);
});

it("KRİTİK: pencere olmayan saydam katman da (ileride eklenecek tür) kapsanır; dolu katman ve resim örter", async () => {
  await show(<View testID="katman" style={StyleSheet.absoluteFill} />);
  for (const [el, expected] of [[byId("katman"), 1], [document.createElement("canvas"), 1]] as const) {
    aim(el, "acil");
    if (el.tagName === "CANVAS") document.elementsFromPoint = () => [el, ...up(byId("acil"))];
    await click(byId("katman"));
    expect(calls).toHaveLength(expected);
  }
});

it("KARŞIT: tam ekran görüntü doludur, arkasındaki düğmeye basılmaz", async () => {
  await show(<ImageStage sayfalar={[{ ad: "Kare", uri: "data:x", width: 100, height: 100 } as never]} tavanY={200} testID="g" />);
  await click(byId("g-tam-ekran"));
  const inside = inWindow().at(-1)!;
  aim(inside, "acil");
  await click(inside);
  expect(calls).toEqual([]);
});

it("KARŞIT: pencere yokken düğmenin kendisine basış bir kez gider; dinleme bitince karışmaz", async () => {
  await show(null);
  aim(null, "acil");
  await click(byId("acil"));
  expect(calls).toEqual(["acil"]);
  document.elementsFromPoint = () => [document.body, document.documentElement]; // boş yer
  await click(document.body);
  expect(calls).toEqual(["acil"]);
  await show(WINDOWS["MenuPopup.tsx"][0]);
  off();
  aim(veil(), "acil");
  await click(veil());
  expect(calls).toEqual(["acil", "kapat"]);
});

describe("dokunmatik ekran", () => {
  beforeEach(async () => {
    await show(WINDOWS["ScrollableModalCard.tsx"][0]);
    aim(veil(), "acil");
  });

  it("KRİTİK: liste savrulurken `click` üretilmeyen dokunuş da durdurur, bir kez", async () => {
    await tapWhileScrolling(veil());
    expect(calls).toEqual(["acil"]);
  });

  it("KRİTİK: aynı dokunuşun `click`i gelince tek gönderim", async () => {
    await tap(veil());
    await click(veil());
    await pass(CLICK_WAIT_MS + SETTLE_MS);
    expect(calls).toEqual(["acil"]);
  });

  it("KARŞIT: sürükleme, iptal ve iki parmak basış değildir", async () => {
    const { touch } = jest.requireActual("@/hooks/__tests__/scrollTapRig") as typeof import("@/hooks/__tests__/scrollTapRig");
    const act1 = (f: () => void) => act(async () => f());
    await act1(() => { touch(veil(), "touchstart"); touch(veil(), "touchend", 100, 160); });
    await act1(() => { touch(veil(), "touchstart"); touch(veil(), "touchcancel"); touch(veil(), "touchend"); });
    await act1(() => { touch(veil(), "touchstart", 100, 100, 2); touch(veil(), "touchend"); });
    await pass(SETTLE_MS);
    expect(calls).toEqual([]);
  });
});

it("KRİTİK: pencere kapanırken, solan kartın altında kalan yerde de durdurur; kapatan çift basışın aynı yere düşen ikincisi durdurmaz", async () => {
  function Closing() {
    const [open, setOpen] = React.useState(true);
    return <MenuPopup visible={open} onClose={() => setOpen(false)} title="Menü"><MenuItem testID="satir" icon={Bell} label="Satır" selected onPress={() => setOpen(false)} /></MenuPopup>;
  }
  await show(<Closing />);
  const [shade, row] = [veil(), byId("satir")];
  await down(row, 100, 100);
  await click(row);
  const outer = document.querySelector('[aria-modal="true"]')!;
  aim(shade, "acil");
  await down(outer, 120, 110);
  await upAt(outer);
  await pass(CLICK_WAIT_MS);
  await click(outer, 120, 110);
  await tapWhileScrolling(outer);
  expect(calls).toEqual([]);
  await show(<Closing key="2" />);
  await down(byId("satir"), 100, 100);
  await click(byId("satir"));
  const again = document.querySelector('[aria-modal="true"]')!;
  aim(again, "acil");
  await down(again, 100, 140);
  await click(again, 100, 140);
  expect(calls).toEqual(["acil"]);
});


describe("YT-29: pencere kapandı, kartı hâlâ soluyor (react-native-web, 0,25 sn)", () => {
  let shut: () => void;
  function Card() {
    const [open, setOpen] = React.useState(true);
    shut = () => setOpen(false);
    return <ScrollableModalCard visible={open} onRequestClose={() => setOpen(false)} title="Kart"><MenuItem testID="satir" icon={Bell} label="Satır" onPress={() => setOpen(false)} /></ScrollableModalCard>;
  }
  /** Esc'in sonucu: pencere basış işareti olmadan kapanır (jsdom canlandırma bitişini bildirmez, tuş bu yüzden doğrudan verilmez). */
  const esc = () => act(async () => shut());
  /** Tarayıcının ölçülen hâli: solan kart noktanın en üstündedir ve basışı alır. */
  const over = (under: string) => {
    const leaf = byId(under).querySelector("*") ?? byId(under);
    document.elementsFromPoint = () => [...up(card()).filter((e) => e !== document.body && e !== document.documentElement), ...up(leaf)];
  };
  const fades = () => getComputedStyle(document.querySelector('[aria-modal="true"]')!).pointerEvents === "none" && getComputedStyle(card()).pointerEvents !== "none";

  it("KRİTİK: Esc'den sonra kartın örttüğü ACİL DURDUR ilk basışta durdurur, bir kez; «Başlat» ve «Durdur»a basılmaz", async () => {
    await show(<Card />);
    await esc();
    expect(fades()).toBe(true); // ARA DOĞRULAMA
    for (const other of ["baslat", "durdur"]) {
      over(other);
      await down(card());
      await click(card());
    }
    expect(calls).toEqual([]);
    over("acil");
    await down(card());
    await upAt(card());
    await click(card());
    await pass(CLICK_WAIT_MS + SETTLE_MS);
    expect(calls).toEqual(["acil"]);
  });

  it("KRİTİK: basışla kapanan pencere beklerken aynı yere ikinci basış durdurmaz; bekleyiş bitip kart solarken ilk basış durdurur", async () => {
    await show(<Card />);
    const row = byId("satir");
    await down(row);
    await click(row);
    const outer = document.querySelector('[aria-modal="true"]')!;
    aim(outer, "acil"); // bekleyişte kart basış almaz
    await down(outer, 110, 105);
    await click(outer, 110, 105);
    expect(calls).toEqual([]);
    await pass(600); // 0,5 sn bekleyiş bitti, kart soluyor
    expect(fades()).toBe(true); // ARA DOĞRULAMA
    over("acil");
    await down(card(), 110, 105);
    await click(card(), 110, 105);
    expect(calls).toEqual(["acil"]);
  });
});

it("KRİTİK (GB-1): yazı seçerken fare ACİL DURDUR'un üstünde bırakılırsa durdurmaz; perdede başlayan basış durdurur", async () => {
  await show(WINDOWS["ScrollableModalCard.tsx"][0]);
  aim(veil(), "acil");
  await down(card().querySelector("div")!);
  await click(veil());
  expect(calls).toEqual([]);
  await down(veil());
  await click(veil());
  expect(calls).toEqual(["acil"]);
});

it("KRİTİK (GB-1): pencere yokken sayfada seçim yapıp düğmenin üstünde bırakmak da basış değildir", async () => {
  await show(null);
  aim(null, "acil");
  await down(byId("baslat"));
  await click(document.body); // tarayıcı `click`i iki yerin ortak kabına verir
  expect(calls).toEqual([]);
});

describe("GB-5: pencere, basışın inişi ile kalkışı arasında kalkıyor", () => {
  it("KRİTİK: `click` ortak kaba düşse de durdurur, bir kez", async () => {
    await show(WINDOWS["MenuPopup.tsx"][0]);
    await down(veil());
    aim(null, "acil"); // katman dokunuş almaz oldu: noktanın en üstünde artık düğme var
    await upAt(byId("acil"));
    await click(document.body);
    await pass(CLICK_WAIT_MS + SETTLE_MS);
    expect(calls).toEqual(["acil"]);
  });

  it("KRİTİK: menü sökülmüş, `click` hiç gelmiyor: yine durdurur, bir kez; kartta başlamışsa durdurmaz", async () => {
    await show(WINDOWS["ActionMenu.tsx"][0]);
    await down(veil());
    await show(null);
    aim(null, "acil");
    await upAt(byId("acil"));
    expect(calls).toEqual([]);
    await pass(CLICK_WAIT_MS);
    expect(calls).toEqual(["acil"]);
    await down(byId("acil"));
    await click(byId("acil")); // hemen ardından gelen ikinci basış kaybolmaz
    expect(calls.splice(1)).toEqual(["acil"]);
    await show(WINDOWS["ScrollableModalCard.tsx"][0]);
    await down(card());
    aim(veil(), "acil");
    await upAt(veil());
    await pass(CLICK_WAIT_MS);
    expect(calls).toEqual(["acil"]);
  });

  it("KARŞIT: düğmede başlayan olağan basış ve parmağın işaretçi olayı ayrıca göndermez; inişi bilinmeyen kalkış sayılmaz", async () => {
    await show(null);
    aim(null, "acil");
    await upAt(byId("acil"));
    await down(byId("acil"));
    await upAt(byId("acil"));
    await click(byId("acil"));
    await pass(CLICK_WAIT_MS + SETTLE_MS);
    expect(calls).toEqual(["acil"]);
    await show(WINDOWS["ScrollableModalCard.tsx"][0]);
    aim(veil(), "acil");
    await down(veil());
    await act(async () => { veil().dispatchEvent(Object.assign(new MouseEvent("pointerup", { bubbles: true }), { pointerType: "touch" })); });
    await pass(CLICK_WAIT_MS);
    expect(calls).toEqual(["acil"]);
  });
});

it("GB-7: sağ tuş basış değildir; pencere kalkınca düğmenin kendisine ulaşan `click` ikinci kez gönderilmez", async () => {
  await show(WINDOWS["ScrollableModalCard.tsx"][0]);
  aim(veil(), "acil");
  await down(veil());
  await act(async () => { veil().dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 2, clientX: 100, clientY: 100 })); });
  await pass(CLICK_WAIT_MS);
  expect(calls).toEqual([]);
  aim(null, "acil"); // basış pencerede başladı, pencere kalktı, tarayıcı `click`i düğmeye verdi: olağan yol işler
  await click(byId("acil"));
  expect(calls).toEqual(["acil"]);
});

it("GB-6: noktada öğe yoksa (ekran dışındaki öğeye klavyeyle basış) hata düşmez", async () => {
  await show(null);
  document.elementsFromPoint = () => [];
  const errors: string[] = [];
  const onError = (e: ErrorEvent) => { errors.push(e.message); e.preventDefault(); };
  window.addEventListener("error", onError);
  await click(byId("baslat"));
  window.removeEventListener("error", onError);
  expect([errors, calls]).toEqual([[], ["baslat"]]);
});

it("KRİTİK (GB-2): pencere açıkken tarayıcının gösterdiği geçerlidir: kartın ya da görünmeyen satırının ölçüsü basışı yutmaz", async () => {
  await show(WINDOWS["MenuPopup.tsx"][0]);
  for (const el of [card(), ...card().querySelectorAll("*")]) jest.spyOn(el, "getBoundingClientRect").mockReturnValue({ left: 0, right: 300, top: 0, bottom: 300 } as DOMRect);
  aim(veil(), "acil");
  await down(card()); // az önce aynı yerde karta basılmış olsa da pencere açık: çift basış değil
  await down(veil());
  await click(veil());
  expect(calls).toEqual(["acil", "kapat"]);
});

it("ENVANTER: uygulamadaki her <Modal> ortak katmandan geçer ve yukarıda denenir; dinleyici uygulamanın kökünde bir kez başlar", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "__tests__" || n === "node_modules" ? [] : files(p);
    return n.endsWith(".tsx") ? [p] : [];
  });
  const ui = join(__dirname, "../../../..");
  // sağlam: kaynak-metni — envanter: eklenen pencerenin yukarıda denenmesini zorunlu kılar; basışın kendisini üstteki testler ölçer
  const sources = [...files(join(ui, "src")), ...files(join(ui, "app"))].map((p) => [basename(p), readFileSync(p, "utf8")] as const);
  const modals = sources.filter(([, text]) => /<Modal\s/.test(text));
  expect(modals.map(([name]) => name).sort()).toEqual([...Object.keys(WINDOWS), "ImageStage.tsx"].sort());
  expect(modals.filter(([, text]) => !/<Modal\s[^]*?<TapGuardLayer closing=\{closing\}>/.test(text))).toEqual([]);
  expect(sources.filter(([, text]) => /watchStopsBehindWindows\(\) :/.test(text)).map(([name]) => name)).toEqual(["_layout.tsx"]);
});
