// Author: mertaygn, cglrgrkn
/**
 * DA-58 — eşleştirme karekodu: üretilen desen GERÇEK bir okuyucuda okunur.
 * Altın desenler OpenCV 4.11 (`QRCodeDetectorAruco`) ile çözülüp donduruldu ("PEMFVET:K7M2Q9XA", "PEMFVET:ABC12"); aynı üreteç rastgele 2041
 * kodda 2041 / 2041, eğik + bulanık + gürültülü 200 karede 200 okundu. Desenin tek modülü bile değişirse KIRMIZI.
 */
import { pairingQrMatrix, QR_SIZE, readPairingQr } from "@/utils/pairingQr";

const rows = (code: string) => pairingQrMatrix(code)?.map((r) => r.map((dark) => (dark ? "#" : ".")).join(""));

const GOLDEN_8 = [
  "#######..#....#######",
  "#.....#.#.###.#.....#",
  "#.###.#..##.#.#.###.#",
  "#.###.#...##..#.###.#",
  "#.###.#.#####.#.###.#",
  "#.....#..###..#.....#",
  "#######.#.#.#.#######",
  ".........#...........",
  "#.#.#.#..##.#...#..#.",
  "######.#...#..#.#...#",
  "#.#...#.####..####..#",
  "..###.....####..#.#.#",
  "#.#.#.###.##.##..####",
  "........####.#.#.###.",
  "#######...#.#....#.##",
  "#.....#..#.#....#..#.",
  "#.###.#.##..#........",
  "#.###.#...##..####.#.",
  "#.###.#.#.......#.#.#",
  "#.....#...#.#.###..##",
  "#######.###.........#",
];
const GOLDEN_5 = [
  "#######..#.##.#######",
  "#.....#.##.##.#.....#",
  "#.###.#...###.#.###.#",
  "#.###.#....#..#.###.#",
  "#.###.#.#.###.#.###.#",
  "#.....#...##..#.....#",
  "#######.#.#.#.#######",
  ".....................",
  "#.#.#.#...#.#...#..#.",
  "##...#..##.#.#.#....#",
  "#..#.#######.#.###..#",
  "#.#..#..#..####...#.#",
  "#.##.##...##...#.####",
  "........###..#.#.###.",
  "#######.....####.#.#.",
  "#.....#......#.....##",
  "#.###.#.###.#.#....##",
  "#.###.#..#.#.#.###.#.",
  "#.###.#.####..#.#.#.#",
  "#.....#..#####.##..##",
  "#######.####..#.....#",
];

it("KRİTİK: 8 karakterlik kod ve tek uzunluklu eski kod altın desenle birebir", () => {
  expect(rows("K7M2Q9XA")).toEqual(GOLDEN_8);
  expect(rows("abc12 ")).toEqual(GOLDEN_5); // küçük harf / boşluk: aynı kod
});

it("sığmayan ya da tanınmayan kodda karekod YOK (yanlış desen çizilmez)", () => {
  for (const code of ["", "ABC", "ABCDEFGH1", "ABÇ12", "AB-12"]) expect(pairingQrMatrix(code)).toBeNull();
  expect(QR_SIZE).toBe(21);
});

it("KRİTİK: yalnız PEMF Vet karekodu kod sayılır (Wi-Fi karekodu, adres, eksik kod değil)", () => {
  expect(readPairingQr("PEMFVET:K7M2Q9XA")).toBe("K7M2Q9XA");
  expect(readPairingQr(" pemfvet:k7m2q9xa\n")).toBe("K7M2Q9XA");
  for (const text of ["K7M2Q9XA", "WIFI:T:WPA;S:PEMF;P:x;;", "https://ornek.com/PEMFVET:K7M2Q9XA", "PEMFVET:", "PEMFVET:K7M2Q9XAB", "PEMFVET:K7-2", "BASKAUR:K7M2Q9XA"]) {
    expect(readPairingQr(text)).toBeNull();
  }
});
