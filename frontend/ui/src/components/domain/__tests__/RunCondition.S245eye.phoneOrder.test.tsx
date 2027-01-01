// Author: mertaygn, cglrgrkn
/** 2.4.5 göz incelemesi: telefonda «Koşullu (önerilen): …» açıklaması araya giren «Kabin kamerası» düğmesinin altında kalıyor, onu anlatıyor sanılıyordu. */
let mockPhone = true;
jest.mock("@/hooks/useDesign", () => {
  const real = jest.requireActual("@/hooks/useDesign");
  const { getDesign } = jest.requireActual("@/theme/design");
  const design = () => getDesign({ phone: mockPhone, owner: false, large: false });
  return { ...real, useDesign: design, useDesignStyles: (f: (d: unknown) => unknown) => f(design()) };
});

import { render } from "@testing-library/react-native";
import { Text } from "react-native";

import { KosulSecici } from "../RunCondition";

it.each([[true, true], [false, false]])("telefon %s: açıklama seçimin hemen altında %s (bilgisayarda düğme seçimle aynı satırda, açıklama en altta)", (phone, once) => {
  mockPhone = phone;
  const u = render(<KosulSecici kosulsuz={false} onDegis={() => undefined} yan={<Text testID="yan">Kabin kamerası</Text>} />);
  const agac = JSON.stringify(u.toJSON());
  const yer = (id: string) => agac.indexOf(`"testID":"${id}"`);
  expect(yer("kosul-secici-kosullu")).toBeLessThan(Math.min(yer("yan"), yer("kosul-secici-aciklama")));
  expect(yer("kosul-secici-aciklama") < yer("yan")).toBe(once);
});
