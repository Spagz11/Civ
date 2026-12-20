/** Tiny element builder: h('div', { class: 'x', onclick }, child, 'text'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

let toastTimer = 0;
/** A short message near the top of the screen. */
export function toast(root: HTMLElement, text: string, banner = false, ms = 2200, onTap?: () => void): void {
  root.querySelector('.toast')?.remove();
  const el = h('div', { class: `toast panel${banner ? ' banner' : ''}${onTap ? ' tappable' : ''}`, onclick: onTap ? () => { el.remove(); onTap(); } : null }, text, onTap ? h('span', { class: 'go' }, ' ▸ show') : null);
  root.append(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), ms);
}
