import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [dest, build] = process.argv.slice(2);
if (!dest || !/^[0-9a-f]{40}$/.test(build || '')) throw new Error('Usage: build-web.mjs DEST FULL_SHA');
const out = resolve(dest);
if (out === root || !relative(root, out)) throw new Error('Output must be separate');
await mkdir(out, { recursive: false });
const icons = (await readdir(root)).filter(name => /^icon-.*\.png$/.test(name));
for (const name of ['index.html','privacy.html','manifest.webmanifest','sw.js', ...icons, 'assets','scripts','styles']) await cp(join(root,name),join(out,name),{recursive:true});
try { await cp(join(root,'.well-known'),join(out,'.well-known'),{recursive:true}); } catch (e) { if(e.code !== 'ENOENT') throw e; }
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sri = async path => 'sha256-'+createHash('sha256').update(await readFile(join(out,path))).digest('base64');
const dependencies = Object.fromEntries(await Promise.all(['scripts/screens.js','scripts/calendar.js','scripts/blister.js','scripts/store.js','scripts/app.js'].map(async path=>[path,await sri(path)])));
let index = await readFile(join(out,'index.html'),'utf8');
index = index.replace('name="luna-build" content="development"',`name="luna-build" content="${build}"`)
  .replace('data-sri="development"',`data-sri='${JSON.stringify(dependencies)}'`)
  .replace('src="scripts/start.js"',`src="scripts/start.js" integrity="${await sri('scripts/start.js')}"`);
for(const path of ['styles/base.css','styles/screens.css']) index=index.replace(`href="${path}"`,`href="${path}" integrity="${await sri(path)}"`);
await writeFile(join(out,'index.html'),index);
const files = {};
async function walk(dir) {
  for(const entry of await readdir(join(out,dir),{withFileTypes:true})) {
    const path = dir + '/' + entry.name;
    if(entry.isDirectory()) await walk(path);
    else if(entry.isFile()) files[path] = sha(await readFile(join(out,path)));
    else throw new Error('Unexpected non-file '+path);
  }
}
for(const path of ['index.html','manifest.webmanifest',...icons]) files[path]=sha(await readFile(join(out,path)));
for(const dir of ['assets','scripts','styles']) await walk(dir);
const manifest = JSON.stringify({build,files:Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)))});
await writeFile(join(out,`shell-manifest-${build}.json`),manifest);
const legacy=await readFile(join(root,'tools/legacy-v28-manifest.json'),'utf8');
const sw=(await readFile(join(out,'sw.js'),'utf8'))
  .replace("const BUILD = 'development';",`const BUILD = '${build}';`)
  .replace("const MANIFEST_HASH = 'development';",`const MANIFEST_HASH = '${sha(manifest)}';`)
  .replace('const LEGACY = null;',`const LEGACY = ${JSON.stringify(JSON.parse(legacy))};`);
await writeFile(join(out,'sw.js'),sw);
await writeFile(join(out,'version.txt'),build+'\n');
console.log(`Build ${build}: ${Object.keys(files).length} verified shell files`);
