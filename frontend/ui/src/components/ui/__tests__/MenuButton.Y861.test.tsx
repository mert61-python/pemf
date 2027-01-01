// Author: mertaygn, cglrgrkn
/** Y861: birkaç işi toplayan düğme. Basınca işler adı ve açıklamasıyla yazar; seçilen iş bir kez, menü kapanınca çalışır. iPhone'da sistemin
 *  kamerası kapanmakta olan pencerenin üstünde açılamaz → pencere gidene dek bekler. */
import { act, fireEvent, render } from "@testing-library/react-native";
import { Modal, Platform } from "react-native";
import { menuPlace } from "@/components/ui/ActionMenu";
import { MenuButton } from "@/components/ui/MenuButton";
import { getDesign } from "@/theme/design";

jest.mock("@/hooks/useWindowTurn", () => jest.requireActual("@/hooks/useWindowTurn")); // jest.setup beklemeyen sahtesini kurar

const realOS = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { Platform.OS = realOS; jest.useRealTimers(); });

const jobs = { photo: jest.fn(), live: jest.fn(), direct: jest.fn() };
beforeEach(() => { Object.values(jobs).forEach((j) => j.mockClear()); });
const draw = (direct = false) => render(
  <MenuButton
    label="Kamera" testID="kamera" onPress={direct ? jobs.direct : undefined}
    menu={[
      { key: "photo", label: "Fotoğraf Çek", detail: "Tek kare çeker", onPress: jobs.photo },
      { key: "live", label: "Canlı Kamera", detail: "Değerlendirme bitince açılabilir", disabled: true, onPress: jobs.live },
    ]}
  />,
);

it.each(["android", "web"] as const)("%s: satırda ad ve ne yaptığı yazar, ikisi birlikte okunur; seçilen iş hemen ve bir kez çalışır", (os) => {
  Platform.OS = os;
  const u = draw();
  expect([u.queryByText("Tek kare çeker"), u.getByTestId("kamera").props.accessibilityState.expanded]).toEqual([null, false]);
  fireEvent.press(u.getByTestId("kamera"));
  expect([!!u.getByText("Tek kare çeker"), u.getByTestId("kamera").props.accessibilityState.expanded]).toEqual([true, true]);
  fireEvent.press(u.getByLabelText("Fotoğraf Çek. Tek kare çeker"));
  expect([jobs.photo.mock.calls.length, jobs.live.mock.calls.length, u.getByTestId("kamera").props.accessibilityState.expanded]).toEqual([1, 0, false]);
  act(() => { jest.advanceTimersByTime(3000); });
  expect(jobs.photo).toHaveBeenCalledTimes(1);
});

it("kapalı satır basılmaz, nedeni yazar; menüyü seçmeden kapatmak hiçbir iş çalıştırmaz", () => {
  Platform.OS = "android";
  const u = draw();
  fireEvent.press(u.getByTestId("kamera"));
  const row = u.getByLabelText("Canlı Kamera. Değerlendirme bitince açılabilir");
  expect(row.props.accessibilityState).toMatchObject({ disabled: true });
  fireEvent.press(row);
  fireEvent.press(u.getByTestId("kamera-menu-perde"));
  act(() => { jest.advanceTimersByTime(3000); });
  expect([jobs.photo, jobs.live].map((j) => j.mock.calls.length)).toEqual([0, 0]);
});

it("KRİTİK (iPhone): seçilen iş menünün penceresi gidince başlar; kapanış haberi gelmese de en çok 1,2 sn bekler", () => {
  Platform.OS = "ios";
  const u = draw();
  fireEvent.press(u.getByTestId("kamera"));
  fireEvent.press(u.getByText("Fotoğraf Çek"));
  expect(jobs.photo).not.toHaveBeenCalled();
  act(() => { u.UNSAFE_getByType(Modal).props.onDismiss(); });
  expect(jobs.photo).toHaveBeenCalledTimes(1);
  act(() => { jest.advanceTimersByTime(3000); });
  fireEvent.press(u.getByTestId("kamera"));
  fireEvent.press(u.getByText("Fotoğraf Çek"));
  act(() => { jest.advanceTimersByTime(1100); });
  expect(jobs.photo).toHaveBeenCalledTimes(1);
  act(() => { jest.advanceTimersByTime(200); });
  expect(jobs.photo).toHaveBeenCalledTimes(2);
});

it("bilgisayarda menü düğmenin sol kenarından başlar, ekranın sağına taşmaz", () => {
  const d = getDesign({ phone: false, owner: false, large: false });
  const screen = { width: 1366, height: 768, top: 0, bottom: 0 };
  expect(menuPlace({ x: 427, y: 343, width: 117, height: 52 }, 4.5, screen, d, true)).toMatchObject({ left: 427, maxWidth: 1366 - 427 - d.space.sm });
  expect(menuPlace({ x: 427, y: 343, width: 117, height: 52 }, 4.5, screen, d)).toMatchObject({ right: 1366 - 427 - 117 });
});

it("sınama adı verilmeyen düğmede de menü açılır ve seçilen iş çalışır", () => {
  Platform.OS = "android";
  const u = render(<MenuButton label="Kamera" menu={[{ key: "photo", label: "Fotoğraf Çek", onPress: jobs.photo }]} />);
  fireEvent.press(u.getByText("Kamera"));
  fireEvent.press(u.getByText("Fotoğraf Çek"));
  act(() => { jest.advanceTimersByTime(3000); });
  expect(jobs.photo).toHaveBeenCalledTimes(1);
});

it("`onPress` verilince menü açılmaz, düğme o işi yapar", () => {
  Platform.OS = "android";
  const u = draw(true);
  fireEvent.press(u.getByTestId("kamera"));
  expect([jobs.direct.mock.calls.length, u.queryByText("Tek kare çeker"), u.getByTestId("kamera").props.accessibilityState.expanded]).toEqual([1, null, undefined]);
});
