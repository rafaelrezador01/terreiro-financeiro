import {Miniflare} from 'miniflare';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {bundle} from '../build.js';
import {simular} from './banco-ficticio.js';
import {vinculo} from '../src/extrato.js';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
const ratelimits=Object.fromEntries(config.ratelimits.map(({name,...opts})=>[name,opts]));
const base='http://127.0.0.1:19104/';
const auth='http://127.0.0.1:19199/identitytoolkit.googleapis.com/v1/accounts:';
async function fixture(path,data){
  const r=await fetch(base+path+'.json?ns=demo-tuluca-default-rtdb',{
    method:data===undefined?'GET':'PUT',body:JSON.stringify(data),redirect:'error',
    headers:{Authorization:'Bearer owner','Content-Type':'application/json'}
  });
  assert.ok(r.ok);return r.json();
}
async function account(service=false){
  const credentials={email:randomUUID()+'@example.invalid',password:randomUUID(),returnSecureToken:true};
  async function post(op,args,admin=false){
    const r=await fetch(auth+op+'?key=demo',{method:'POST',redirect:'error',body:JSON.stringify(args),
      headers:{'Content-Type':'application/json',...(admin?{Authorization:'Bearer owner'}:{})}});
    assert.ok(r.ok);return r.json();
  }
  const u=await post('signUp',credentials);
  if(service)await post('update',{localId:u.localId,customAttributes:JSON.stringify({picpay_sync:true})},true);
  return {...u,...credentials};
}
const item=randomUUID();
const bankId=randomUUID();
const banco=simular(item,bankId);
let extrato=false;
const [boss,member,inactive,unknown,service]=await Promise.all([false,false,false,false,true].map(account));
let calls=0;
let failProvider=false;
const options={
  modules:true,script:await bundle(true),compatibilityDate:config.compatibility_date,host:'127.0.0.1',ratelimits,
  bindings:{PICPAY_ATIVO:'true',SONDA_ATIVA:'true',EXTRATO_ATIVO:'true',MCP_ACCOUNT_ID:bankId,SYNC_UID:service.localId,
    SYNC_EMAIL:service.email,SYNC_PASSWORD:service.password,CONTA_INTERNA:'unica',
    FIREBASE_WEB_API_KEY:'demo',MCP_ITEM_ID:item,MCP_TOKEN:randomUUID()},
  serviceBindings:{FAKE:async req=>{
    if(extrato)return banco.fetch(req);
    calls++;
    assert.equal(req.url,'https://api.mcp.ai/api/openfinance/connections/status');
    assert.deepEqual(await req.json(),{item});
    if(failProvider)return Response.json({},{status:403});
    return Response.json({ok:true,tool:'openfinance_get_item_status',result:{item_id:item}});
  }}
};
let mf=new Miniflare(options);
async function check(person,status,route='permissoes'){
  const r=await mf.dispatchFetch('https://local.invalid/v1/'+route,{method:'POST',headers:{
    Authorization:'Bearer '+person.idToken,'Content-Type':'application/json',Origin:'https://rafaelrezador01.github.io'
  },body:'{}'});
  const result=await r.json();
  if(Array.isArray(status)){
    assert.ok(status.includes(r.status),route+' '+r.status+' '+result.erro);
    return r.status;
  }
  assert.equal(r.status,status,route+' '+r.status+' '+result.erro);
  return result;
}
let seeded=false;
try{
  assert.equal(await fixture(''),null,'Emulador não está vazio');
  const legacy={axe_financeiro:{lancamentos:{manual:{valor:65}}},app_banco:{transacoes:{ofx:{valor:65}}}};
  await fixture('',{...legacy,usuarios_acessos:{
    [boss.localId]:{perfil:'supremo',ativo:true},
    [member.localId]:{perfil:'usuario',ativo:true,picpayAprovado:true},
    [inactive.localId]:{perfil:'usuario',ativo:false}
  },picpay:{
    controle:{ativo:true,conta:'unica',sincronizador:service.localId,vinculo:await vinculo(bankId)},
    autorizacoes:{conciliar:true,desfazer:true,sincronizar:true}
  }});
  seeded=true;
  assert.deepEqual(await check(member,200),{sincronizar:true,conciliar:true,desfazer:false});
  assert.equal((await check(boss,200)).desfazer,true);
  await check(inactive,403);
  await check(unknown,403,'verificar-conexao');
  await check({idToken:'invalid.local.token'},401);
  await check(service,403,'verificar-conexao');
  assert.equal(calls,0);
  assert.deepEqual(await check(member,200,'verificar-conexao'),{respostaRecebida:true});
  await check(boss,429,'verificar-conexao');
  assert.equal(calls,1);
  const logs=await fixture('picpay/contas/unica/sondas');
  assert.equal(Object.values(logs)[0].estado,'ok');
  assert.equal(Object.values(logs)[0].autorUid,member.localId);
  const lock='picpay/contas/unica/ultimaSonda';
  await fixture(lock,null);
  const parallel=await Promise.all([member,member,boss].map(u=>check(u,[200,429],'verificar-conexao')));
  assert.deepEqual(parallel.sort(),[200,429,429]);
  assert.equal(calls,2);
  await fixture(lock,null);
  failProvider=true;
  await check(boss,502,'verificar-conexao');
  const after=Object.values(await fixture('picpay/contas/unica/sondas'));
  assert.equal(after.filter(x=>x.estado==='erro'&&x.autorUid===boss.localId).length,1);
  assert.equal(after.length,3);
  await fixture(lock,null);
  await fixture('picpay/controle/conta','outra');
  await check(boss,429,'verificar-conexao');
  await fixture('picpay/controle/conta','unica');
  await fixture('usuarios_acessos/'+member.localId+'/picpayAprovado',null);
  await check(member,403);
  await fixture('picpay/controle/ativo',false);
  await check(boss,403,'verificar-conexao');
  assert.equal(calls,3);
  // Cada suíte usa sua própria janela de limite por IP, com as cotas originais.
  await mf.dispose();
  mf=new Miniflare(options);
  extrato=true;
  await fixture('picpay/controle/ativo',true);
  const tes=await account();
  await fixture('usuarios_acessos/'+tes.localId,{perfil:'usuario',ativo:true,picpayAprovado:true});
  const sync=async status=>{
    await fixture(lock,null);
    return check(tes,status,'atualizar-extrato');
  };
  await check(member,403,'extrato');
  await check(unknown,403,'atualizar-extrato');
  assert.equal((await check(tes,200,'extrato')).posicao,null);
  assert.equal((await sync(200)).consultadas,3);
  await check(tes,429,'atualizar-extrato');
  const first=await check(tes,200,'extrato');
  assert.equal(first.posicao.centavos,21745);
  assert.equal(first.posicao.aplicadoCentavos,21745);
  assert.equal(first.posicao.bloqueadoCentavos,0);
  assert.equal(JSON.stringify(first).includes('NÃO EXPORTAR'),false);
  assert.equal(first.movimentos.length,3);
  await sync(200);
  const repeat=await check(tes,200,'extrato');
  assert.deepEqual(first.movimentos,repeat.movimentos);
  assert.equal(repeat.historico.length,2);
  banco.rows[2].status='POSTED';
  await sync(200);
  const updated=await check(tes,200,'extrato');
  assert.ok(updated.movimentos.every(t=>t.estado==='POSTED'));
  banco.balance='0.00';
  // Regressão de confirmado para pendente deve recusar a atualização inteira.
  banco.rows[2].status='PENDING';
  const second=await account();
  await fixture('usuarios_acessos/'+second.localId,{perfil:'usuario',ativo:true,picpayAprovado:true});
  const originalAccount=banco.pageAccount;
  banco.pageAccount={id:randomUUID()};
  await fixture(lock,null);
  await check(second,502,'atualizar-extrato');
  const mismatch=await check(second,200,'extrato');
  assert.deepEqual(mismatch.posicao,updated.posicao);
  assert.deepEqual(mismatch.movimentos,updated.movimentos);
  assert.equal(mismatch.historico[0].motivo,'MCP_ESCOPO');
  banco.pageAccount=originalAccount;
  await fixture(lock,null);
  await check(second,503,'atualizar-extrato');
  const refused=await check(second,200,'extrato');
  assert.deepEqual(refused.posicao,updated.posicao);
  assert.deepEqual(refused.movimentos,updated.movimentos);
  banco.rows=[];
  await sync(502);
  const afterFail=await check(tes,200,'extrato');
  assert.deepEqual(afterFail.movimentos,updated.movimentos);
  assert.deepEqual(afterFail.posicao,updated.posicao);
  assert.equal(afterFail.historico[0].estado,'erro');
  for(const [path,original] of Object.entries(legacy))assert.deepEqual(await fixture(path),original);
  console.log('OK · 30 dias, bloqueio, dupla importação, pendente → confirmado, retorno vazio e legado intacto');
  // Uma solicitação de unknown já foi recusada no início do teste de extrato.
  for(let i=0;i<9;i++)await check(unknown,403);
  await check(unknown,429);
  console.log('OK · workerd + Auth + RTDB locais, autorização, revogação, trava e registro. Banco simulado.');
}finally{
  if(seeded)await fixture('',null);
  await mf.dispose();
}
