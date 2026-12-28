// Author: mertaygn, cglrgrkn
/** Kabin çiziminin verisi: site ve tanıtım belgesindeki çizimin aynısı (`tasarim/parca.py:kabin`). Birim: viewBox pikseli. */
export const CABIN_VIEW = { x: 30, y: 18, width: 742, height: 672 };

export interface CoilShape {
  no: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  /** Numara rozetinin yeri. */
  badge: readonly [number, number];
}

/** Kabinin arkasında ve tabanında kalanlar: camın ve hayvanın ARKASINDA çizilir. */
export const BACK_COILS: readonly CoilShape[] = [
  { no: 3, x: 493, y: 253, rx: 100, ry: 85, angle: 52, badge: [493, 253] },
  { no: 2, x: 279, y: 562, rx: 100, ry: 35, angle: 0, badge: [196, 612] },
  { no: 1, x: 521, y: 600, rx: 100, ry: 35, angle: 0, badge: [436, 657] },
  { no: 6, x: 681, y: 371, rx: 100, ry: 38, angle: -81, badge: [681, 371] },
];
export const FRONT_COILS: readonly CoilShape[] = [
  { no: 7, x: 119, y: 282, rx: 100, ry: 38, angle: -81, badge: [119, 282] },
  { no: 4, x: 279, y: 90, rx: 100, ry: 35, angle: 0, badge: [166, 62] },
  { no: 5, x: 521, y: 128, rx: 100, ry: 35, angle: 0, badge: [636, 96] },
];

export const FLOOR = "M63 575 226 446 737 527 574 655Z";
export const ROOF = "M63 163 226 35 737 115 574 244Z";
export const BACK_FRAME = `M226 446V35M737 527V115M574 655V244${FLOOR}`;
export const FRONT_FRAME = `M63 575V163${ROOF}`;

export const ANIMAL_TRANSFORM = "translate(290 338) scale(1.12)";
export const CAT =
  "M152 200C154 186 150 166 150 150C152 132 160 122 160 108C168 106 178 100 183 92C187 86 185 80 180 74C178 62 172 54 166 50L166 26L150 42" +
  "C146 41 142 41 138 42L124 28L122 56C120 68 116 78 106 86C84 102 66 126 60 156C58 166 57 176 58 184C46 186 34 184 24 176C18 171 10 174 10 181C14 194 34 201 58 200Z";
export const DOG =
  "M150 200C153 178 150 160 152 142C156 130 160 122 160 112C172 114 190 112 198 104C202 98 200 90 192 86L178 78C172 64 158 54 142 54" +
  "C126 48 112 54 108 68C104 82 104 96 110 104C112 98 114 92 116 88C116 100 110 108 102 116C82 128 66 146 60 168C58 176 58 180 58 184" +
  "C46 182 36 172 30 160C26 154 18 158 20 166C24 184 40 198 58 200Z";

export const PLATE = "M282 556 372 482 594 517 504 592Z";
/** 4 × 6 kuyu. */
export const WELLS: readonly (readonly [number, number])[] = [0, 1, 2, 3].flatMap((r) =>
  [0, 1, 2, 3, 4, 5].map((c) => [308 + c * 34 + r * 26, Math.round(550 + c * 5.4 - r * 20.5)] as const),
);
export const PHANTOM_HOLES: readonly (readonly [number, number])[] = [[352, 518], [400, 508], [446, 522], [378, 540], [424, 543]];
