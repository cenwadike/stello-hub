const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function render(tpl, vals, raw = new Set(), file = '') {
  return tpl.replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => {
    if (!(k in vals)) throw new Error(`Unknown token {{${k}}} in ${file}`);
    return raw.has(k) ? vals[k] : esc(vals[k]);
  });
}
module.exports = { esc, unesc, render };
