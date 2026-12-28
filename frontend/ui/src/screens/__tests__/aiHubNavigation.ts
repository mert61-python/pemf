/**
 * AI Hub'da gezinme (yeni düzen, tasarım s. 41 / 111 / 153): aynı anda TEK modül açıktır, telefonda listeye geri düğmesiyle dönülür; ev
 * sahibinin üç sorusu sekmelidir, yalnız açık olanı çizilir. Test dosyası DEĞİL (testMatch `*.test.tsx`).
 */
import { fireEvent, type RenderAPI } from "@testing-library/react-native";
import i18n from "i18next";

type Node = ReturnType<RenderAPI["getByTestId"]>;

export type HomeSection = "yuz" | "ses" | "belirti";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

/** Ev sahibinde soruya geç. */
export function openSection(u: RenderAPI, section: HomeSection) {
  fireEvent.press(u.getByTestId(`pet-${section}-baslik`));
}

/** Açık modülden listeye dön; açık modül yoksa bir şey yapmaz. */
export function closeModule(u: RenderAPI) {
  const back = u.queryByTestId("modul-geri");
  if (back) fireEvent.press(back);
}

/** Bu modül mü açık? `name` = modülün ekrandaki adı. Telefonda geri düğmesinin adından, geniş ekranda seçili sekmeden okunur. */
export const isModuleOpen = (u: RenderAPI, name: string): boolean =>
  u.queryByLabelText(T("ai.hub.listeyeDon", { ad: name })) !== null
  || u.queryAllByRole("tab").some((n) => n.props.accessibilityLabel === name && n.props.accessibilityState?.selected === true);

/** Modülün eylem düğmesi. Adı modül adıyla başlar ("Termal — Değerlendir"); aynı söz bekleme kutusunda da yazar, oradaki düğme değildir. */
export function actionButton(u: RenderAPI, label: string) {
  const plain = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return u.getByRole("button", { name: new RegExp(`(^|— )${plain}$`) });
}

/** Etiketli metin kutusu (etiket kutunun üstünde de yazar, aynı ad başka yerde de geçebilir). */
export function field(u: RenderAPI, label: string) {
  const inputs = u.getAllByLabelText(label).filter((n) => typeof n.props.onChangeText === "function");
  if (inputs.length !== 1) throw new Error(`"${label}" etiketli ${inputs.length} kutu var`);
  return inputs[0];
}

/** Sonuç kartındaki satırların okunan adları ("Tümör T1 · 1.200 px²"; çubuklarda "Mide %64"), sırasıyla. `testID` = listenin kabı. */
export const rowLabels = (u: RenderAPI, testID: string): string[] =>
  u.getByTestId(testID).findAll((n: Node) => typeof n.type === "string" && typeof n.props.accessibilityLabel === "string").map((n: Node) => n.props.accessibilityLabel);

/** Puan cetvelinin okunan adı ("Ağrı puanı: 7 / 10"); cetvel yoksa null. */
export const scoreLabel = (u: RenderAPI): string | null => u.queryAllByRole("image").map((n) => n.props.accessibilityLabel).find((l) => / \/ \d+$/.test(l ?? "")) ?? null;
