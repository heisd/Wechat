import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync(new URL('../src/lib/downloads.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {resolveDownloadUrl,appReleases}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('unpublished apps have no download target or fake version',()=>{
 const releases=appReleases({},'https://shiyu.example');
 assert.equal(releases.length,2);
 for(const release of releases){assert.equal(release.url,'');assert.equal(release.version,'');assert.equal(release.configured,false);}
});
test('platform releases keep separate URLs and versions; site-relative downloads resolve to the deployed origin',()=>{
 const releases=appReleases({VITE_APP_WINDOWS_URL:'/downloads/shiyu.zip',VITE_APP_WINDOWS_VERSION:'0.2.0',VITE_APP_ANDROID_URL:'https://cdn.example/shiyu.apk?build=2'},'https://shiyu.example');
 assert.equal(releases[0].url,'https://shiyu.example/downloads/shiyu.zip');assert.equal(releases[0].version,'0.2.0');
 assert.equal(releases[1].url,'https://cdn.example/shiyu.apk?build=2');assert.equal(releases[1].version,'');
});
test('invalid and unsafe links stay unavailable',()=>{
 for(const raw of ['javascript:alert(1)','data:text/html,hello','//evil.example/a','file:///C:/app.exe','http://cdn.example/app.exe','https://user:secret@cdn.example/app.apk','https://cdn.example/\napp.apk','https://cdn.example\\app.apk','not-a-url'])assert.equal(resolveDownloadUrl(raw,'https://shiyu.example'),'');
 assert.equal(appReleases({VITE_APP_WINDOWS_URL:'not-a-url'},'https://shiyu.example')[0].configured,true);
});
test('localhost links work for local release testing',()=>{
 assert.equal(resolveDownloadUrl('/downloads/test.zip','http://127.0.0.1:5173'),'http://127.0.0.1:5173/downloads/test.zip');
});
