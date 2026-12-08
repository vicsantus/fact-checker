// Tiny element builder. Everything goes through textContent, never innerHTML:
// model output and page text are untrusted, and YouTube enforces Trusted Types.
type Props = Record<string, string | boolean | ((e: any) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | string | false | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (typeof v === 'boolean') v && el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export const safeUrl = (url: string) => /^https?:\/\//i.test(url) ? url : undefined;
