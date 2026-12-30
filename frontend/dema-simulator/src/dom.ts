type Child = Node | string;

/** Küçük öğe kurucu: `build('p', { className: 'muted' }, 'metin')`. */
export function build<K extends keyof HTMLElementTagNameMap>(tag: K, properties: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element, properties);
  element.append(...children);
  return element;
}

export function button(label: string, run: () => void, className = 'quiet'): HTMLButtonElement {
  const element = build('button', { type: 'button', className, textContent: label });
  element.addEventListener('click', run);
  return element;
}
