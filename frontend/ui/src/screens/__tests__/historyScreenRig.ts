// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b SHP-10 — Seans Geçmişi testlerinin ORTAK yardımcıları (yeni üst şerit: "Seç" + "Dışa aktar" menüsü; satırda PDF + ⋮).
 * Sahteler her test dosyasında; burada yalnız ekran eylemleri. Eylemler testID'yle (metin değişse de aynı düğme).
 */
import { act, fireEvent } from "@testing-library/react-native";

type Ekran = { getByTestId: (id: string) => unknown; queryByTestId: (id: string) => unknown };
const bas = async (u: Ekran, id: string) => {
  await act(async () => {
    fireEvent.press(u.getByTestId(id) as never);
  });
};

let acilis = 0;
/** "Dışa aktar" menüsünü açar (açıksa dokunmaz). */
export async function disaAktarMenusunuAc(u: Ekran): Promise<void> {
  if (u.queryByTestId("gecmis-disa-aktar-menu")) return;
  const saat = jest.spyOn(Date, "now").mockReturnValue(Date.now() + (acilis += 1000)); // çift basış koruması (400 ms) ardışık açılışı yutmasın
  await bas(u, "gecmis-disa-aktar");
  saat.mockRestore();
}
/** Menüden "PDF olarak indir · N seans". */
export async function pdfIndir(u: Ekran): Promise<void> {
  await disaAktarMenusunuAc(u);
  await bas(u, "gecmis-disa-pdf");
}
/** Menüden "Excel için indir (.csv) · N seans" / "· tüm seanslar". */
export async function csvIndir(u: Ekran): Promise<void> {
  await disaAktarMenusunuAc(u);
  await bas(u, "gecmis-disa-csv");
}
/** Menüden "Klasörü aç" (DS-08: raporlar ve seans CSV'leri tek üst klasörde). */
export async function klasoruAc(u: Ekran): Promise<void> {
  await disaAktarMenusunuAc(u);
  await bas(u, "gecmis-klasor");
}
/** Satırın "⋮" menüsünü açar (Not · Sil). */
export async function digerMenusunuAc(u: Ekran, id: number | string): Promise<void> {
  if (u.queryByTestId(`gecmis-diger-menu-${id}`)) return;
  await bas(u, `gecmis-diger-${id}`);
}
/** Satırın ⋮ → Sil (onay penceresi ekranın kendi akışında). */
export async function satiriSil(u: Ekran, id: number | string): Promise<void> {
  await digerMenusunuAc(u, id);
  await bas(u, `gecmis-sil-${id}`);
}
/** Satırın ⋮ → Not (not kutusu açılır). */
export async function notuDuzenle(u: Ekran, id: number | string): Promise<void> {
  await digerMenusunuAc(u, id);
  await bas(u, `gecmis-not-${id}`);
}
