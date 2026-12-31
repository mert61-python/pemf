// Author: mertaygn, cglrgrkn
/**
 * DA-50 (INC-A-80) — hasta sayfasının başlığı dar telefonda sıkışmaz: adın en az genişliği var, sığmayınca "Kapat" alt satıra iner.
 * jest ölçü hesaplamaz → stil sözleşmesi (en az genişlik + satır kırılabilir).
 */
import { act, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";

jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => []) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, wsConnected: true, donanimBelirsiz: false }),
}));
jest.mock("@/services/modules", () => ({ useModulSuruyor: () => false }));

import { PatientPage } from "@/components/domain/PatientPage";
import { setWindow } from "./windowSize";

const noop = () => undefined;
it("KRİTİK (yazı büyütülmüş telefon): ad satırın bütününü alır, düğmeler altına iner; normal yazıda yan yana", async () => {
  const least = async (fontScale: number) => {
    setWindow(360, 740, fontScale);
    const u = render(<PatientPage id="h1" ad="Boncuk" adTek altBaslik="Kedi" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }}
      onTumSeanslar={noop} onDuzenle={noop} onSil={noop} onClose={noop} />);
    await act(async () => undefined);
    let n = u.getByText("Boncuk").parent;
    while (n && StyleSheet.flatten(n.props.style)?.flexBasis !== 160) n = n.parent;
    const found = StyleSheet.flatten(n!.props.style).minWidth; // `flexBasis` telefonda 0 sayılır, sarmayı en az en sağlar
    u.unmount();
    return found;
  };
  expect([await least(1), await least(2)]).toEqual([160, "100%"]);
});

it("KRİTİK: adın en az genişliği var ve satır kırılabilir", async () => {
  setWindow(360, 740);
  const u = render(
    <PatientPage id="h1" ad="Pamuk Prenses Karamel" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }}
      onTumSeanslar={noop} onDuzenle={noop} onSil={noop} onClose={noop} />,
  );
  await act(async () => undefined);
  const styles: ViewStyle[] = [];
  for (let n = u.getByText("Pamuk Prenses Karamel").parent; n; n = n.parent) styles.push(StyleSheet.flatten(n.props.style) ?? {});
  const title = styles.findIndex((s) => s.flexBasis === 160);
  expect(title).toBeGreaterThanOrEqual(0);
  expect(styles[title].minWidth).toBe(160);
  expect(styles.slice(title + 1).find((s) => s.flexDirection === "row" && s.flexBasis === undefined)?.flexWrap).toBe("wrap");
});
