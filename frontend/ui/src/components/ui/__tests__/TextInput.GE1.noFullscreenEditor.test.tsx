// Author: mertaygn, cglrgrkn
/**
 * GE-1 — Android yan çevrik telefonda yazı kutusunu kendi TAM EKRAN düzenleyicisinde açar: uygulamanın hiçbir öğesi, ACİL DURDUR da, görünmez.
 * `disableFullscreenUI` bunu kapatır. Varsayılanı «açık» olduğundan unutulan tek kutu yeter → kaynakta her `TextInput` öğesi sınanır.
 */
import fs from "fs";
import path from "path";
import { Platform, TextInput } from "react-native";
import { render } from "@testing-library/react-native";
import ts from "typescript";
import { TextField } from "@/components/ui/TextField";

const SRC = path.resolve(__dirname, "../../..");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "__tests__" ? [] : files(path.join(dir, e.name))) : /\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []);

/** Dosyadaki `TextInput` öğeleri (takma adla içe aktarılanlar dahil): satır → özellik doğrudan yazılmış mı. `{...props}` yetmez, unutulabilir. */
function inputs(name: string, text: string): [number, boolean][] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set<string>();
  const found: [number, boolean][] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isImportSpecifier(n) && (n.propertyName ?? n.name).text === "TextInput") names.add(n.name.text);
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && (names.has(n.tagName.getText()) || /\.TextInput$/.test(n.tagName.getText()))) {
      const on = n.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === "disableFullscreenUI"
        && (!p.initializer || p.initializer.getText() === "{true}"));
      found.push([file.getLineAndCharacterOfPosition(n.getStart()).line + 1, on]);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

it("KRİTİK: kaynaktaki her TextInput tam ekran düzenleyiciyi kapatır", () => {
  // sağlam: kaynak-metni — envanter: unutulan tek kutu ACİL DURDUR'u gizler; öğeler sözdizimi ağacından sayılır, davranışı son test ölçer
  const all = files(SRC).flatMap((f) => inputs(f, fs.readFileSync(f, "utf8")).map(([line, on]) => ({ at: `${path.relative(SRC, f)}:${line}`, on })));
  expect(all.map((x) => x.at.replace(/:\d+$/, ""))).toContain(path.join("components", "ui", "ExampleInput.tsx")); // kapı boşa dönmesin: ortak kutu sayılıyor
  expect(all.filter((x) => !x.on).map((x) => x.at)).toEqual([]);
});

it("kapı körleşmesin: yazılmamış, kapatılmış, yayılımla geçen ve takma adlı kutular yakalanır", () => {
  const head = 'import { TextInput, TextInput as Box } from "react-native"; import * as RN from "react-native";\n';
  const check = (jsx: string) => inputs("x.tsx", `${head}const a = ${jsx};`).map(([, on]) => on);
  expect(["<TextInput />", "<TextInput disableFullscreenUI={false} />", "<TextInput {...p} />", "<Box value=\"\" />", "<RN.TextInput />"].map(check)).toEqual(Array(5).fill([false]));
  expect(["<TextInput disableFullscreenUI />", "<Box disableFullscreenUI={true}></Box>", "<Text />"].map(check)).toEqual([[true], [true], []]);
});

it.each(["android", "ios"])("ortak kutu (%s) özelliği telefona geçirir", (os) => {
  const real = Platform.OS;
  (Platform as { OS: string }).OS = os;
  try {
    expect(render(<TextField label="Not" />).UNSAFE_getByType(TextInput).props.disableFullscreenUI).toBe(true);
  } finally {
    (Platform as { OS: string }).OS = real;
  }
});
