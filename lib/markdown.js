// Tiny Markdown for page content: ## and ### headings, paragraphs, lists, tables, quotes, images,
// **bold**, *italic*, `code`, [links](url). Special link: [text](cta:quote) opens the request form
// on that tab and records which page the visitor came from. No dependencies.
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
const plain = s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '');

function parseFrontMatter(src, file) {
  const m = src.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing front matter. The file must start with a line of three dashes.`);
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i < 1) throw new Error(`${file}: cannot read front matter line "${line}". Use key: value`);
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: m[2] };
}

function inline(s, ctx) {
  s = esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    if (!alt.trim()) throw new Error(`${ctx.file}: image ${src} needs alt text, like ![describe the image](${src})`);
    return `<img src="${src}" alt="${alt}" loading="lazy">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
    const cta = href.match(/^cta:(desk|visit|course|quote)$/);
    if (cta) return `<a href="/?type=${cta[1]}&amp;from=${ctx.slug}#request" data-cta="${cta[1]}" data-from="${ctx.slug}">${text}</a>`;
    if (href.startsWith('cta:')) throw new Error(`${ctx.file}: unknown link ${href}. Use cta:desk, cta:visit, cta:course or cta:quote`);
    return /^https?:\/\//.test(href) ? `<a href="${href}" rel="noopener">${text}</a>` : `<a href="${href}">${text}</a>`;
  });
  return s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
}

function table(rows, ctx) {
  if (rows.length < 3 || !/^\|?[\s:|-]+\|?$/.test(rows[1])) throw new Error(`${ctx.file}: a table needs a header row, a |---|---| row, and at least one data row`);
  const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  const row = (r, t) => `<tr>${cells(r).map(c => `<${t}>${inline(c, ctx)}</${t}>`).join('')}</tr>`;
  return `<div class="tw"><table>${row(rows[0], 'th')}${rows.slice(2).map(r => row(r, 'td')).join('')}</table></div>`;
}

function renderMarkdown(body, ctx) {
  const out = [], headings = [], faq = [];
  let para = [], list = null, quote = [], rows = [], faqMode = false, cur = null;
  const note = t => { if (cur) cur.a.push(plain(t)); };
  const flush = () => {
    if (para.length) { const t = para.join(' '); out.push(`<p>${inline(t, ctx)}</p>`); note(t); para = []; }
    if (list) { out.push(`<${list.t}>${list.items.map(x => `<li>${inline(x, ctx)}</li>`).join('')}</${list.t}>`); list.items.forEach(note); list = null; }
    if (quote.length) { out.push(`<blockquote><p>${inline(quote.join(' '), ctx)}</p></blockquote>`); quote = []; }
    if (rows.length) { out.push(table(rows, ctx)); rows = []; }
  };
  for (const raw of body.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd(); let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      flush();
      const lvl = m[1].length, text = m[2].trim();
      if (lvl === 1) throw new Error(`${ctx.file}: do not start a heading with a single #. The title in the front matter is the page's H1. Use ## for sections.`);
      if (lvl > 3) throw new Error(`${ctx.file}: use only ## and ### headings`);
      const id = slugify(text); headings.push({ lvl, text, id });
      out.push(`<h${lvl} id="${id}">${inline(text, ctx)}</h${lvl}>`);
      if (lvl === 2) { faqMode = /^(faq|frequently asked questions|questions)\b/i.test(text); cur = null; }
      if (lvl === 3 && faqMode) { cur = { q: plain(text), a: [] }; faq.push(cur); }
      continue;
    }
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { if (!list || list.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (!list || list.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if (/^>\s?/.test(line)) { if (!quote.length) flush(); quote.push(line.replace(/^>\s?/, '')); continue; }
    if (/^\|.*\|$/.test(line.trim())) { if (!rows.length) flush(); rows.push(line.trim()); continue; }
    if (list || rows.length || quote.length) flush();
    para.push(line.trim());
  }
  flush();
  const words = plain(body).replace(/[#>|]/g, ' ').split(/\s+/).filter(w => /\w/.test(w)).length;
  return { html: out.join('\n'), headings, faq: faq.filter(f => f.a.length).map(f => ({ q: f.q, a: f.a.join(' ') })), words };
}

module.exports = { parseFrontMatter, renderMarkdown, slugify, esc };
