// Author: mertaygn, cglrgrkn
/** DA-52 / TG 5: bir parçayı kabuğun kaydırma alanının başına getirir; ölçülemeyen parça ya da alan yoksa hiçbir şey yapmaz. */
import { render } from "@testing-library/react-native";

import { scrollAreaTo, useScrollTo, type ScrollTo } from "@/context/ScrollToContext";

const olcu = (y: number) => ({ measureInWindow: (f: (x: number, y: number, w: number, h: number) => void) => f(0, y, 10, 10) }) as never;
const alan = (icerikY: number) => {
  const scrollTo = jest.fn();
  return { scrollTo, area: { getInnerViewRef: () => olcu(icerikY), scrollTo } };
};

it("parça, içerik başına göre ölçülür ve boşluk payıyla kaydırılır", () => {
  const a = alan(-300); // içerik 300 aşağı kaydırılmış
  scrollAreaTo(a.area, olcu(500), 12);
  expect(a.scrollTo).toHaveBeenCalledTimes(1);
  expect(a.scrollTo).toHaveBeenCalledWith({ y: 788, animated: true });
});

it("en üstteki parça eksi konuma kaydırılmaz", () => {
  const a = alan(0);
  scrollAreaTo(a.area, olcu(4), 12);
  expect(a.scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
});

it("alan / içerik / parça yoksa çağrı atılmaz ve düşmez", () => {
  const a = alan(0);
  expect(() => scrollAreaTo(null, olcu(5), 0)).not.toThrow();
  expect(() => scrollAreaTo({}, olcu(5), 0)).not.toThrow();
  expect(() => scrollAreaTo({ getInnerViewRef: () => olcu(0) }, olcu(5), 0)).not.toThrow();
  scrollAreaTo(a.area, null as never, 0);
  scrollAreaTo({ getInnerViewRef: () => ({}) as never, scrollTo: a.scrollTo }, olcu(5), 0);
  scrollAreaTo(a.area, {} as never, 0);
  expect(a.scrollTo).not.toHaveBeenCalled();
});

it("kabuk dışında (sağlayıcı yok) çağrı sessizce boştur", () => {
  let f: ScrollTo | undefined;
  const P = () => { f = useScrollTo(); return null; };
  render(<P />);
  expect(() => f!(olcu(5))).not.toThrow();
});
