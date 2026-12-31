import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sample } from './public/config.js';
import { siteFiles } from './server.mjs';

for(const item of await siteFiles(sample)){
  const output=join(import.meta.dirname,'dist',item.name);
  await mkdir(dirname(output),{recursive:true});
  if(item.path) await copyFile(item.path,output);
  else await writeFile(output,item.bytes);
}
console.log('Sample site written to dist/');
if (process.argv.includes('--pages')) {
  const [{bytes}]=await siteFiles(sample);
  const page=bytes.toString().replaceAll('./assets/','./public/sample/').split('\n').map(line=>line.trimEnd()).join('\n');
  await writeFile(join(import.meta.dirname,'index.html'),page);
}
