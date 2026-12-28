// Author: mertaygn, cglrgrkn
const realNow = Date.now.bind(Date);
let shift = 0;

/** `Button` aynı düğmeye 400 ms içindeki ikinci basışı yutar (çift tık koruması); testte ikinci BİLİNÇLİ basıştan önce saat ilerletilir. */
export function laterPress(): void {
  shift += 500;
  if (!jest.isMockFunction(Date.now)) jest.spyOn(Date, "now").mockImplementation(() => realNow() + shift);
}
