/** Petites aides DOM : pas de framework, pas de dépendance, rien à installer. */

type Child = Node | string | number | null | undefined | false | Child[];

export interface Props {
  class?: string;
  text?: string;
  html?: string;
  style?: string;
  title?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  on?: Record<string, EventListener>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.html !== undefined) node.innerHTML = props.html;
  if (props.style) node.setAttribute('style', props.style);
  if (props.title) node.title = props.title;
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const [event, handler] of Object.entries(props.on ?? {})) {
    node.addEventListener(event, handler);
  }
  append(node, children);
  return node;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function svg(markup: string): Element {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = markup;
  return wrapper.firstElementChild!;
}

/** Télécharge des octets côté navigateur, sans serveur. */
export function download(filename: string, data: BlobPart, type = 'application/octet-stream'): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = h('a', { attrs: { href: url, download: filename } });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Demande un fichier à l'utilisateur. */
export function pickFile(accept: string): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = h('input', { attrs: { type: 'file', accept } });
    input.addEventListener('change', () => resolve(input.files?.[0]));
    input.click();
  });
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export function toast(message: string, kind: 'info' | 'error' = 'info', action?: ToastAction): void {
  document.querySelectorAll('.toast--action').forEach((old) => old.remove());
  const node = h('div', { class: `toast toast--${kind}${action ? ' toast--action' : ''}`, text: message });
  if (action) {
    node.appendChild(
      h('button', {
        class: 'toast-btn',
        text: action.label,
        on: {
          click: () => {
            node.remove();
            action.run();
          },
        },
      }),
    );
  }
  document.body.appendChild(node);
  const delay = action ? 5000 : 2600;
  setTimeout(() => node.classList.add('toast--out'), delay);
  setTimeout(() => node.remove(), delay + 600);
}

/** Pelote qui tourne en déroulant son fil : montrée pendant les affichages longs. */
export function loader(label = 'Chargement…'): HTMLElement {
  return h(
    'div',
    { class: 'loader', attrs: { role: 'status', 'aria-live': 'polite' } },
    svg(`<svg class="loader-yarn" viewBox="0 0 120 64" aria-hidden="true">
      <path class="loader-thread" d="M48 44 C64 58 80 34 96 46 S112 52 118 48" fill="none" stroke="#e3a21a" stroke-width="2.6" stroke-linecap="round"/>
      <g class="loader-ball">
        <circle cx="32" cy="32" r="22" fill="#e3a21a"/>
        <clipPath id="loader-clip"><circle cx="32" cy="32" r="22"/></clipPath>
        <g clip-path="url(#loader-clip)" fill="none" stroke="#8a5a00" stroke-width="2.2" stroke-linecap="round" opacity=".75">
          <path d="M11 16c13 3 31 16 39 34"/><path d="M8 25c13 1 29 12 34 29"/><path d="M14 9c14 4 32 18 40 31"/>
          <path d="M48 12c-15 4-31 18-36 36"/><path d="M55 23c-14 1-27 13-31 30"/>
        </g>
      </g>
    </svg>`),
    h('p', { class: 'loader-text', text: label }),
  );
}

/** Lance `run` après que le navigateur a dessiné l'écran actuel (pour laisser apparaître la pelote). */
export function afterPaint(run: () => void): void {
  requestAnimationFrame(() => setTimeout(run, 0));
}
