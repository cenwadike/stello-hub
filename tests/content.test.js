// Tests for the page system: content/*.md -> pages, links, call to action, structured data, sitemap.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { build } = require('../build');

const words = n => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const post = (extra = '', body) => `---
title: How much does a website cost in Kano?
description: A plain guide to what a business website costs in Kano, what changes the price, and what to ask for before you pay.
date: 2026-11-20
category: websites
${extra}
---
${body ?? `Websites here start from {{PRICE_WEBSITE}}. ${words(150)}

## What changes the price
${words(100)}

Ask for [a written quote](cta:quote) and see our [pricing](/#pricing).

## FAQ
### Do I own the site?
Yes. ${words(40)}
`}`;

function site(files, { dev = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-c-')), contentDir = path.join(dir, 'content'), outDir = path.join(dir, 'dist');
  fs.mkdirSync(contentDir);
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(contentDir, n), t);
  build({ dev, outDir, codeOut: path.join(dir, 'Code.gs'), contentDir });
  const read = p => fs.readFileSync(path.join(outDir, p), 'utf8');
  return { outDir, read, exists: p => fs.existsSync(path.join(outDir, p)) };
}
const ldTypes = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])['@type']);
const fails = (files, re) => assert.throws(() => site(files), re);

test('a blog post becomes /blog/<address> with canonical, one h1, and filled-in prices', () => {
  const s = site({ 'website-cost-kano.md': post() }), h = s.read('blog/website-cost-kano.html');
  assert.match(h, /<link rel="canonical" href="https?:\/\/[^"]+\/blog\/website-cost-kano">/);
  assert.equal((h.match(/<h1>/g) || []).length, 1);
  assert.match(h, /start from ₦350,000\./);
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(h));
});
test('cta: links open the request form on the right tab and record the page as the source', () => {
  const h = site({ 'website-cost-kano.md': post() }).read('blog/website-cost-kano.html');
  assert.match(h, /href="\/\?type=quote&amp;from=website-cost-kano#request" data-cta="quote"/);
  assert.match(h, /<section class="cta-box">[\s\S]*Request a quote/);
});
test('structured data: Article, breadcrumbs and FAQ', () => {
  assert.deepEqual(ldTypes(site({ 'a.md': post() }).read('blog/a.html')).sort(), ['Article', 'BreadcrumbList', 'FAQPage']);
});
test('the sitemap lists every published page and the guides index', () => {
  const s = site({ 'a.md': post(), 'b.md': post().replace('2026-11-20', '2026-11-25') }), x = s.read('sitemap.xml');
  for (const u of ['/blog/a', '/blog/b', '/blog/']) assert.ok(x.includes(u + '</loc>'), u);
});
test('the guides index lists newest first, and the footer links to it', () => {
  const s = site({ 'old.md': post(), 'new.md': post().replace('2026-11-20', '2026-11-25') }), i = s.read('blog/index.html');
  assert.ok(i.indexOf('/blog/new') < i.indexOf('/blog/old'));
  assert.match(s.read('index.html'), /href="\/blog\/">Guides/);
});
test('drafts are left out of a production build and shown (noindex) in dev', () => {
  const files = { 'd.md': post('draft: true') };
  assert.ok(!site(files).exists('blog/d.html'));
  const dev = site(files, { dev: true });
  assert.match(dev.read('blog/d.html'), /noindex/);
  assert.ok(!dev.read('sitemap.xml').includes('/blog/d'));
});
test('a page with footer: appears in the footer of every page', () => {
  const s = site({ 'web.md': post('type: page\nfooter: Website design').replace('date: 2026-11-20\n', '') });
  assert.match(s.read('index.html'), /<a href="\/web">Website design<\/a>/);
  assert.match(s.read('web.html'), /<a href="\/web">Website design<\/a>/);
  assert.match(s.read('web.html'), /Home<\/a> \/ How much/);
});
test('content pages carry the consent banner and do not load analytics before consent', () => {
  const h = site({ 'a.md': post() }).read('blog/a.html');
  assert.match(h, /id="cc"/); assert.match(h, /Accept analytics/); assert.ok(!/<script[^>]+googletagmanager/.test(h));
});
test('broken internal links stop the build', () => fails({ 'a.md': post('', `${words(310)} [nope](/does-not-exist)`) }, /Broken internal links[\s\S]*does-not-exist/));
test('unfinished pages (TODO) cannot be published', () => fails({ 'a.md': post('', `TODO ${words(310)}`) }, /TODO/));
test('thin pages are refused unless allow_short is set', () => {
  fails({ 'a.md': post('', 'Short.') }, /only \d+ words/);
  assert.ok(site({ 'a.md': post('allow_short: true', 'Short but on purpose.') }).exists('blog/a.html'));
});
test('front matter is checked: description length, title length, missing fields', () => {
  fails({ 'a.md': post().replace(/description: .*/, 'description: Too short.') }, /description is \d+ characters/);
  fails({ 'a.md': post().replace(/title: .*/, 'title: ' + 'x'.repeat(70)) }, /title is 70 characters/);
  fails({ 'a.md': post().replace(/date: .*\n/, '') }, /need date/);
});
test('a single # heading, a missing image description, and unknown tokens are rejected', () => {
  fails({ 'a.md': post('', `# Big heading\n${words(310)}`) }, /single #/);
  fails({ 'a.md': post('', `${words(310)}\n\n![](/x.jpg)`) }, /needs alt text/);
  fails({ 'a.md': post('', `${words(310)} {{BOGUS}}`) }, /\{\{BOGUS\}\}/);
});
test('two files cannot share an address, and reserved addresses are refused', () => {
  fails({ 'a.md': post(), 'b.md': post('slug: a') }, /already uses/);
  fails({ 'privacy.md': post() }, /reserved/);
});
