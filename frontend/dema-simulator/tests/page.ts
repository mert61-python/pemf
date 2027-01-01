/**
 * Testlerin belge taklidi: pakete giren `index.html` ayrıştırılır, sayfa düzeni (`src/layout.ts`, `views.ts`, `home.ts`, `cabin.ts`) onun üzerinde
 * koşar. Yalnız bu kodun kullandığı kadarı vardır; bilinmeyen seçici sessizce boş dönmez, hata verir.
 */
type Listener = { type: string; run: (event: FakeEvent) => void; capture: boolean; once: boolean };
export type FakeEvent = { type: string; target: Element; stopped: boolean; stopPropagation(): void; stopImmediatePropagation(): void; preventDefault(): void };
const VOID = new Set(['input', 'img', 'hr', 'br', 'meta', 'link']);
const REFLECTED = ['id', 'type', 'min', 'max', 'step', 'href', 'src'];
let watched: { target: Element; names: string[]; run: () => void }[] = [];
const changed = (target: Element, name: string) => watched.filter((item) => item.target === target && item.names.includes(name)).forEach((item) => item.run());

export class Text {
  parentElement: Element | null = null;
  constructor(public textContent: string) {}
}
type Node = Element | Text;

export class Element {
  childNodes: Node[] = [];
  parentElement: Element | null = null;
  attributes = new Map<string, string>();
  listeners: Listener[] = [];
  style = { values: new Map<string, string>(), setProperty(name: string, value: string) { this.values.set(name, value); } };
  dataset: Record<string, string>;
  value = '';
  checked = false;
  validity: object = { valid: true, badInput: false };
  [key: string]: unknown;
  constructor(readonly tagName: string) {
    this.dataset = new Proxy({}, {
      get: (_, name) => this.attributes.get(`data-${String(name).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`),
      set: (_, name, value) => (this.setAttribute(`data-${String(name).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, String(value)), true),
    });
    for (const name of REFLECTED) Object.defineProperty(this, name, { get: () => this.attributes.get(name) ?? '', set: (value) => this.setAttribute(name, String(value)) });
    for (const name of ['hidden', 'open', 'disabled']) Object.defineProperty(this, name, { get: () => this.attributes.has(name), set: (value) => void this.toggleAttribute(name, Boolean(value)) });
  }
  get className() { return this.attributes.get('class') ?? ''; }
  set className(value: string) { this.setAttribute('class', value); }
  set htmlFor(value: string) { this.setAttribute('for', value); }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (...added: string[]) => void (this.className = [...new Set([...names(), ...added])].join(' ')),
      contains: (name: string) => names().includes(name),
      toggle: (name: string, on: boolean) => void (this.className = [...names().filter((item) => item !== name), ...(on ? [name] : [])].join(' ')),
    };
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    changed(this, name);
  }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { if (this.attributes.delete(name)) changed(this, name); }
  toggleAttribute(name: string, on: boolean) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); }

  get children() { return this.childNodes.filter((node): node is Element => node instanceof Element); }
  get firstChild(): Node | null { return this.childNodes[0] ?? null; }
  get lastChild(): Node | null { return this.childNodes.at(-1) ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get textContent(): string { return this.childNodes.map((node) => node.textContent).join(''); }
  set textContent(value: string | null) { this.replaceChildren(...(value ? [value] : [])); }
  get options() { return this.children.map((option) => ({ value: option.getAttribute('value') ?? '', text: option.textContent })); }
  #adopt(nodes: (Node | string)[]): Node[] {
    return nodes.map((node) => {
      const child = typeof node === 'string' ? new Text(node) : node;
      child.parentElement?.childNodes.splice(child.parentElement.childNodes.indexOf(child), 1);
      child.parentElement = this;
      return child;
    });
  }
  #insert(at: () => number, nodes: (Node | string)[]) {
    const adopted = this.#adopt(nodes);
    this.childNodes.splice(at(), 0, ...adopted);
  }
  append(...nodes: (Node | string)[]) { this.#insert(() => this.childNodes.length, nodes); }
  prepend(...nodes: (Node | string)[]) { this.#insert(() => 0, nodes); }
  before(...nodes: (Node | string)[]) { this.parentElement!.#insert(() => this.parentElement!.childNodes.indexOf(this), nodes); }
  after(...nodes: (Node | string)[]) { this.parentElement!.#insert(() => this.parentElement!.childNodes.indexOf(this) + 1, nodes); }
  replaceChildren(...nodes: (Node | string)[]) {
    for (const node of this.childNodes) node.parentElement = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  remove() {
    this.parentElement?.childNodes.splice(this.parentElement.childNodes.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(other: unknown): boolean { return other === this || this.children.some((child) => child.contains(other)); }
  get all(): Element[] { return this.children.flatMap((child) => [child, ...child.all]); }
  querySelectorAll(selector: string): Element[] { return this.all.filter((element) => element.matches(selector)); }
  querySelector(selector: string): Element | null { return this.querySelectorAll(selector)[0] ?? null; }
  matches(selector: string): boolean { return split(selector, ',').some((part) => matchesPath(this, part.trim())); }
  closest(selector: string): Element | null { return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null); }
  /** Ekranda mı: kendisi ve üstündekiler gizli ya da kapalı bölümde değil. */
  get shown(): boolean {
    const box = this.parentElement;
    if (this.attributes.has('hidden')) return false;
    if (box?.tagName === 'details' && !box.attributes.has('open') && this.tagName !== 'summary') return false;
    return box ? box.shown : this.tagName === 'html';
  }

  addEventListener(type: string, run: (event: FakeEvent) => void, options?: boolean | { capture?: boolean; once?: boolean }) {
    const { capture = false, once = false } = typeof options === 'object' ? options : { capture: options };
    this.listeners.push({ type, run, capture, once });
  }
  dispatchEvent({ type }: { type: string }) {
    const path: Element[] = [];
    for (let at: Element | null = this; at; at = at.parentElement) path.push(at);
    const event: FakeEvent = { type, target: this, stopped: false, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; }, preventDefault() {} };
    const run = (element: Element, capture: boolean) => {
      for (const listener of element.listeners.filter((item) => item.type === type && item.capture === capture)) {
        if (event.stopped) return;
        if (listener.once) element.listeners.splice(element.listeners.indexOf(listener), 1);
        listener.run(event);
      }
    };
    for (const element of [...path].reverse()) run(element, true);
    for (const element of path) run(element, false);
    return true;
  }
  click() {
    if (this.attributes.has('disabled')) return;
    if (this.getAttribute('type') === 'checkbox') {
      this.checked = !this.checked;
      this.dispatchEvent({ type: 'input' });
    }
    this.dispatchEvent({ type: 'click' });
  }
  focus() { (globalThis.document as unknown as { activeElement: unknown }).activeElement = this; }
}

/** Virgül ya da boşlukla böler; parantez ve köşeli ayraç içini bölmez. */
function split(text: string, at: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const letter of text) {
    if ('(['.includes(letter)) depth += 1;
    if (')]'.includes(letter)) depth -= 1;
    if (letter === at && !depth) parts.push('');
    else parts[parts.length - 1] += letter;
  }
  return parts;
}
function matchesPath(element: Element, path: string): boolean {
  const steps = split(path, ' ').filter(Boolean), last = steps.pop()!;
  if (!matchesOne(element, last)) return false;
  if (!steps.length) return true;
  const combinator = '>+~'.includes(steps.at(-1)!) ? steps.pop()! : ' ', rest = steps.join(' '), box = element.parentElement;
  if (!box) return false;
  if (combinator === '>') return matchesPath(box, rest);
  if (combinator === ' ') return ancestors(element).some((item) => matchesPath(item, rest));
  const earlier = box.children.slice(0, box.children.indexOf(element));
  return (combinator === '+' ? earlier.slice(-1) : earlier).some((item) => matchesPath(item, rest));
}
const ancestors = (element: Element): Element[] => (element.parentElement ? [element.parentElement, ...ancestors(element.parentElement)] : []);
function matchesOne(element: Element, compound: string): boolean {
  let rest = compound;
  while (rest) {
    const [whole, tag, id, name, attribute, value, pseudo] = /^(?:([a-z][a-z0-9]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:(has|not)\()/i.exec(rest) ?? [];
    if (!whole) throw Error(`Belge taklidi bu seçiciyi bilmiyor: ${compound}`);
    let end = whole.length;
    if (tag && tag !== '*' && element.tagName !== tag) return false;
    if (id && element.getAttribute('id') !== id) return false;
    if (name && !element.classList.contains(name)) return false;
    if (attribute && (value === undefined ? !element.attributes.has(attribute) : element.getAttribute(attribute) !== value)) return false;
    if (pseudo) {
      let depth = 1;
      for (; depth; end += 1) depth += rest[end] === '(' ? 1 : rest[end] === ')' ? -1 : 0;
      const inner = rest.slice(whole.length, end - 1);
      if (pseudo === 'has' ? !element.querySelector(inner) : element.matches(inner)) return false;
    }
    rest = rest.slice(end);
  }
  return true;
}

export function parse(html: string): Element {
  const root = new Element('html');
  let at = root;
  for (const [, comment, close, tag, attributes, text] of html.replace(/<!doctype[^>]*>/i, '').matchAll(/(<!--[\s\S]*?-->)|<\/([a-z][a-z0-9]*)>|<([a-z][a-z0-9]*)((?:[^>"]|"[^"]*")*)>|([^<]+)/gi)) {
    if (comment) continue;
    if (text) { if (text.trim()) at.append(text.replace(/\s+/g, ' ')); continue; }
    if (close) { if (close !== 'html') at = at.parentElement ?? root; continue; }
    if (tag === 'html') continue;
    const element = new Element(tag);
    for (const [, name, value] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) element.attributes.set(name, value ?? '');
    element.value = element.getAttribute('value') ?? '';
    element.checked = element.attributes.has('checked');
    at.append(element);
    if (!VOID.has(tag) && !attributes.endsWith('/')) at = element;
  }
  for (const select of root.querySelectorAll('select')) select.value = (select.querySelector('option[selected]') ?? select.querySelector('option'))?.getAttribute('value') ?? '';
  return root;
}

/** Sayfayı kurar ve genel adları (`document`, `el`, …) ona bağlar. */
export function openPage(html: string): { page: Element; el(id: string): Element } {
  watched = [];
  const page = parse(html), el = (id: string) => page.querySelector(`[id="${id}"]`) as Element;
  const document = {
    documentElement: page, body: page.querySelector('body'), activeElement: null as unknown, listeners: [] as Listener[],
    createElement: (tag: string) => new Element(tag), querySelector: (selector: string) => page.querySelector(selector), querySelectorAll: (selector: string) => page.querySelectorAll(selector),
    addEventListener() {},
  };
  class MutationObserver { constructor(readonly run: () => void) {} observe(target: Element, { attributeFilter }: { attributeFilter: string[] }) { watched.push({ target, names: attributeFilter, run: this.run }); } }
  Object.assign(globalThis, { document, el, MutationObserver, Element, HTMLInputElement: Element, Event: class { constructor(readonly type: string) {} } });
  return { page, el };
}
