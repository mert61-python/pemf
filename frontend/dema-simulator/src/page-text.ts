/** Hocanın sayfasındaki metinleri (index.html) sayfa diline çevirir; hocanın betiklerinden ÖNCE bir kez koşar. */
const ATTRIBUTES = ['aria-label', 'alt', 'title', 'placeholder', 'label', 'value'];

export function translatePage(page: Document, translate: (text: string) => string): void {
  const change = (text: string): string => {
    const core = text.replace(/\s+/g, ' ').trim();
    if (!core) return text;
    const translated = translate(core);
    return translated === core ? text : text.replace(/^(\s*)[\s\S]*?(\s*)$/, (_all, before: string, after: string) => before + translated + after);
  };
  const texts = page.createTreeWalker(page.documentElement, 4 /* SHOW_TEXT */);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (!/^(SCRIPT|STYLE)$/i.test(node.parentElement?.tagName ?? '')) node.nodeValue = change(node.nodeValue ?? '');
  }
  for (const element of page.querySelectorAll(ATTRIBUTES.map((name) => `[${name}]`).join(','))) {
    for (const name of ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (value && !(name === 'value' && !element.matches('input:not([type]), input[type="text"]'))) element.setAttribute(name, change(value));
    }
  }
}
