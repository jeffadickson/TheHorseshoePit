// scripts/sync_pages.mjs — Generates static GitHub Pages bundle in ../docs/RainRfidDeepDive/
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const out = path.resolve(root, '../docs/RainRfidDeepDive');

for (const sub of ['', 'assets', 'spice', 'rtl', 'wasm']) {
  fs.mkdirSync(path.join(out, sub), { recursive: true });
}

for (const dir of ['assets', 'spice']) {
  for (const f of fs.readdirSync(path.join(root, dir))) {
    fs.copyFileSync(path.join(root, dir, f), path.join(out, dir, f));
  }
}
for (const f of fs.readdirSync(path.join(root, 'rtl')).filter(x => x.endsWith('.v'))) {
  fs.copyFileSync(path.join(root, 'rtl', f), path.join(out, 'rtl', f));
}
fs.copyFileSync(path.join(root, 'wasm/gen2_tag.wasm'), path.join(out, 'wasm/gen2_tag.wasm'));
fs.copyFileSync(path.join(root, 'web/style.css'), path.join(out, 'style.css'));

const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8')
  .replaceAll('href="/web/style.css"', 'href="./style.css"')
  .replaceAll('src="/web/app.js"', 'src="./app.js"')
  .replaceAll('src="/assets/', 'src="./assets/');
fs.writeFileSync(path.join(out, 'index.html'), html);

const sch = fs.readFileSync(path.join(root, 'web/schematics.js'), 'utf8')
  .replaceAll("'/assets/", "'./assets/");
fs.writeFileSync(path.join(out, 'schematics.js'), sch);

const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8')
  .replace("'/vendor/eecircuit-engine.mjs'", "'https://cdn.jsdelivr.net/npm/eecircuit-engine@1.9.0/dist/eecircuit-engine.mjs'")
  .replace("'/web/schematics.js'", "'./schematics.js'")
  .replaceAll("'/spice/", "'./spice/")
  .replaceAll("'/wasm/", "'./wasm/")
  .replaceAll("'/rtl/", "'./rtl/");
fs.writeFileSync(path.join(out, 'app.js'), app);

console.log('Synced GitHub Pages bundle to', out);
