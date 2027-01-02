// Author: mertaygn, cglrgrkn
/**
 * Göz bulgusu R1-15 / R2-4 — "Durdur" simgesi içi boş kareydi: işaretlenmemiş onay kutusundan ayırt edilmiyordu. İçi doludur ve her durdurma
 * düğmesinde aynı bileşendir.
 */
import fs from "fs";
import path from "path";
import React from "react";
import { render } from "@testing-library/react-native";
import { Square } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { StopSquare } from "@/components/ui/StopSquare";

const SRC = path.join(__dirname, "..", "..", "..");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "__tests__" ? [] : files(path.join(dir, e.name))) : e.name.endsWith(".tsx") ? [path.join(dir, e.name)] : []);

it("KRİTİK: kare düğmenin yazı renginde DOLU çizilir", () => {
  const u = render(<Button variant="dangerOutline" icon={<StopSquare />} label="Durdur" onPress={() => {}} />);
  const { color, fill } = u.UNSAFE_getByType(Square).props;
  expect(color).toBeTruthy();
  expect(fill).toBe(color);
});

it("KRİTİK: hiçbir ekran içi boş kareyi doğrudan çizmez", () => {
  const all = files(SRC);
  expect(all.length).toBeGreaterThan(100); // kör tarama olmasın
  // sağlam: kaynak-metni — envanter: henüz testi olmayan ekranda unutulan içi boş kare yalnız kaynakta görünür; çizimi üstteki test ölçer
  expect(all.filter((f) => /<Square\b/.test(fs.readFileSync(f, "utf8"))).map((f) => path.basename(f))).toEqual(["StopSquare.tsx"]);
});
