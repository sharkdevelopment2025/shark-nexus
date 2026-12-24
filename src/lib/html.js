import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const render = (v) => {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
};

export const html = (strings, ...values) =>
  new Raw(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

const iconDir = path.join(path.dirname(createRequire(import.meta.url).resolve('lucide-static/package.json')), 'icons');
const iconCache = new Map();
export function icon(name, cls = '') {
  if (!iconCache.has(name)) {
    let svg;
    try {
      if (!/^[a-z0-9-]+$/.test(name)) throw new Error('bad name');
      svg = readFileSync(path.join(iconDir, `${name}.svg`), 'utf8');
    } catch {
      svg = readFileSync(path.join(iconDir, 'sparkles.svg'), 'utf8');
    }
    iconCache.set(name, svg.replace(/<!--.*?-->\s*/s, '').replace(/\s*class="[^"]*"/, '').replace(/\n\s*/g, ' '));
  }
  return raw(iconCache.get(name).replace('<svg', `<svg class="icon ${esc(cls)}" aria-hidden="true" focusable="false"`));
}

// Small, safe formatting for admin-written text: headings, lists, bold and links.
export function markdown(text) {
  const inline = (s) => esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2">$1</a>');
  let out = '';
  let list = false;
  let para = [];
  const flush = () => {
    if (para.length) out += `<p>${para.map(inline).join('<br>')}</p>`;
    para = [];
    if (list) out += '</ul>';
    list = false;
  };
  for (const line of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (!line.trim()) flush();
    else if (line.startsWith('## ')) { flush(); out += `<h2>${inline(line.slice(3))}</h2>`; }
    else if (/^[-*] /.test(line)) {
      if (!list) { flush(); out += '<ul>'; list = true; }
      out += `<li>${inline(line.slice(2))}</li>`;
    } else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return raw(out);
}

export const money = (pence) => `£${(Number(pence || 0) / 100).toFixed(2)}`;
export const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }) : '—');
export const dateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '—');
export const bytes = (n) => (n ? `${(Number(n) / 1048576).toFixed(1)} MB` : '');
