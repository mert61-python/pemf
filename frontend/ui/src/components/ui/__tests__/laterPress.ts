/**
 * `Button`, aynı etikete 400 ms içindeki ikinci basışı yutar (çift dokunuş). Sınavda ayrı bir ikinci basış için saat yarım saniye ilerletilir:
 *
 *   fireEvent.press(kaydet); laterPress(); fireEvent.press(kaydet);
 */
const realNow = Date.now.bind(Date);
let shift = 0;

export function laterPress(): void {
  shift += 500;
  if (!jest.isMockFunction(Date.now)) jest.spyOn(Date, "now").mockImplementation(() => realNow() + shift);
}
