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
import { Tabs } from "@/components/ui/Tabs";
import { TextField } from "@/components/ui/TextField";
import { Sahne } from "../../../context/__tests__/operatorAparati";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(() => s.sok());
const attr = (id: string, name: string) => document.querySelector(`[data-testid="${id}"]`)!.getAttribute(name);
const none = () => {};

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
