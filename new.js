// npm run new -- "Page title" [--type blog|page] [--cta quote|desk|course|visit] [--category name]
// Creates content/<address>.md as a draft with an outline. Nothing is published until you remove draft: true.
const fs = require('fs'), path = require('path');
const { slugify } = require('./lib/markdown');
const args = process.argv.slice(2), title = args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--')));
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
if (!title) { console.log('Usage: npm run new -- "Page title" [--type blog|page] [--cta quote|desk|course|visit] [--category name]'); process.exit(1); }
const type = opt('type', 'blog'), cta = opt('cta', 'quote'), slug = slugify(title), file = path.join(__dirname, 'content', slug + '.md');
if (!['blog', 'page'].includes(type) || !['quote', 'desk', 'course', 'visit'].includes(cta)) { console.error('--type must be blog or page, --cta must be quote, desk, course or visit'); process.exit(1); }
if (fs.existsSync(file)) { console.error(`content/${slug}.md already exists`); process.exit(1); }
const front = [`title: ${title}`, 'description: TODO 70 to 160 characters. Say what the reader will learn or get.',
...(type === 'blog' ? [`date: ${new Date().toISOString().slice(0, 10)}`] : ['# footer: Label to show in the site footer (delete this line if not needed)']),
`type: ${type}`, `category: ${opt('category', 'TODO')}`, `cta: ${cta}`,
    '# service: slug-of-the-service-page-to-link-to (optional)', '# related: slug-one, slug-two (optional, otherwise chosen for you)', 'draft: true'];
const body = `TODO Answer the main question in two or three sentences first. Use a real number, price or fact from your own work, for example {{PRICE_WEBSITE}}.

## TODO First section
TODO Explain. Add something only you can say: a local detail, a case, a photo.

Link to your offer where it fits, for example [get a written quote](cta:quote).

## TODO Second section
TODO

## FAQ
### TODO A question a customer really asks?
TODO A direct answer.
`;
fs.writeFileSync(file, `---\n${front.join('\n')}\n---\n${body}`);
console.log(`Created content/${slug}.md as a draft.\n1. npm run dev, then open http://localhost:8080${type === 'blog' ? '/blog/' : '/'}${slug}\n2. Replace every TODO. Delete the "draft: true" line when it is ready.\n3. npm test, commit, push.`);
