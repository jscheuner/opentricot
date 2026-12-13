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
