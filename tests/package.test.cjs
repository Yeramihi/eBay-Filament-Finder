const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

test('Chrome Web Store package contains runtime files and no development controls',()=>{
  const root=path.resolve(__dirname,'..');
  const output=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'filament-package-')),'finder.zip');
  const result=spawnSync('python3',['scripts/package.py',output],{cwd:root,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr||result.stdout);
  const inspection=spawnSync('python3',['-c',"import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); names=z.namelist(); source='\\n'.join(z.read(n).decode('utf-8') for n in names if n.endswith(('.js','.html','.css'))); print(json.dumps({'names':names,'manifest':z.read('manifest.json').decode(),'source':source}))",output],{encoding:'utf8'});
  assert.equal(inspection.status,0,inspection.stderr);
  const {names,manifest:manifestText,source}=JSON.parse(inspection.stdout);
  assert.ok(names.includes('manifest.json'));
  const manifest=JSON.parse(manifestText);
  assert.equal(manifest.version,'1.6');
  assert.equal(manifest.version_name,undefined);
  assert.ok(names.includes('js/cards.js'));
  assert.ok(names.includes('html/guide.html'));
  assert.equal(names.includes('tests/photos.test.cjs'),false);
  assert.doesNotMatch(source,/Inspect AI\s*\(dev\)|Terminate all AI sessions\s*\(dev\)|DEV_ONLY_(?:START|END)/i);
  assert.doesNotMatch(source,/share-attributes|share-ai-setup/i);
  fs.rmSync(path.dirname(output),{recursive:true,force:true});
});
