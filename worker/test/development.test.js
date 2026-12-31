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
  const calls=[],envelope={};
  const send=async(url,init)=>{
    calls.push({url,method:init.method,redirect:init.redirect,body:JSON.parse(init.body)});
    const first=calls.length===1;
    return Response.json({...envelope,ok:true,tool:first?'openfinance_get_account_balance':'openfinance_list_transactions',
      result:first?saldo:extrato});
  };
  return {calls,saldo,extrato,send,envelope,run:()=>diagnostico(env,send,async()=>{},now),
    painel:()=>consultarPainel({...env,PICPAY_PAINEL_ATIVO:'true'},send,async()=>{},now)};
}
const cartao={degraded:true,status_page_url:'https://status.pluggy.ai',incidents:[
  {name:'PicPay - Transações de cartão de crédito não sendo retornada',status:'identified',impact:'minor',shortlink:''}
]};
test('painel aceita só o aviso conhecido e distingue Pix recebido de cartão de crédito',async()=>{
  for(const origem of ['saldo','extrato','envelope']){
    const f=fake();
    f[origem].provider_incident=cartao;
    f.extrato.results[0].operationType='DEBIT_CARD';
    f.extrato.results.push({...f.extrato.results[0],type:'CREDIT',operationType:'PIX',amount:'5.03'});
    f.extrato.total=2;
    const r=await f.painel();
    assert.equal(r.aviso,'CARTAO_CREDITO');assert.equal(r.saldo,450);
    assert.deepEqual(r.movimentos.map(x=>x.valor),[-200,503]);
    assert.equal(JSON.stringify(r).includes('incidents'),false);
    assert.equal(f.calls.length,2);
  }
  const f=fake();f.extrato.provider_incident=cartao;
  assert.deepEqual(await f.run(),{estado:'ALERTA_PROVEDOR'});
  assert.equal((await fake().painel()).aviso,undefined);
});
test('aviso misto, incompleto ou desconhecido em qualquer nível bloqueia todos os valores',async()=>{
  const i=cartao.incidents[0];
  for(const incident of [{},false,{...cartao,incidents:[]},{...cartao,scope:'BANK'},
    {...cartao,incidents:[i,{name:'Pix'}]},
    ...[{impact:'major'},{name:i.name+' e Pix'},{name:'PicPay - débito'},{status:'investigating'},
      {scope:'BANK'}].map(p=>({...cartao,incidents:[{...i,...p}]}))]){
    const f=fake();f.envelope.provider_incident=cartao;f.extrato.provider_incident=incident;
    assert.deepEqual(await f.painel(),{estado:'ALERTA_PROVEDOR'});
  }
  const g=fake();g.envelope.provider_incident={degraded:true};g.saldo.provider_incident=cartao;
  assert.deepEqual(await g.painel(),{estado:'ALERTA_PROVEDOR'});assert.equal(g.calls.length,1);
});
test('aviso de cartão não dispensa validação da conta, do saldo nem de cada movimento',async()=>{
  for(const alterar of [f=>f.extrato.account.type='CREDIT',f=>f.extrato.account.subtype='SAVINGS_ACCOUNT',
    f=>f.extrato.account.account_id=randomUUID(),f=>f.saldo.results[0].balance.balance='inválido',
    f=>f.envelope.truncated=true,f=>f.envelope.errors=['erro'],f=>f.extrato.results[0].creditCardMetadata={},
    f=>f.extrato.results[0].amount='1.00',f=>f.extrato.results[0].currencyCode='USD']){
    const f=fake();f.extrato.provider_incident=cartao;alterar(f);
    assert.deepEqual(await f.painel(),{estado:'FORMATO_OU_ESCOPO'});
  }
});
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
