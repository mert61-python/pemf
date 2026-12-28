/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * TG2a — ortak parçaların "seçili / açık / meşgul" bilgisi TARAYICIDA ekran okuyucuya ulaşır (kural: `utils/ariaState`): sekmede
 * `aria-selected`, liste satırında `aria-current`, çipte `aria-pressed`, açılır düğmede `aria-expanded`.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { TextField } from "@/components/ui/TextField";
import { ekranEni, Sahne } from "../../../context/__tests__/operatorAparati";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(() => s.sok());
const attr = (id: string, name: string) => document.querySelector(`[data-testid="${id}"]`)!.getAttribute(name);
const none = () => {};

it("uzun formun düğme şeridi (`pinFooter`) görünen alanın dibine yapışır ve arkasını göstermez; öteki panellerde ve telefonda (dipte alt menü var) yapışmaz", async () => {
  const draw = () => s.ciz(
    <>
      <Panel testID="long" pinFooter footer={<span data-testid="save" />}>{null}</Panel>
      <Panel testID="plain" footer={<span data-testid="other" />}>{null}</Panel>
    </>,
  );
  ekranEni(1280, 800);
  await draw();
  const strip = (id: string) => getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!.parentElement!);
  expect([strip("save").position, strip("save").bottom, strip("other").position]).toEqual(["sticky", "1px", "relative"]);
  expect(strip("save").boxShadow).toMatch(/^0 1px 0/); // kesildiği yerde panelin alt kenarı
  expect(strip("save").backgroundColor).not.toBe(strip("other").backgroundColor);
  await s.ciz(<></>);
  ekranEni(390);
  await draw();
  expect(strip("save").position).toBe("relative");
});

it("KRİTİK: uzun düğme yazısı tarayıcıda satır sınırıyla kesilmez (tarayıcı yazıyı küçültmez): gerekirse üçüncü satıra iner", async () => {
  await s.ciz(<Button label="Veteriner için rapor kaydet" testID="long" />);
  const label = [...document.querySelectorAll('[data-testid="long"] *')].find((e) => e.textContent === "Veteriner için rapor kaydet" && e.children.length === 0)!;
  const { textOverflow, overflowX } = getComputedStyle(label);
  expect([textOverflow, overflowX]).toEqual(["", ""]);
});

it("KRİTİK: seçili sekme, satır ve çip tarayıcıda da bildirilir", async () => {
  await s.ciz(
    <>
      <Tabs items={[{ key: "a", label: "Hazır ayar", testID: "t1" }, { key: "b", label: "Manuel", testID: "t2" }]} value="b" onChange={none} />
      <ListRow title="Zeytin" selected onPress={none} testID="r1" />
      <ListRow title="Boncuk" onPress={none} testID="r2" />
      <Chip label="Kedi" active onPress={none} testID="c1" />
      <Chip label="Köpek" active={false} onPress={none} testID="c2" />
    </>,
  );
  expect([attr("t1", "aria-selected"), attr("t2", "aria-selected")]).toEqual(["false", "true"]);
  expect([attr("r1", "aria-current"), attr("r2", "aria-current")]).toEqual(["true", null]);
  expect([attr("c1", "aria-pressed"), attr("c2", "aria-pressed")]).toEqual(["true", "false"]);
});

it("`keepFocus`: sekmeler yeniden kurulunca klavye odağı seçili sekmede kalır; odak başka yerdeyse ya da istenmediyse dokunulmaz", async () => {
  const tabs = (keep: boolean, key: string) => (
    <Tabs key={key} keepFocus={keep} label="Geçmiş türü" testID="bar" items={[{ key: "a", label: "Seanslar", testID: "t1" }, { key: "b", label: "Yapay zekâ", testID: "t2" }]} value="b" onChange={none} />
  );
  const focused = () => document.activeElement?.getAttribute("data-testid") ?? null;
  await s.ciz(tabs(false, "1"));
  expect([attr("bar", "aria-label"), focused()]).toEqual(["Geçmiş türü", null]);
  await s.ciz(tabs(true, "2"));
  expect(focused()).toBe("t2");
  await s.ciz(<><TextField label="Ad" testID="i1" /></>);
  (document.querySelector('[data-testid="i1"]') as HTMLInputElement).focus();
  await s.ciz(<><TextField label="Ad" testID="i1" />{tabs(true, "3")}</>);
  expect(focused()).toBe("i1");
});

it("giriş kutusunda tarayıcının kendi odak çerçevesi çizilmez (odak kutunun sarı kenarıdır); hatalı kutu bildirilir", async () => {
  await s.ciz(<><TextField label="Ad" testID="i1" /><TextField label="Süre" error="En az 1" testID="i2" /></>);
  const el = document.querySelector('[data-testid="i1"]') as HTMLInputElement;
  expect(getComputedStyle(el).outlineStyle).toBe("none");
  expect([attr("i1", "aria-invalid"), attr("i2", "aria-invalid"), attr("i2", "aria-label")]).toEqual([null, "true", "Süre"]);
});

it("açılır düğme açık / kapalı, bekleyen düğme meşgul diye bildirilir; sade düğmede ikisi de yok", async () => {
  await s.ciz(
    <>
      <Button label="Ayrıntı" expanded={false} testID="b1" />
      <Button label="Ayrıntı" expanded testID="b2" />
      <Button label="Kaydet" loading testID="b3" />
      <Button label="Kaydet" testID="b4" />
    </>,
  );
  expect(["b1", "b2", "b3", "b4"].map((id) => [attr(id, "aria-expanded"), attr(id, "aria-busy")])).toEqual([
    ["false", "false"], ["true", "false"], [null, "true"], [null, "false"],
  ]);
});
