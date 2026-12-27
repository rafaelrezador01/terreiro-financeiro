import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
export async function bundle(test=false){
  const {outputFiles}=await build({
    absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),
    entryPoints:[test?'test/local.js':'src/index.js'],bundle:true,write:false,
    format:'esm',target:'es2022',platform:'browser',conditions:['webworker'],
    define:{__LOCAL_TEST__:String(test)},minify:true,drop:['console'],
    inject:['src/socket.js'],legalComments:'eof'
  });
  return outputFiles[0].text;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {mkdir,writeFile}=await import('node:fs/promises');
  const code=await bundle();
  if(/127\.0\.0\.1:191(99|04)|demo-tuluca/.test(code))throw Error('Build local recusado');
  await mkdir('dist',{recursive:true});
  await writeFile('dist/index.js',code);
  console.log('Worker sem configuração local:',Buffer.byteLength(code),'bytes');
}
