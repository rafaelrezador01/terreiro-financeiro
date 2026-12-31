import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createWorker} from '../src/router.js';
import {readMcp} from '../src/mcp.js';
import {lerLote} from '../src/lote.js';
import {vinculo} from '../src/extrato.js';
const origin='https://rafaelrezador01.github.io';
const action='/v1/verificar-conexao';
const permit={limit:async()=>({success:true})};
const refuse={limit:async()=>({success:false})};
const config={
 PICPAY_ATIVO:'true',SONDA_ATIVA:'true',FIREBASE_WEB_API_KEY:'demo',SYNC_UID:'servico',
 SYNC_EMAIL:'ficticio',SYNC_PASSWORD:randomUUID(),MCP_ACCOUNT_ID:randomUUID(),CONTA_INTERNA:'unica',
 MCP_TOKEN:randomUUID(),POR_IP:permit,POR_USUARIO:permit
};
config.PICPAY_VINCULO=await vinculo(config.MCP_ACCOUNT_ID);
const envelope=result=>Response.json({ok:true,tool:'openfinance_get_account_balance',result});
const success=()=>envelope({results:[{account_id:config.MCP_ACCOUNT_ID,balance:{
  currencyCode:'BRL',balance:'10.00',updateDateTime:new Date().toISOString()}}],private:config.SYNC_PASSWORD});
function setup(send=success){
 const stats={calls:0,sessions:0,finished:[],waits:[]};
 const worker=createWorker({
  async session(env,token,callback){
   stats.sessions++;
   if(token)return callback({uid:'conta',permissions:async op=>!env.disabled&&op!=='desfazer'});
   return callback({reserve:async()=>{},finish:async(_,ok)=>stats.finished.push(ok)});
  }
 });
 const binding={consultar:(hash,sonda)=>lerLote({IMPORTACAO_ATIVA:'true',
   PICPAY_DEV_CONTA:config.MCP_ACCOUNT_ID,PICPAY_DEV_TOKEN:config.MCP_TOKEN},hash,sonda,async (url,init)=>{
   stats.calls++;
   assert.equal(url,'https://api.mcp.ai/api/openfinance/accounts/balance');
   assert.equal(init.redirect,'manual');
   assert.equal(init.headers.Authorization,'Bearer '+config.MCP_TOKEN);
   assert.deepEqual(JSON.parse(init.body),{account_ids:[config.MCP_ACCOUNT_ID]});
   return send();
  },async ms=>stats.waits.push(ms))};
 async function call(status,options={}){
  const method=options.method||'POST';
  const req=new Request('https://local.invalid'+(options.path||action),{
    method,body:method==='POST'?options.body??'{}':undefined,
    headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer fake.local.test',...options.headers}
  });
  const r=await worker.fetch(req,{...config,PICPAY_IMPORTACAO:binding,...options.env});
  assert.equal(r.status,status);
  assert.match(r.headers.get('cache-control'),/no-store/);
  const text=await r.text();
  for(const secret of [config.MCP_TOKEN,config.MCP_ACCOUNT_ID,config.SYNC_PASSWORD,'fake.local.test']){
   assert.equal(text.includes(secret),false);
  }
  return text?JSON.parse(text):null;
 }
 return {call,stats};
}
test('ponte de leitura recusa revogação durante a consulta e não repassa o resultado',async()=>{
  let autorizado=true,consultas=0;
  const worker=createWorker({session:async(env,token,fn)=>fn({uid:'usuario',permissions:async()=>autorizado})});
  const request=()=>new Request('https://local.invalid/v1/painel-picpay',{method:'POST',body:'{}',
    headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer fake.local.test'}});
  const env={...config,EXTRATO_ATIVO:'true',PICPAY_LEITURA:{async consultarPainel(){
    consultas++;autorizado=false;
    return {estado:'AMOSTRA',segredo:'nao-enviar'};
  }}};
  assert.equal((await worker.fetch(request(),env)).status,503);
  assert.equal(consultas,0);
  env.PICPAY_PAINEL_ATIVO='true';
  const r=await worker.fetch(request(),env);
  assert.equal(r.status,403);
  assert.deepEqual(await r.json(),{erro:'ACESSO_NEGADO'});
  assert.equal(consultas,1);
});
test('nega antes de chegar ao provedor',async()=>{
 const {call,stats}=setup();
 await call(204,{method:'OPTIONS'});
 await call(404,{path:action+'?credencial=nao'});
 await call(404,{path:'/v1/sincronizar'});
 await call(405,{method:'GET'});
 await call(403,{headers:{Origin:'https://outro.invalid'}});
 await call(401,{headers:{Authorization:''}});
 await call(401,{headers:{Authorization:'Bearer '+ 'a'.repeat(8200)+'.b.c'}});
 await call(413,{headers:{'Content-Length':'99999'}});
 await call(400,{body:' '.repeat(257)+'{}'});
 for(const body of ['[]','null','1','{','{"account_id":"outra"}'])await call(400,{body});
 await call(400,{headers:{'Content-Type':'text/plain'}});
 await call(503,{env:{PICPAY_ATIVO:'false'}});
 await call(503,{env:{POR_IP:null}});
 await call(429,{env:{POR_IP:refuse}});
 assert.equal(stats.sessions,0);
 await call(429,{env:{POR_USUARIO:refuse}});
 await call(503,{env:{SONDA_ATIVA:'false'}});
 await call(503,{env:{PICPAY_IMPORTACAO:null}});
 await call(503,{env:{PICPAY_VINCULO:'invalido'}});
 await call(503,{env:{CONTA_INTERNA:'../outra'}});
 await call(403,{env:{disabled:true}});
 assert.equal(stats.calls,0);
});
test('resposta mínima e sem segredos',async()=>{
 const {call,stats}=setup();
 assert.deepEqual(await call(200),{respostaRecebida:true});
 assert.deepEqual(stats.finished,[true]);
});
for(const code of [302,400,401,403,429,500,503]){
 test('provedor HTTP '+code,async()=>{
  const {call,stats}=setup(()=>new Response(config.MCP_TOKEN,{status:code}));
  await call(code===429?429:502);
  assert.equal(stats.calls,code>=500?2:1);
  assert.deepEqual(stats.finished,[false]);
 });
}
test('uma retentativa de leitura após erro 5xx',async()=>{
 let count=0;
 const {call,stats}=setup(()=>++count===1?new Response('',{status:503}):success());
 await call(200);
 assert.deepEqual(stats.waits,[650]);
});
test('respostas não confiáveis, aviso, conexão expirada, conta divergente e corpo excessivo',async()=>{
 for(const result of [null,{},[],{warning:'erro'},{error:'erro'},{status:'LOGIN_ERROR'},
   {status:'OUTDATED'},{item_id:'outra'},{v:'X'.repeat(32768)}]){
   const {call,stats}=setup(()=>envelope(result));
   await call(502);
   assert.deepEqual(stats.finished,[false]);
 }
 await setup(()=>envelope({results:[],status:'UPDATING'})).call(503);
 await setup(()=>Response.json({ok:true,tool:'outra',result:{}})).call(502);
 await setup(()=>new Response('conteúdo inesperado')).call(502);
 await setup(()=>{throw Error(config.MCP_TOKEN)}).call(502);
});
test('tempo esgotado cancela a conexão',async()=>{
 await assert.rejects(readMcp(config,(_,opts)=>new Promise((_,reject)=>{
   opts.signal.addEventListener('abort',()=>reject(Error()));
 }),()=>{},'balance',{},10),err=>err.status===504);
});

test('serviço privado exige ativação e vínculo exato antes de fazer qualquer consulta',async()=>{
  const env={PICPAY_DEV_TOKEN:config.MCP_TOKEN,PICPAY_DEV_CONTA:config.MCP_ACCOUNT_ID};
  let chamadas=0;
  const send=()=>{chamadas++;return success()};
  assert.equal((await lerLote(env,config.PICPAY_VINCULO,false,send)).erro,'CONFIGURACAO');
  env.IMPORTACAO_ATIVA='true';
  assert.equal((await lerLote(env,await vinculo(randomUUID()),false,send)).erro,'MCP_ESCOPO');
  assert.equal(chamadas,0);
});
