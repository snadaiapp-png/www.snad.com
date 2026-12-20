/**
 * SNAD — Server-side HTML sanitization (the XSS boundary).
 *
 * Rich text and SVG are ALWAYS sanitized here before being persisted.
 * Never trust client HTML: the editor may be bypassed by crafted requests.
 *
 * Strategy: tokenize the input into tags and text. Text is HTML-escaped.
 * Tags are kept only if the element is allow-listed and every attribute is
 * allow-listed with a safe value. <script>/<style>/<iframe>/comments and
 * event handlers never survive.
 */

const ALLOWED_TAGS = new Set([
  'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'u', 's',
  'a', 'br', 'hr', 'blockquote', 'span', 'div', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'img',
]);

const URI_ATTRIBUTES = new Set(['href', 'src']);

const ALLOWED_ATTRS = new Set([
  'href', 'src', 'title', 'alt', 'dir', 'align', 'colspan', 'rowspan', 'target', 'rel',
]);

const SAFE_DIR = new Set(['rtl', 'ltr', 'auto']);

function safeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  const lower = url.toLowerCase().replace(/[\s\0]/g, '');
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url; // site-relative
  if (/^https?:\/\//i.test(url)) return url;
  if (/^(mailto|tel):/i.test(url)) return url;
  return null;
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sanitizeAttrs(tag: string, attrText: string): string {
  const out: string[] = [];
  const attrRe = /([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = attrRe.exec(attrText)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    if (!ALLOWED_ATTRS.has(name) || name.startsWith('on') || seen.has(name)) continue;
    seen.add(name);
    if (URI_ATTRIBUTES.has(name)) {
      const u = safeUrl(value);
      if (u === null) continue;
      // <img> may only reference site-relative media paths — no hotlinking, no data URIs.
      if (tag === 'img' && !u.startsWith('/api/v1/media/') && !u.startsWith('/')) continue;
      out.push(`${name}="${escapeText(u)}"`);
      continue;
    }
    if (name === 'dir' && !SAFE_DIR.has(value.toLowerCase())) continue;
    if (name === 'target') {
      out.push('target="_blank" rel="noopener noreferrer"');
      continue;
    }
    if (name === 'rel') continue; // forced with target above
    if (name === 'align' && !/^(left|right|center|justify)$/i.test(value)) continue;
    if ((name === 'colspan' || name === 'rowspan') && !/^\d{1,2}$/.test(value)) continue;
    out.push(`${name}="${escapeText(value.slice(0, 500))}"`);
  }
  return out.length ? ' ' + out.join(' ') : '';
}

/** Sanitize rich-text HTML. Safe to call on any input; output is inert HTML. */
export function sanitizeRichText(html: string): string {
  if (!html || typeof html !== 'string') return '';
  if (html.length > 100_000) html = html.slice(0, 100_000);

  // Drop dangerous containers entirely (with their content) and comments.
  let src = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|link|meta|base)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|link|meta|base)[^>]*\/?>/gi, '');

  const tokenRe = /<\/?[a-zA-Z][^>]*>/g;
  let result = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src)) !== null) {
    result += escapeText(src.slice(last, m.index));
    last = m.index + m[0].length;
    const token = m[0];
    const isClosing = token.startsWith('</');
    const isSelfClosing = token.endsWith('/>');
    const nameMatch = token.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/);
    const name = nameMatch ? nameMatch[1].toLowerCase() : '';
    if (!ALLOWED_TAGS.has(name)) continue; // drop unknown tags (text already escaped)
    if (isClosing) {
      result += `</${name}>`;
      continue;
    }
    const attrText = token.replace(/^<\/?[a-zA-Z][a-zA-Z0-9]*/, '').replace(/\/?>$/, '');
    const attrs = sanitizeAttrs(name, attrText);
    // Drop elements whose only security-relevant attribute was filtered out:
    // an <img> without a valid src and an <a> without a valid href are removed.
    if (name === 'img' && !attrs.includes('src=')) continue;
    if (name === 'a' && !attrs.includes('href=')) continue;
    result += `<${name}${attrs}${isSelfClosing ? ' /' : ''}>`;
  }
  result += escapeText(src.slice(last));
  return result;
}

/** Remove every tag — plain text only (titles, subjects, alt fields). */
export function stripTags(html: string): string {
  if (!html) return '';
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sanitize an SVG source: no scripts, no event handlers, no external entities. */
export function sanitizeSvg(svg: string): string {
  if (!svg || typeof svg !== 'string') return '';
  let s = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|foreignObject|iframe|object|embed)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, (full, attr, raw) => {
      const value = String(raw).replace(/^['"]|['"]$/g, '');
      return safeUrl(value) !== null ? full : '';
    })
    .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  return s.slice(0, 1_000_000);
}
