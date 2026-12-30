/**
 * Hocanın Studio'sundaki (upstream/web) ekran metinlerini bulur ve derlemede sözlük çağrısına çevirir.
 *
 * Betiklerde her dizgi ya sözlüktedir (`src/i18n/upstream.json` → `texts`) ya da ekrana çıkmayan teknik addır (`neutral`); ikisinde de
 * olmayan dizgi derlemeyi durdurur. Böylece kaynağın yeni sürümünde gelen Türkçe metin çevrilmeden ürüne giremez.
 */
import { parseAst } from "vite";

export type Found = { start: number; end: number; text: string; holes: string[] };
type Node = { type: string; start: number; end: number; [key: string]: unknown };

/** Bu çağrıların dizgi değişkenleri kimlik / seçici / olay adıdır, ekrana çıkmaz. */
const NAME_CALLS = new Set([
  "el", "getElementById", "querySelector", "querySelectorAll", "addEventListener", "removeEventListener", "getContext", "createElement",
  "getAttribute", "removeAttribute", "toggle", "add", "remove", "contains", "closest", "getUniformLocation", "getAttribLocation", "uniform",
  "getItem", "setItem", "split", "join", "endsWith", "startsWith", "includes", "indexOf", "replace", "matchMedia", "fetch", "api", "hasOwn", "get",
]);
/** Atanan alan adı: ekrana çıkmayan özellikler. */
const NAME_PROPERTIES = new Set([
  "className", "strokeStyle", "fillStyle", "shadowColor", "textAlign", "lineCap", "lineJoin", "font", "type", "href", "scope", "src", "light", "state", "level", "kind", "id",
  "region", "placement", "lower", "coil", "axis", "method", "color", "zone",
]);

const isNode = (value: unknown): value is Node => !!value && typeof value === "object" && typeof (value as Node).type === "string";

function calleeName(node: Node): string {
  const callee = node.callee as Node;
  if (callee.type === "Identifier") return String(callee.name);
  const property = callee.property as Node | undefined;
  return callee.type === "MemberExpression" && property?.type === "Identifier" ? String(property.name) : "";
}

const propertyName = (node: Node): string => String((node as { name?: string }).name ?? (node as { value?: unknown }).value ?? "");

/** Betikteki ekrana çıkabilecek dizgiler, konumlarıyla. Şablon dizgisinin boşlukları `{0}`, `{1}` … olur. */
export function scanScript(code: string): Found[] {
  const found: Found[] = [];
  const visit = (node: Node, shown: boolean): void => {
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || node.type === "ImportExpression") return;
    if (node.type === "ExpressionStatement" && typeof node.directive === "string") return;
    if (node.type === "Literal") {
      if (shown && typeof node.value === "string") found.push({ start: node.start, end: node.end, text: node.value, holes: [] });
      return;
    }
    if (node.type === "TemplateLiteral") {
      const holes = node.expressions as Node[];
      if (shown) {
        const parts = (node.quasis as { value: { cooked: string } }[]).map((quasi) => quasi.value.cooked);
        found.push({ start: node.start, end: node.end, text: parts.map((part, i) => (i ? `{${i - 1}}${part}` : part)).join(""), holes: holes.map((hole) => `${hole.start}:${hole.end}`) });
      }
      for (const hole of holes) visit(hole, shown);
      return;
    }
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const name = calleeName(node), named = NAME_CALLS.has(name);
      visit(node.callee as Node, shown);
      (node.arguments as Node[]).forEach((argument, i) => {
        const plain = argument.type === "Literal" || argument.type === "TemplateLiteral" || argument.type === "ConditionalExpression";
        visit(argument, shown && !(plain && (named || (name === "setAttribute" && i === 0))));
      });
      return;
    }
    if (node.type === "BinaryExpression" && /^[!=]=/.test(String(node.operator))) {
      for (const side of [node.left, node.right] as Node[]) visit(side, shown && side.type !== "Literal");
      return;
    }
    if (node.type === "SwitchCase") {
      if (isNode(node.test) && node.test.type !== "Literal") visit(node.test, shown);
      for (const item of node.consequent as Node[]) visit(item, shown);
      return;
    }
    if (node.type === "MemberExpression") {
      visit(node.object as Node, shown);
      if (node.computed) visit(node.property as Node, shown && (node.property as Node).type !== "Literal");
      return;
    }
    if (node.type === "Property") {
      if (node.computed) visit(node.key as Node, false);
      visit(node.value as Node, shown && !NAME_PROPERTIES.has(propertyName(node.key as Node)));
      return;
    }
    if (node.type === "AssignmentExpression") {
      const left = node.left as Node;
      visit(left, shown);
      const target = left.type === "MemberExpression" ? propertyName(left.property as Node) : "";
      visit(node.right as Node, shown && !NAME_PROPERTIES.has(target));
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.filter(isNode).forEach((item) => visit(item, shown));
      else if (isNode(value)) visit(value, shown);
    }
  };
  visit(parseAst(code) as unknown as Node, true);
  return found.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Sözlükteki dizgileri `__t("…")` / `__t("… {0} …", x)` çağrısına çevirir; gerisi olduğu gibi kalır. */
export function translateScript(code: string, inDictionary: (text: string) => boolean): string {
  const items = scanScript(code).filter((item) => inDictionary(item.text));
  const write = (from: number, to: number): string => {
    let out = "", at = from;
    for (const item of items) {
      if (item.start < at || item.end > to) continue;
      out += code.slice(at, item.start);
      const holes = item.holes.map((hole) => hole.split(":").map(Number)).map(([start, end]) => write(start, end));
      out += `__t(${[JSON.stringify(item.text), ...holes.map((hole) => `(${hole})`)].join(", ")})`;
      at = item.end;
    }
    return out + code.slice(at, to);
  };
  return write(0, code.length);
}

const TEXT_ATTRIBUTES = ["aria-label", "alt", "title", "placeholder", "label", "content", "value"];
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&nbsp;": "\u00a0" };
export const plain = (text: string): string => text.replace(/&\w+;/g, (entity) => ENTITIES[entity] ?? entity).replace(/\s+/g, " ").trim();

/** Sayfadaki metin düğümleri ve okunan öznitelikler (boşluklar tek boşluk). */
export function scanHtml(html: string): string[] {
  const found: string[] = [];
  const clean = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, "<x>");
  for (const [, tag, text] of clean.matchAll(/(<[^>]*>)([^<]*)/g)) {
    for (const name of TEXT_ATTRIBUTES) {
      if (name === "content" && !/name="description"/.test(tag)) continue;
      if (name === "value" && !(/<input\b/.test(tag) && !/type="(radio|range|checkbox|number)"/.test(tag))) continue;
      const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
      if (value) found.push(plain(value));
    }
    if (plain(text)) found.push(plain(text));
  }
  return found;
}
