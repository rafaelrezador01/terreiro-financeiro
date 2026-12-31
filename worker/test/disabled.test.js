import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {readFileSync} from 'node:fs';
import {bundle} from '../build.js';

test('bundle padrão permanece desligado sem rede e sem chaves',async()=>{
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
 const script=await bundle();
 assert.equal(config.workers_dev,false);
 assert.equal(config.preview_urls,false);
 assert.equal(config.triggers,undefined);
 assert.doesNotMatch(script,/127\.0\.0\.1:191(99|04)|demo-tuluca/);
 let externas=0;
 const mf=new Miniflare({modules:true,script,bindings:config.vars,
   compatibilityDate:config.compatibility_date,host:'127.0.0.1',
   outboundService:async()=>{externas++;return new Response(null,{status:503})}});
 try{
   assert.equal(config.vars.AGENDA_ATIVA,'false');
   assert.equal(config.vars.GIRA_ATIVA,'false');
   assert.doesNotMatch(script,/\.FAKE\.fetch|connections\/status|accounts\/list|api\.mcp\.ai/);
   await (await mf.getWorker()).scheduled({scheduledTime:Date.now(),cron:'*/10 * * * *'});
   for(const path of ['permissoes','verificar-conexao','extrato','atualizar-extrato','conciliacao','gira']){
     const res=await mf.dispatchFetch('https://local.invalid/v1/'+path,{
       method:'POST',headers:{Origin:'https://rafaelrezador01.github.io'}
     });
     assert.equal(res.status,503);
     assert.deepEqual(await res.json(),{erro:'DESLIGADO'});
   }
   assert.equal(externas,0);
 }finally{await mf.dispose()}
});
