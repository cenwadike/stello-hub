// Turns content/*.md into pages: layout, internal links, call to action, structured data, sitemap entries.
const fs = require('fs'), path = require('path');
const { esc, render } = require('./util');
const { parseFrontMatter, renderMarkdown, slugify } = require('./markdown');

const RESERVED = new Set(['index', 'privacy', '404', 'blog', 'sitemap', 'robots', 'og-image']);
const TEXT_KEYS = /^(NAME|CITY|COUNTRY|STREET|PHONE|EMAIL|DOMAIN|HOURS_TEXT|HOURS_SHORT|DAY_PASS_PRICE|VISIT_MINUTES|PRICE_[A-Z]+)$/;
const yes = v => /^(true|yes)$/i.test(String(v || ''));
const newest = (a, b) => (b.meta.date || '').localeCompare(a.meta.date || '');
const uniq = a => [...new Set(a)];

function fill(text, vals, file) {   // prices and details come from site.config.json, so they never drift
    return text.replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => {
        if (!TEXT_KEYS.test(k) || !(k in vals)) throw new Error(`${file}: {{${k}}} is not available in content. Use NAME, CITY, DAY_PASS_PRICE, PRICE_WEBSITE, PRICE_ECOMMERCE, PRICE_MOBILE, PRICE_SOFTWARE, PRICE_SUPPORT, HOURS_TEXT, PHONE, EMAIL.`);
        return String(vals[k]);
    });
}

function loadContent(dir, vals, dev) {
    if (!fs.existsSync(dir)) return [];
    const pages = [], seen = new Set();
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.md') && !f.startsWith('_')).sort()) {
        const file = `content/${f}`, rawText = fs.readFileSync(path.join(dir, f), 'utf8');
        const { meta, body } = parseFrontMatter(fill(rawText, vals, file), file);
        const slug = slugify(meta.slug || f.replace(/\.md$/, '')), type = meta.type || 'blog', draft = yes(meta.draft);
        if (draft && !dev) continue;
        for (const k of ['title', 'description']) if (!meta[k]) throw new Error(`${file}: front matter needs "${k}"`);
        if (type === 'blog' && !/^\d{4}-\d{2}-\d{2}$/.test(meta.date || '')) throw new Error(`${file}: blog posts need date: YYYY-MM-DD`);
        if (!['blog', 'page'].includes(type)) throw new Error(`${file}: type must be blog or page`);
        if (!slug || RESERVED.has(slug)) throw new Error(`${file}: the address "${slug}" is reserved. Rename the file.`);
        if (seen.has(slug)) throw new Error(`${file}: another page already uses the address "${slug}"`);
        seen.add(slug);
        const md = renderMarkdown(body, { file, slug });
        if (!draft) {
            if (/\bTODO\b/.test(rawText)) throw new Error(`${file}: still contains TODO. Finish it, or keep draft: true until it is ready.`);
            if (meta.title.length > 60) throw new Error(`${file}: title is ${meta.title.length} characters. Keep it to 60 or fewer.`);
            if (meta.description.length < 70 || meta.description.length > 160) throw new Error(`${file}: description is ${meta.description.length} characters. Write 70 to 160.`);
            if (md.words < 300 && !yes(meta.allow_short)) throw new Error(`${file}: only ${md.words} words. Add real detail (a price, a local fact, a case). Or set allow_short: true if it is short on purpose.`);
        }
        pages.push({ file, slug, type, draft, meta, ...md, url: type === 'blog' ? `/blog/${slug}` : `/${slug}` });
    }
    return pages;
}

function siteParts(vals, pages) {
    const pub = pages.filter(p => !p.draft), blog = pub.filter(p => p.type === 'blog').sort(newest);
    const footer = (blog.length ? ['<p><a href="/blog/">Guides</a></p>'] : [])
        .concat(pub.filter(p => p.meta.footer).map(p => `<p><a href="${p.url}">${esc(p.meta.footer)}</a></p>`)).join('');
    const entry = (u, d) => ` <url><loc>${vals.DOMAIN}${u}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`;
    const sitemap = (blog.length ? [entry('/blog/', blog[0].meta.updated || blog[0].meta.date)] : [])
        .concat(pub.map(p => entry(p.url, p.meta.updated || p.meta.date))).join('\n');
    return { FOOTER_PAGES: footer, SITEMAP_ENTRIES: sitemap };
}

function chunks(html) {
    const grab = (re, what) => { const m = html.match(re); if (!m) throw new Error(`src/index.html: cannot find the ${what}. Content pages copy it from the homepage.`); return m[0]; };
    const abs = h => h.replace(/<a\b[^>]*>/g, tag => {
        const t = tag.match(/data-type="(\w+)"/), f = tag.match(/data-from="([^"]*)"/);
        if (t) return tag.replace(/href="[^"]*"/, `href="/?type=${t[1]}&amp;from=${f ? f[1] : 'page'}#request"`);
        return tag.replace(/href="#([a-z][\w-]*)"/, 'href="/#$1"');
    });
    const marker = html.indexOf('// ===== Analytics');
    if (marker < 0) throw new Error('src/index.html: cannot find the "// ===== Analytics" script section');
    return {
        C_CSS: grab(/<style>([\s\S]*?)<\/style>/, 'style block').replace(/^<style>|<\/style>$/g, ''),
        C_NAV: abs(grab(/<nav\b[\s\S]*?<\/nav>/, 'navigation')),
        C_FOOTER: abs(grab(/<footer\b[\s\S]*?<\/footer>/, 'footer')),
        C_CC: grab(/<div class="cc"[\s\S]*?<\/div>\s*<\/div>/, 'cookie banner'),
        C_JS: html.slice(marker, html.lastIndexOf('</script>'))
    };
}

const longDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

function buildPages({ pages, outDir, vals, template, indexHtml }) {
    const c = chunks(indexHtml), pub = pages.filter(p => !p.draft), bySlug = Object.fromEntries(pub.map(p => [p.slug, p]));
    const blog = pages.filter(p => p.type === 'blog').sort(newest), written = [];   // includes drafts, so dev previews work
    const RAW = new Set(['P_ROBOTS', 'P_JSONLD', 'P_CRUMB', 'P_META', 'P_BODY', 'P_CTA', 'P_RELATED', ...Object.keys(c)]);
    const ctaText = {
        quote: ['Get a written quote', 'Tell us what you need. We reply within one working day with questions or a price range.', 'Request a quote'],
        desk: ['Book a desk', `Day passes start at ${vals.DAY_PASS_PRICE}. Tell us when you want to start.`, 'Book a desk'],
        course: ['Join the next course', 'See the fee and start date, then reserve your seat.', 'Join a course'],
        visit: ['Book a visit', `See the space and meet the team. Visits take ${vals.VISIT_MINUTES} minutes.`, 'Book a visit']
    };
    const write = (url, html) => {
        const f = path.join(outDir, url === '/blog/' ? 'blog/index.html' : url.slice(1) + '.html');
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); written.push(f);
    };
    const tpl = template.replace(/\/\*\s*(\{\{C_(?:CSS|JS)\}\})\s*\*\//g, '$1');   // /*{{C_CSS}}*/ survives formatters, which break bare {{ }} inside <style> and <script>
    const shell = v => render(tpl, { ...vals, ...c, P_ROBOTS: '', P_OGTYPE: 'website', P_IMAGE: vals.DOMAIN + '/og-image.jpg', P_META: '', P_CTA: '', P_RELATED: '', ...v }, RAW, 'templates/page.html');
    const crumbLd = items => ({
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: vals.DOMAIN + url }))
    });

    for (const p of pages) {
        const url = vals.DOMAIN + p.url, m = p.meta, h1 = m.h1 || m.title;
        const title = m.title.length + vals.NAME.length + 3 <= 60 ? `${m.title} | ${vals.NAME}` : m.title;
        const crumbs = [['Home', '/']].concat(p.type === 'blog' ? [['Guides', '/blog/']] : []).concat([[m.title, p.url]]);
        const data = [crumbLd(crumbs)];
        const author = m.author ? { '@type': 'Person', name: m.author } : { '@type': 'Organization', name: vals.NAME };
        data.push(p.type === 'blog'
            ? {
                '@context': 'https://schema.org', '@type': 'Article', headline: m.title, description: m.description, datePublished: m.date, dateModified: m.updated || m.date,
                author, publisher: { '@type': 'Organization', name: vals.NAME, url: vals.DOMAIN + '/' }, mainEntityOfPage: url, image: [vals.DOMAIN + '/og-image.jpg']
            }
            : { '@context': 'https://schema.org', '@type': 'WebPage', name: m.title, description: m.description, url });
        if (p.faq.length) data.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });

        let rel = (m.related || '').split(',').map(s => bySlug[s.trim()]).filter(x => x && x !== p);
        if (rel.length < 3) {
            const pool = pub.filter(x => x !== p && !rel.includes(x)).sort(newest);
            rel = uniq(rel.concat(pool.filter(x => m.category && x.meta.category === m.category), pool)).slice(0, 3);
        }
        const [h, t, b] = ctaText[ctaText[m.cta] ? m.cta : 'quote'], ctype = ctaText[m.cta] ? m.cta : 'quote';
        const service = bySlug[m.service];
        const cta = `<section class="cta-box"><h2>${esc(h)}</h2><p>${esc(t)}</p><div class="btns">` +
            `<a class="btn" href="/?type=${ctype}&amp;from=${p.slug}#request" data-cta="${ctype}" data-from="${p.slug}">${esc(b)}</a>` +
            `<a class="btn o" href="https://wa.me/${vals.WHATSAPP}?text=${encodeURIComponent('Hi, I read: ' + m.title)}" data-cta="whatsapp" data-from="${p.slug}">Ask on WhatsApp</a></div>` +
            (service ? `<p class="more">Learn more: <a href="${service.url}">${esc(service.meta.title)}</a></p>` : '') + '</section>';
        const related = rel.length ? `<aside class="related"><h2>Keep reading</h2><ul>${rel.map(x => `<li><a href="${x.url}">${esc(x.meta.title)}</a><span>${esc(x.meta.description)}</span></li>`).join('')}</ul></aside>` : '';
        const when = p.type === 'blog' ? `<p class="meta">Published <time datetime="${m.date}">${longDate(m.date)}</time>${m.updated ? ` · Updated <time datetime="${m.updated}">${longDate(m.updated)}</time>` : ''}</p>` : '';
        write(p.url, shell({
            P_TITLE: (p.draft ? '[DRAFT] ' : '') + title, P_DESC: m.description, P_URL: url, P_HEADING: h1, P_META: when, P_BODY: p.html, P_CTA: cta, P_RELATED: related,
            P_OGTYPE: p.type === 'blog' ? 'article' : 'website', P_ROBOTS: p.draft ? '<meta name="robots" content="noindex">' : '',
            P_JSONLD: data.map(ld).join('\n'),
            P_CRUMB: crumbs.slice(1).map(([n, u], i, a) => i < a.length - 1 ? `<a href="${u}">${esc(n)}</a>` : esc(n)).join(' / ')
        }));
    }
    if (blog.length) {
        const list = blog.map(p => `<article><h2><a href="${p.url}">${p.draft ? '[Draft] ' : ''}${esc(p.meta.title)}</a></h2><p>${esc(p.meta.description)}</p><p class="meta">${longDate(p.meta.date)}</p></article>`).join('\n');
        write('/blog/', shell({
            P_TITLE: `Guides | ${vals.NAME}`, P_URL: vals.DOMAIN + '/blog/', P_HEADING: `Guides from ${vals.NAME}`, P_CRUMB: 'Guides',
            P_DESC: `Practical guides on websites, ICT training, co-working and IT support in ${vals.CITY}, from the ${vals.NAME} team.`,
            P_BODY: `<div class="posts">${list}</div>`, P_JSONLD: ld(crumbLd([['Home', '/'], ['Guides', '/blog/']]))
        }));
    }

    // every internal link must lead somewhere, and every page should be linked from somewhere
    const exists = p => p === '/' || [path.join(outDir, p), path.join(outDir, p + '.html'), path.join(outDir, p, 'index.html')].some(f => fs.existsSync(f) && fs.statSync(f).isFile());
    const hrefs = html => [...html.matchAll(/href="(\/[^"#?]*)/g)].map(m => m[1]);
    const broken = [], incoming = {};
    for (const f of written.concat(path.join(outDir, 'index.html'))) {
        const rel = path.relative(outDir, f);
        for (const link of uniq(hrefs(fs.readFileSync(f, 'utf8')))) {
            if (f !== path.join(outDir, 'index.html') && !exists(link)) broken.push(`${rel}: ${link}`);
            (incoming[link] = incoming[link] || new Set()).add(rel);
        }
    }
    if (broken.length) throw new Error('Broken internal links:\n  ' + broken.join('\n  '));
    const orphans = pub.filter(p => ![...(incoming[p.url] || [])].some(r => r !== path.relative(outDir, path.join(outDir, p.url.slice(1) + '.html'))));
    orphans.forEach(p => console.warn(`Warning: nothing links to ${p.url}. Add footer: Label to its front matter, or link to it from another page.`));
    return { written, orphans: orphans.map(p => p.url) };
}

module.exports = { loadContent, buildPages, siteParts };