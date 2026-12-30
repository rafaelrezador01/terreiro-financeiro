import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {diagnostico,consultarPainel} from '../src/leitura-dev.js';

const env={PICPAY_DEV_CONTA:randomUUID(),PICPAY_DEV_TOKEN:randomUUID()};
const id=env.PICPAY_DEV_CONTA, now=Date.parse('2026-03-01T02:59:59Z');
function fake(){
  const saldo={results:[{account_id:id,balance:{balance:'4.50',currencyCode:'BRL',updateDateTime:new Date(now).toISOString()}}],errors:[]};
  const extrato={account:{account_id:id,bank:'PicPay',type:'BANK'},total:1,page:1,totalPages:1,
    results:[{date:new Date(now).toISOString(),type:'DEBIT',amount:'-2.00',currencyCode:'BRL',status:'POSTED'}]};
  const calls=[];
  const send=async(url,init)=>{
    calls.push({url,method:init.method,redirect:init.redirect,body:JSON.parse(init.body)});
    const first=calls.length===1;
    return Response.json({ok:true,tool:first?'openfinance_get_account_balance':'openfinance_list_transactions',
      result:first?saldo:extrato});
  };
  return {calls,saldo,extrato,send,run:()=>diagnostico(env,send,async()=>{},now)};
}
test('painel desligado não consulta e alerta no saldo dispensa o extrato',async()=>{
  const f=fake();
  assert.deepEqual(await consultarPainel(env,f.send),{estado:'DESLIGADO'});
  assert.equal(f.calls.length,0);
  f.saldo.provider_incident={degraded:true};
  const result=await consultarPainel({...env,PICPAY_PAINEL_ATIVO:'true'},f.send);
  assert.deepEqual(result,{estado:'ALERTA_PROVEDOR'});
  assert.equal(f.calls.length,1);
});
test('dev restringe destino, conta, datas, quantidade e saída',async()=>{
  const f=fake();
  assert.deepEqual(await f.run(),{estado:'FORMATO_VALIDO'});
  assert.deepEqual(f.calls,[
    {url:'https://api.mcp.ai/api/openfinance/accounts/balance',method:'POST',redirect:'manual',body:{account_ids:[id]}},
    {url:'https://api.mcp.ai/api/openfinance/transactions/list',method:'POST',redirect:'manual',
      body:{account_id:id,from:'2026-01-30',to:'2026-02-28',page:1,page_size:5,detail:'compact'}}
  ]);
  const g=fake();g.extrato.provider_incident={message:env.PICPAY_DEV_TOKEN};
  assert.deepEqual(await g.run(),{estado:'ALERTA_PROVEDOR'});
});
test('dev recusa dados divergentes, falhas e respostas parciais',async()=>{
  for(const change of [
    f=>f.saldo.results[0].account_id=randomUUID(),f=>f.saldo.errors.push('erro'),
    f=>f.extrato.account.bank='Outra',f=>f.extrato.account.account_id=randomUUID(),
    f=>f.extrato.results[0].amount='9.00',f=>f.extrato.results[0].currencyCode='USD',
    f=>f.extrato.results[0].date='2026-01-01',f=>f.extrato.total=6
  ]){
    const f=fake();change(f);assert.deepEqual(await f.run(),{estado:'FORMATO_OU_ESCOPO'});
  }
  for(const status of [302,401,429,500]){
    let n=0;
    const result=await diagnostico(env,async()=>{n++;return new Response(null,{status})});
    assert.equal(n,1);assert.match(result.estado,/^(AUTORIZACAO|LIMITE|INDISPONIVEL)$/);
  }
  assert.deepEqual(await diagnostico(env,()=>{throw Error(env.PICPAY_DEV_TOKEN)}),{estado:'INDISPONIVEL'});
  assert.deepEqual(await diagnostico({},()=>assert.fail()),{estado:'DESLIGADO'});
});
test('Worker dev privado recusa HTTP e ignora argumentos RPC',async()=>{
  const cfg=JSON.parse(readFileSync(new URL('../wrangler.development.jsonc',import.meta.url)));
  assert.equal(cfg.name,'tuluca-picpay-dev');
  assert.ok(!cfg.workers_dev&&!cfg.preview_urls&&!cfg.triggers&&!cfg.routes&&!cfg.observability.enabled);
  const script=(await build({entryPoints:[cfg.main],bundle:true,external:['cloudflare:workers'],
    format:'esm',write:false})).outputFiles[0].text;
  assert.doesNotMatch(script,/firebase|accounts\/list|connections\/status|console\.|scheduled\(/i);
  let n=0;
  const mf=new Miniflare({host:'127.0.0.1',workers:[
    {name:'caller',modules:true,compatibilityDate:cfg.compatibility_date,serviceBindings:{DEV:'dev'},
      script:`export default {async fetch(req,env){
        if(req.method==='POST')return env.DEV.fetch(req);
        return Response.json(await env.DEV.verificarPicPay({account_id:'outra'}));
      }}`},
    {name:'dev',modules:true,script,bindings:env,compatibilityDate:cfg.compatibility_date,
    outboundService:async req=>{
      n++;
      assert.equal(req.url,'https://api.mcp.ai/api/openfinance/accounts/balance');
      assert.deepEqual(await req.json(),{account_ids:[id]});
      return new Response(null,{status:429});
    }}]});
  try{
    assert.equal((await mf.dispatchFetch('https://dev.invalid/v1/extrato',{method:'POST'})).status,404);
    assert.equal(n,0);
    const result=await mf.dispatchFetch('https://dev.invalid/');
    assert.deepEqual(await result.json(),{estado:'LIMITE'});
    assert.equal(n,1);
  }finally{await mf.dispose()}
});
