// Author: mertaygn, cglrgrkn
import { act, fireEvent, type RenderResult } from "@testing-library/react-native";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";

type ReactTestInstance = ReturnType<RenderResult["getByTestId"]>;

/** Öğenin ekranda yazan bütün metni; öğe çizilmemişse `null`. Yazı düz `Text`te de `Notice` kutusunda da aynı okunur. */
export function textOf(node: ReactTestInstance | null): string | null {
  if (!node) return null;
  return node.children.map((child: ReactTestInstance | string) => (typeof child === "string" ? child : textOf(child))).join("");
}

/** Ekran, hasta ya da sekme değişince Başlat, hedef ve bobin düğmeleri yarım saniye basış almaz (BG92); bilinçli kullanıcı da o kadar sonra basar. */
export const pause = (): Promise<void> => act(async () => { await new Promise((done) => setTimeout(done, TAP_GUARD_MS + 10)); });

/** Telefon düzeninde kapalı gelen bobin satırlarını açar (geniş ekranda satır hep açıktır; o zaman hiçbir şey yapmaz). */
export function openCoilRows(u: RenderResult): void {
  for (const row of u.queryAllByTestId(/^coil-row-toggle-/)) {
    if (row.props.accessibilityState?.expanded) continue;
    act(() => { fireEvent.press(row); });
  }
}

/** Ekran genişliğini bilgisayar penceresine çeker: bobin satırları tek sıra ve açık, sekme adları uzun. */
export function wideWindow(width = 1440, height = 900): jest.SpyInstance {
  const window = { width, height, scale: 1, fontScale: 1 };
  return jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue(window);
}

/** Hazır ayarda adı yazan hedefin düğmesi (aynı ad özet panelinde de yazar). */
export function targetButton(u: Pick<RenderResult, "getAllByTestId">, name: string): ReactTestInstance {
  const found = u.getAllByTestId(/^kontrol-hedef-\d+$/).find((node) => textOf(node) === name);
  if (!found) throw new Error(`hedef düğmesi yok: ${name}`);
  return found;
}
