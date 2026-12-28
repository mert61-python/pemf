// Author: mertaygn, cglrgrkn
/**
 * GATE — one shared answer to "selected / open / closed / on / off" for screen readers in the browser.
 * react-native-web drops `accessibilityState`, so these states were set on ~90 elements and announced on none. The build rule in
 * `babel.config.js` turns every one of them into `aria-*` through `utils/ariaState`. This gate reads EVERY source file with that very rule:
 * nothing may slip past it, and each element must say what it is (role), otherwise the state has no attribute to live in.
 * The rendered result (real DOM) is checked in `ariaState.rendered.web.test.tsx`.
 */
import * as fs from "fs";
import * as path from "path";
import { Platform } from "react-native";
import { ariaState } from "@/utils/ariaState";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { transformSync, traverse, parseSync } = require("@babel/core");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const config = require("../../../babel.config.js")({ cache: () => undefined });

const ROOT = path.resolve(__dirname, "../../..");
const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (["__tests__", "node_modules"].includes(e.name) ? [] : sources(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );
const options = (filename: string, plugins: unknown[] = []) => ({
  filename, babelrc: false, configFile: false, plugins, parserOpts: { plugins: ["typescript", "jsx"] }, retainLines: true,
});
const build = (code: string, filename = path.join(ROOT, "src/x.tsx")): string => transformSync(code, options(filename, config.plugins)).code;

type Node = { type: string; name?: { name?: string }; value?: unknown; [k: string]: unknown };
/** Every element / prepared props object that carries a state, as written in the source. */
function statesIn(code: string, filename: string) {
  const found: { line: number; names: string[]; keys: string[] }[] = [];
  const keysOf = (node: unknown): string[] => {
    const keys: string[] = [];
    traverse({ type: "File", program: { type: "Program", body: [{ type: "ExpressionStatement", expression: node }], sourceType: "module", directives: [] } }, {
      ObjectProperty(p: { node: { key: { name: string } } }) { keys.push(p.node.key.name); },
    });
    return keys;
  };
  traverse(parseSync(code, options(filename)), {
    JSXOpeningElement(p: { node: { attributes: Node[]; loc: { start: { line: number } } } }) {
      const attrs = p.node.attributes.filter((a) => a.type === "JSXAttribute");
      const state = attrs.find((a) => a.name?.name === "accessibilityState");
      if (state) found.push({ line: p.node.loc.start.line, names: attrs.map((a) => String(a.name?.name)), keys: keysOf((state.value as { expression: unknown }).expression) });
    },
    ObjectExpression(p: { node: { properties: (Node & { key?: { name?: string } })[]; loc: { start: { line: number } } } }) {
      const props = p.node.properties.filter((x) => x.type === "ObjectProperty");
      const names = props.map((x) => String(x.key?.name));
      const state = props.find((x) => x.key?.name === "accessibilityState");
      if (state && names.some((n) => n.startsWith("accessibility") && n !== "accessibilityState")) found.push({ line: p.node.loc.start.line, names, keys: keysOf(state.value) });
    },
  });
  return found;
}

describe("every source file", () => {
  const files = [...sources(path.join(ROOT, "src")), ...sources(path.join(ROOT, "app"))]
    .map((f) => ({ f, name: path.relative(ROOT, f).replace(/\\/g, "/"), code: fs.readFileSync(f, "utf8") }))
    .filter((x) => x.code.includes("accessibilityState"));
  const states = files.flatMap((x) => statesIn(x.code, x.f).map((s) => ({ ...s, at: `${x.name}:${s.line}` })));

  it("the gate itself is not blind: it sees every state written in the source", () => {
    // The total falls as screens move to the shared parts (93 → 40 with the 2.4.4 design), so a fixed number says nothing: compare with the text itself.
    const written = files.map((x) => ({ name: x.name, want: (x.code.match(/\saccessibilityState=\{/g) ?? []).length, got: statesIn(x.code, x.f).length }));
    expect(written.filter((x) => x.got < x.want)).toEqual([]);
    expect(written.reduce((sum, x) => sum + x.want, 0)).toBeGreaterThan(20);
    for (const shared of ["Button", "Chip", "Tabs", "ListRow"]) expect(written.map((x) => x.name)).toContain(`src/components/ui/${shared}.tsx`);
    // Props prepared as an object: no screen writes them that way today; the reader must still see the first one that does.
    const prepared = 'const row = selecting ? { accessibilityRole: "checkbox", accessibilityState: { checked: on, disabled: off } } : {};';
    expect(statesIn(prepared, path.join(ROOT, "src/x.tsx"))).toEqual([{ line: 1, names: ["accessibilityRole", "accessibilityState"], keys: ["checked", "disabled"] }]);
  });

  it("each state goes through the shared rule", () => {
    const missed = files
      .map((x) => ({ name: x.name, want: statesIn(x.code, x.f).length, got: (build(x.code, x.f).match(/\.\.\._ariaState\d*\(/g) ?? []).length }))
      .filter((x) => x.want !== x.got);
    expect(missed).toEqual([]);
  });

  it("each element with a state says its role; a disabled state comes with a really disabled control", () => {
    expect(states.filter((s) => !s.names.includes("accessibilityRole") && !s.names.includes("role")).map((s) => s.at)).toEqual([]);
    expect(states.filter((s) => s.keys.includes("disabled") && !s.names.includes("disabled")).map((s) => s.at)).toEqual([]);
  });

  it("a button never carries `aria-selected` by hand (invalid there, not announced)", () => {
    expect(files.filter((x) => /aria-selected=/.test(x.code)).map((x) => x.name)).toEqual([]);
  });
});

describe("the build rule", () => {
  const flat = (code: string) => build(code).replace(/\s+/g, " ");

  it("passes the state, the role and whether the element names its own aria-current", () => {
    const out = flat(`
      const a = <P accessibilityRole="tab" accessibilityState={{ selected: s }} />;
      const b = <P role={r} accessibilityState={st} aria-current={c} />;
      const c = <P accessibilityState={st} {...rest} />;
      const d = { accessibilityRole: "checkbox", accessibilityState: { checked: x } };`);
    expect(out).toContain('import { ariaState as _ariaState } from "@/utils/ariaState";');
    expect(out).toContain('<P accessibilityRole="tab" {..._ariaState({ selected: s }, "tab")} />');
    expect(out).toContain("<P role={r} {..._ariaState(st, r, true)} aria-current={c} />");
    expect(out).toContain("<P {..._ariaState(st, undefined)} {...rest} />");
    expect(out).toContain('{ accessibilityRole: "checkbox", ..._ariaState({ checked: x }, "checkbox") }');
    expect(out.match(/import /g)).toHaveLength(1);
  });

  it("leaves everything else alone: other files, plain data, tests and packages", () => {
    const plain = "const a = <P accessibilityRole=\"button\" />;\nconst b = { accessibilityState: s, other: 1 };\nconst c = { ...d, [accessibilityState]: 1 };";
    expect(build(plain)).toBe(plain);
    const used = '<P accessibilityState={s} />;';
    for (const dir of ["src/a/__tests__/x.test.tsx", "node_modules/p/x.tsx"]) expect(build(used, path.join(ROOT, dir))).toBe(used);
  });

  it("keeps Expo's own preset", () => {
    expect(config.presets).toEqual(["babel-preset-expo"]);
  });
});

describe("ariaState", () => {
  const os = Platform.OS;
  const on = (value: string) => { (Platform as { OS: string }).OS = value; };
  afterEach(() => on(os));

  it.each([
    ["button", { selected: true }, { "aria-pressed": true }],
    ["button", { selected: false, expanded: true }, { "aria-pressed": false, "aria-expanded": true }],
    [undefined, { checked: true }, { "aria-pressed": true }],
    ["radio", { selected: false }, { "aria-checked": false }],
    ["radio", { checked: true, disabled: true }, { "aria-checked": true }],
    ["checkbox", { checked: "mixed" as const }, { "aria-checked": "mixed" }],
    ["switch", { checked: false }, { "aria-checked": false }],
    ["tab", { selected: true }, { "aria-selected": true }],
    ["button", { expanded: false }, { "aria-expanded": false }],
    ["button", { busy: true, disabled: true }, { "aria-busy": true }],
    ["button", {}, {}],
  ])("browser: %s %j", (role, state, aria) => {
    on("web");
    expect(ariaState(state, role)).toEqual({ accessibilityState: state, ...aria });
  });

  it("an element that names its own aria-current is not also a pressed button; its other states stay", () => {
    on("web");
    expect(ariaState({ selected: true, expanded: false }, "button", true)).toEqual({ accessibilityState: { selected: true, expanded: false }, "aria-expanded": false });
  });

  it("phone app: nothing changes; no state → nothing added", () => {
    on("android");
    expect(ariaState({ selected: true }, "button")).toEqual({ accessibilityState: { selected: true } });
    on("web");
    expect(ariaState(undefined, "button")).toEqual({ accessibilityState: undefined });
  });
});
