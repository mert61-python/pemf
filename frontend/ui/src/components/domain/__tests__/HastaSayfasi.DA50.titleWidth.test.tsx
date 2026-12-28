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
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));

import { HastaSayfasi } from "@/components/domain/HastaSayfasi";
import { rs } from "@/theme/tokens";

it("KRİTİK: adın en az genişliği var ve satır kırılabilir", async () => {
  const noop = () => undefined;
  const u = render(
    <HastaSayfasi id="h1" ad="Pamuk Prenses Karamel" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }}
      onTumSeanslar={noop} onDuzenle={noop} onSil={noop} onClose={noop} />,
  );
  await act(async () => undefined);
  const styles: ViewStyle[] = [];
  for (let n = u.getByText("Pamuk Prenses Karamel").parent; n; n = n.parent) styles.push(StyleSheet.flatten(n.props.style) ?? {});
  const title = styles.findIndex((s) => s.flexBasis === rs(160));
  expect(title).toBeGreaterThanOrEqual(0);
  expect(styles[title].minWidth).toBe(rs(160));
  expect(styles.slice(title + 1).find((s) => s.flexDirection === "row")?.flexWrap).toBe("wrap");
});
