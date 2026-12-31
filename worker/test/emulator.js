import {planoEdicao,projetar,emAberto} from '../../integridade.mjs';
import {Miniflare} from 'miniflare';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {bundle} from '../build.js';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {simular} from './banco-ficticio.js';
import {vinculo} from '../src/extrato.js';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
const perfil=config.env.operacao;
const ratelimits=Object.fromEntries(perfil.ratelimits.map(({name,...opts})=>[name,opts]));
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
  if(service)await post('update',{localId:u.localId,customAttributes:JSON.stringify(
    service==='manual'?{picpay_conciliar:true}:{picpay_sync:true})},true);
  return {...u,...credentials};
}
const conciliador=await account('manual');
const item=randomUUID();
const bankId=randomUUID();
const banco=simular(item,bankId);
let extrato=false;
const [boss,member,inactive,unknown,service]=await Promise.all([false,false,false,false,true].map(account));
let calls=0;
let failProvider=false;
const options={
  modules:true,script:await bundle(true),compatibilityDate:config.compatibility_date,host:'127.0.0.1',ratelimits,
  bindings:{PICPAY_ATIVO:'true',SONDA_ATIVA:'true',EXTRATO_ATIVO:'true',PICPAY_VINCULO:await vinculo(bankId),SYNC_UID:service.localId,
    SYNC_EMAIL:service.email,SYNC_PASSWORD:service.password,CONTA_INTERNA:'unica',
    CONCILIACAO_ATIVA:'true',CONC_UID:conciliador.localId,CONC_EMAIL:conciliador.email,CONC_PASSWORD:conciliador.password,
    FIREBASE_WEB_API_KEY:'demo'},
  serviceBindings:{[perfil.services[0].binding]:{name:'privado',entrypoint:perfil.services[0].entrypoint}}
};
const cfg=JSON.parse(readFileSync(new URL('../wrangler.development.jsonc',import.meta.url)));
const script=(await build({entryPoints:[fileURLToPath(new URL('../'+cfg.main,import.meta.url))],
  bundle:true,external:['cloudflare:workers'],format:'esm',write:false})).outputFiles[0].text;
function ambiente(){
  return new Miniflare({host:'127.0.0.1',workers:[
    {...options,name:'principal'},
    {name:'privado',compatibilityDate:cfg.compatibility_date,modules:true,script,
      bindings:{PICPAY_DEV_TOKEN:randomUUID(),PICPAY_DEV_CONTA:bankId,IMPORTACAO_ATIVA:'true'},
      outboundService:async req=>{
        if(!extrato){
          calls++;
          assert.equal(req.url,'https://api.mcp.ai/api/openfinance/accounts/balance');
          if(failProvider)return Response.json({},{status:403});
        }
        return banco.fetch(req);
      }}
  ]});
}
let mf=ambiente();
async function check(person,status,route='permissoes',payload={}){
  const r=await mf.dispatchFetch('https://local.invalid/v1/'+route,{method:'POST',headers:{
    Authorization:'Bearer '+person.idToken,'Content-Type':'application/json',Origin:'https://rafaelrezador01.github.io'
  },body:JSON.stringify(payload)});
  const result=await r.json();
  if(Array.isArray(status)){
    assert.ok(status.includes(r.status),route+' '+r.status+' '+result.erro);
    return r.status;
  }
  assert.equal(r.status,status,route+' '+r.status+' '+result.erro);
  return result;
}
let seeded=false;
async function testarPainel(){
  const original=mf,antes=await fixture('');
  const rotas=[];
  let incidente=true;
  const data=new Date().toISOString();
  mf=new Miniflare({host:'127.0.0.1',workers:[
    {...options,name:'ponte',bindings:{PICPAY_ATIVO:'true',PICPAY_PAINEL_ATIVO:'true',
      EXTRATO_ATIVO:'true',FIREBASE_WEB_API_KEY:'demo',CONTA_INTERNA:'unica'},
      serviceBindings:{PICPAY_LEITURA:'privado'}},
    {name:'privado',compatibilityDate:cfg.compatibility_date,modules:true,script,
      bindings:{PICPAY_DEV_TOKEN:randomUUID(),PICPAY_DEV_CONTA:bankId,PICPAY_PAINEL_ATIVO:'true'},
      outboundService:async req=>{
        const url=new URL(req.url);
        assert.equal(url.origin,'https://api.mcp.ai');
        rotas.push(url.pathname);
        const body=await req.json();
        if(url.pathname==='/api/openfinance/accounts/balance'){
          assert.deepEqual(body,{account_ids:[bankId]});
          return Response.json({ok:true,tool:'openfinance_get_account_balance',result:{
            results:[{account_id:bankId,balance:{balance:'-0.09',currencyCode:'BRL',updateDateTime:data}}]}});
        }
        assert.equal(url.pathname,'/api/openfinance/transactions/list');
        assert.equal(body.account_id,bankId);assert.equal(body.page_size,5);
        return Response.json({ok:true,tool:'openfinance_list_transactions',result:{
          provider_incident:incidente?{name:'Mensagem privada'}:{
            degraded:true,status_page_url:'https://status.pluggy.ai',incidents:[
              {name:'PicPay - Transações de cartão de crédito não sendo retornada',impact:'minor',status:'identified'}]},
          account:{account_id:bankId,type:'BANK',bank:'PicPay'},page:1,totalPages:1,total:1,
          results:[{date:data,currencyCode:'BRL',amount:'30.41',type:'CREDIT',status:'POSTED',
            description:'Privada',paymentData:{document:'privado'}}]}});
      }}
  ]});
  try{
    const rota='painel-picpay';
    await check(inactive,403,rota);await check(unknown,403,rota);
    await check(member,400,rota,{conta:'outra'});
    for(const outro of ['verificar-conexao','extrato','atualizar-extrato','conciliacao','gira'])
      await check(member,503,outro);
    assert.equal(rotas.length,0);
    assert.deepEqual(await check(member,200,rota),{estado:'ALERTA_PROVEDOR'});
    incidente=false;
    const r=await check(boss,200,rota);
    assert.equal(r.saldo,-9);
    assert.equal(r.aviso,'CARTAO_CREDITO');
    assert.deepEqual(r.movimentos,[{instante:Date.parse(data),valor:3041,estado:'POSTED'}]);
    assert.equal(JSON.stringify(r).includes(bankId),false);
    assert.deepEqual(rotas,Array(2).fill(['/api/openfinance/accounts/balance','/api/openfinance/transactions/list']).flat());
    assert.deepEqual(await fixture(''),antes);
    console.log('OK · painel autenticado, alerta sem valores, amostra mínima e nenhuma escrita');
  }finally{await mf.dispose();mf=original}
}
try{
  assert.equal(await fixture(''),null,'Emulador não está vazio');
  const legacy={axe_financeiro:{
    trabalhadores:[{id:'a',nome:'Participante A',ativo:true},{id:'b',ativo:false}],
    lancamentos:[{id:'manual',tipo:'receita',status:'confirmado',valor:65},
      {id:'rifa',tipo:'receita',categoria:'Rifa',status:'confirmado',valor:20}],
    mensalidades:[{id:'m1',valor:65,status:'pendente'},{id:'m2',valor:65,status:'pendente'}],
    devedores:[{id:'d1',valor:15,status:'pendente'}]
  },app_banco:{transacoes:{ofx:{valor:65}}}};
  await fixture('',{...legacy,usuarios_acessos:{
    [boss.localId]:{perfil:'supremo',ativo:true},
    [member.localId]:{perfil:'usuario',ativo:true,picpayAprovado:true},
    [inactive.localId]:{perfil:'usuario',ativo:false}
  },picpay:{
    controle:{ativo:true,conta:'unica',sincronizador:service.localId,conciliador:conciliador.localId,vinculo:await vinculo(bankId)},
    autorizacoes:{conciliar:true,desfazer:true,sincronizar:true}
  }});
  seeded=true;
  await testarPainel();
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
  mf=ambiente();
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
  for(const [path,original] of Object.entries(legacy)){
    const financeiro=await fixture(path);
    if(path==='axe_financeiro')delete financeiro.baixasIntegradas;
    assert.deepEqual(financeiro,original);
  }
  console.log('OK · 30 dias, bloqueio, dupla importação, pendente → confirmado, retorno vazio e legado intacto');
  // Uma janela do limitador pode virar enquanto as páginas do extrato são lidas.
  // Use uma conta nova e repita apenas se a série atravessar a virada do minuto.
  await mf.dispose();mf=ambiente();
  for(let tentativa=0;tentativa<2;tentativa++){
    const semPerfil=await account();
    const minuto=Math.floor(Date.now()/60000);
    for(let i=0;i<10;i++)await check(semPerfil,403);
    const resultado=await check(semPerfil,[403,429]);
    if(resultado===429)break;
    assert.ok(tentativa===0&&Math.floor(Date.now()/60000)!==minuto,'Limite por usuário ausente');
  }
  console.log('OK · workerd + Auth + RTDB locais, autorização, revogação, trava e registro. Banco simulado.');
  await mf.dispose();mf=ambiente();
  const manual=(user,status,p)=>check(user,status,'conciliacao',p);
  const baseManual='picpay/contas/unica/manual/';
  const pix=id=>({id:'t_'+id,versao:0,valor:6500,instante:first.movimentos.find(m=>m.id==='t_'+id).instante,
    sentido:'entrada',acao:'confirmar',motivo:'Comprovante fictício',itens:[{tipo:'mensalidades',alvo:'m1',limite:6500,centavos:6500}]});
  const p1=pix('pix01'),p2=pix('pix02');
  const abrir={id:p1.id,acao:'abrir'};
  await manual(unknown,403,abrir);
  await manual(member,403,p1);
  await manual(service,403,p1);
  assert.equal((await manual(tes,200,abrir)).podeDesfazer,false);
  assert.equal((await manual(boss,200,{...abrir,acao:'consultar',tipo:'mensalidades',alvo:'m1'})).disponivel,6500);
  const race=async (a,b)=>{
    const res=await Promise.all([manual(tes,[200,409],a),manual(second,[200,409],b)]);
    assert.deepEqual(res.slice().sort(),[200,409]);
    return res[0]===200?a:b;
  };
  const winner=await race(p1,p2);
  const other=winner===p1?p2:p1;
  assert.equal(await fixture(baseManual+'fichas/'+other.id),null);
  assert.equal(await fixture(baseManual+'historico/'+other.id),null);
  assert.equal((await fixture(baseManual+'destinos/mensalidades_m1')).usado,6500);
  const patchUsuario=async(u,patch)=>{
    const r=await fetch(base+'.json?ns=demo-tuluca-default-rtdb&auth='+encodeURIComponent(u.idToken),{
      method:'PATCH',redirect:'error',body:JSON.stringify(patch),headers:{'Content-Type':'application/json'}
    });
    return r.status;
  };
  const paga=projetar(await fixture('axe_financeiro'));
  assert.equal(paga.mensalidades[0].status,'pago');
  assert.equal(paga.lancamentos.filter(l=>l._virtual).length,1);
  const atrasado=projetar(legacy.axe_financeiro);
  atrasado.mensalidades[0].status='pago';
  atrasado.mensalidades[0].lancamentoId='baixa';
  atrasado.lancamentos.push({id:'baixa',valor:65,status:'confirmado',tipo:'receita'});
  const duplicado=planoEdicao(legacy.axe_financeiro,atrasado,boss.localId,'conflito');
  assert.equal(await patchUsuario(boss,duplicado),401);
  assert.equal(await fixture('auditoria_financeiro/conflito'),null);
  assert.deepEqual(await fixture('axe_financeiro/lancamentos'),legacy.axe_financeiro.lancamentos);
  await manual(boss,409,{...other,itens:[{tipo:'lancamentos',alvo:'baixa',limite:6500,centavos:6500}]});
  console.log('OK · baixa manual atrasada e segundo Pix recusados sem lançamento duplicado');
  const undo={...winner,versao:1,acao:'desfazer',itens:undefined};
  await manual(tes,403,undo);
  await manual(boss,200,undo);
  assert.equal((await fixture(baseManual+'destinos/mensalidades_m1')).usado,0);
  const a={...other,itens:[{tipo:'lancamentos',alvo:'manual',limite:6500,centavos:3000}]};
  const b={...other,itens:[{...p1.itens[0],centavos:3000}]};
  const partial=await race(a,b);
  const result=await manual(boss,200,{acao:'abrir',id:partial.id});
  assert.equal(result.situacao,'Parcial');assert.equal(result.restante,3500);
  assert.equal(result.historico.length,1);
  assert.equal(result.historico[0].autor,partial===a?tes.localId:second.localId);
  await manual(boss,409,partial);
  await mf.dispose();mf=ambiente();
  const complete={...partial,versao:1,itens:[{...partial.itens[0],centavos:3500}]};
  assert.equal((await manual(tes,200,complete)).situacao,'Conciliado');
  const undoPartial={...undo,id:partial.id,versao:2};
  const hist=(await manual(boss,200,{acao:'abrir',id:partial.id})).historico;
  assert.equal(hist[0].antes.total,3000);assert.equal(hist[0].depois.total,6500);
  assert.equal((await check(tes,200,'extrato')).movimentos.find(m=>m.id===partial.id).situacao,'Conciliado');
  await manual(boss,200,undoPartial);
  assert.equal((await fixture(baseManual+'destinos/'+partial.itens[0].tipo+'_'+partial.itens[0].alvo)).usado,0);
  // A retirada da autorização do serviço recusa o lote inteiro.
  const snapshot=await fixture(baseManual);
  await fixture('picpay/controle/conciliador',null);
  await manual(tes,409,{...winner,versao:2});
  assert.deepEqual(await fixture(baseManual),snapshot);
  await fixture('picpay/controle/conciliador',conciliador.localId);
  await fixture('picpay/autorizacoes/conciliar',false);
  await manual(tes,403,abrir);
  for(const [path,original] of Object.entries(legacy)){
    const financeiro=await fixture(path);
    if(path==='axe_financeiro')delete financeiro.baixasIntegradas;
    assert.deepEqual(financeiro,original);
  }
  console.log('OK · concorrência por item e por Pix, parcial, auditoria, reversão, recusa atômica e legado intacto');
  await mf.dispose();mf=ambiente();
  await fixture('picpay/autorizacoes/conciliar',true);
  const source=await fixture('picpay/contas/unica/extrato/movimentos/t_pix01');
  const inserir=async(id,centavos)=>{
    await fixture('picpay/contas/unica/extrato/movimentos/'+id,{...source,centavos});
    return {...p1,id,valor:centavos};
  };
  const cem=await inserir('t_cem',10000);
  const div={...cem,itens:[p1.itens[0],{tipo:'devedores',alvo:'d1',limite:1500,centavos:1500},
    {tipo:'lancamentos',alvo:'rifa',limite:2000,centavos:2000}]};
  assert.equal((await manual(tes,200,div)).restante,0);
  const rateio=projetar(await fixture('axe_financeiro'));
  assert.equal(rateio.devedores[0].status,'pago');
  assert.equal(rateio.lancamentos.filter(l=>l._virtual).reduce((s,l)=>s+l.valor,0),80);
  assert.equal(rateio.lancamentos.find(l=>l.id==='rifa')._integrado,true);
  await manual(boss,200,{...cem,acao:'desfazer',versao:1,itens:undefined});
  for(const k of ['mensalidades_m1','devedores_d1','lancamentos_rifa'])
    assert.equal((await fixture(baseManual+'destinos/'+k)).usado,0);
  const vinte=await inserir('t_vinte',2000);
  await manual(tes,200,{...vinte,itens:[{...p1.itens[0],centavos:2000}]});
  const sessenta=await inserir('t_sessenta',6000);
  await manual(second,409,{...sessenta,itens:[{...p1.itens[0],centavos:4501}]});
  await manual(second,200,{...sessenta,itens:[{...p1.itens[0],centavos:4500}]});
  await manual(boss,200,{...vinte,acao:'desfazer',versao:1,itens:undefined});
  assert.equal((await fixture(baseManual+'destinos/mensalidades_m1')).usado,4500);
  assert.equal((await manual(second,200,{id:sessenta.id,acao:'abrir'})).restante,1500);
  for(const [path,original] of Object.entries(legacy)){
    const financeiro=await fixture(path);
    if(path==='axe_financeiro')delete financeiro.baixasIntegradas;
    assert.deepEqual(financeiro,original);
  }
  assert.deepEqual((await check(tes,200,'extrato')).posicao,updated.posicao);
  console.log('OK · divisão em três, estorno completo, excedente e preservação do Pix posterior');
  const before=await fixture(baseManual);
  const pessoa={id:vinte.id,acao:'associar',versao:2,vinculo:0,alvo:'a',motivo:'Referência fictícia conferida'};
  await manual(unknown,403,pessoa);
  await manual(tes,403,pessoa);
  await fixture(baseManual+'regras',{ativa:true,mensalidades:true});
  await manual(tes,409,{...pessoa,alvo:'b'});
  const vinc=await manual(tes,200,pessoa);
  assert.equal(vinc.versao,1);
  await manual(second,409,pessoa);
  const aberto=await manual(second,200,{id:vinte.id,acao:'abrir'});
  assert.equal(aberto.assistido.trabalhadorId,'a');
  const consulta={id:vinte.id,acao:'saldos',versao:2,vinculo:1,itens:[{tipo:'mensalidades',alvo:'m1'}]};
  assert.equal((await manual(second,200,consulta)).saldos[0].disponivel,2000);
  await manual(second,400,{...consulta,itens:Array(13).fill(consulta.itens[0])});
  await manual(boss,200,{...pessoa,vinculo:1,alvo:''});
  const registros=await fixture(baseManual+'pagadores/'+vinte.id);
  assert.equal(registros.v_1.autor,tes.localId);
  assert.equal(registros.v_2.antes,'a');assert.equal(registros.v_2.trabalhadorId,'');
  assert.equal(registros.v_2.autor,boss.localId);
  for(const path of ['historico','fichas','destinos'])assert.deepEqual(await fixture(baseManual+path),before[path]);
  {
    const {baixasIntegradas,...originais}=await fixture('axe_financeiro');
    assert.deepEqual(originais,legacy.axe_financeiro);
  }
  console.log('OK · vínculo de terceiro auditado e removível, saldo parcial, autorização e isolamento');
  await mf.dispose();mf=ambiente();
  const proposto={...vinte,versao:2,vinculo:1,itens:[{...p1.itens[0],centavos:2000}]};
  await manual(second,409,proposto);
  assert.deepEqual(await fixture(baseManual+'fichas'),before.fichas);
  assert.equal((await manual(second,200,{...proposto,vinculo:2})).situacao,'Conciliado');
  const auditado=await manual(boss,200,{acao:'abrir',id:vinte.id});
  assert.equal(auditado.historico[0].vinculo,2);
  await manual(boss,200,{...vinte,versao:3,acao:'desfazer',itens:undefined});
  assert.equal((await fixture(baseManual+'destinos/mensalidades_m1')).usado,4500);
  const novo=await inserir('t_novo',2000);
  await manual(tes,200,{...novo,vinculo:0,itens:proposto.itens});
  await manual(boss,200,{...novo,versao:1,acao:'desfazer',itens:undefined});
  {
    const {baixasIntegradas,...originais}=await fixture('axe_financeiro');
    assert.deepEqual(originais,legacy.axe_financeiro);
  }
  console.log('OK · vínculo alterado recusa sugestão antiga, confirmação assistida auditada e reversível');
  const gira=(u,status,p)=>check(u,status,'gira',p);
  await gira(tes,503,{acao:'abrir'});
  await mf.dispose();
  options.bindings.GIRA_ATIVA='true';options.bindings.AGENDA_ATIVA='true';
  mf=ambiente();
  const path='picpay/contas/unica/';
  const configAgenda={ativa:true,hora:0,limite:48,gira:10,normal:60,autorUid:boss.localId};
  await fixture(path+'agenda/config',configAgenda);
  const worker=await mf.getWorker('principal');
  const rodar=()=>worker.scheduled({scheduledTime:Date.now(),cron:perfil.triggers.crons[0]});
  banco.rows=simular(item,bankId).rows.slice(0,2);banco.balance='217.45';
  await fixture(lock,null);
  banco.incident={degraded:true,status_page_url:'https://status.pluggy.ai',incidents:[
    {name:'PicPay - Transações de cartão de crédito não sendo retornada',impact:'minor',status:'identified'}]};
  const consultas=banco.pages.length;
  await rodar();
  const estado=await fixture(path+'agenda/estado');
  assert.equal(estado?.resultado,'ok');
  assert.equal(estado.tipo,'conferencia');
  await rodar();
  assert.equal(banco.pages.length,consultas+1);
  const inicial=await check(tes,200,'extrato');
  assert.equal(inicial.historico[0].origem,'conferencia');
  assert.equal(inicial.posicao.aviso,'CARTAO_CREDITO');
  assert.equal(inicial.agenda.intervalo,60);
  assert.equal(inicial.gira,null);
  const abrirGira={acao:'abrir',versao:0,evento:'Ensaio local',rifas:'Teste',pendencias:'Conferir caixa',
    caixa:10000,lote:inicial.posicao.lote};
  for(const u of [member,unknown,service])await gira(u,403,abrirGira);
  const corridas=await Promise.all([gira(tes,[200,409],abrirGira),gira(second,[200,409],abrirGira)]);
  assert.deepEqual(corridas.sort(),[200,409]);
  const aberta=await check(tes,200,'extrato');
  assert.equal(aberta.agenda.intervalo,10);assert.equal(aberta.gira.bancoInicial,21745);
  await fixture(path+'extrato/movimentos/t_gira',{...source,instante:Date.now(),centavos:3000});
  const movGira=await fixture(path+'extrato/movimentos/t_gira');
  await manual(tes,200,{...p1,id:'t_gira',valor:3000,instante:movGira.instante,
    itens:[{tipo:'transferencia',centavos:3000,detalhe:'Transferência interna'}]});
  const corte=await gira(second,200,{acao:'cortar',versao:1});
  assert.equal(corte.fase,'conferencia');
  const fechar={acao:'fechar',revisao:inicial.revisao,versao:2,caixa:11500,lote:inicial.posicao.lote,
    linhas:[{forma:'Dinheiro',sentido:'entrada',categoria:'Cantina',centavos:1500}],banco:[]};
  await gira(tes,409,{...fechar,lote:'anterior'});
  await gira(boss,409,fechar);
  fechar.revisao=(await check(tes,200,'extrato')).revisao;
  const decisao={id:'t_gira',sentido:'entrada',centavos:3000,categoria:'Rifa'};
  await gira(boss,409,{...fechar,banco:[decisao]});
  fechar.banco=[{...decisao,categoria:'Usar conciliação'}];
  const fim=await gira(boss,200,fechar);
  assert.equal(fim.resumo.transferencias,3000);
  console.log('OK · transferência não pode virar receita de rifa. Revisão vencida recusada');
  assert.equal(fim.resumo.caixa.diferenca,0);assert.equal(fim.resumo.receitas,1500);
  assert.equal(fim.resumo.naoIdentificados.entrada,0);
  assert.equal(fim.resumo.provisorio,true);
  assert.equal(fim.fechadaPor,boss.localId);
  await gira(second,409,fechar);
  const final=await check(tes,200,'extrato');
  assert.equal(final.fechamentos.length,1);
  assert.equal(Object.keys(await fixture(path+'giras/historico')).length,3);
  assert.deepEqual(final.posicao,inicial.posicao);
  for(const [k,v] of Object.entries(legacy)){
    const atual=await fixture(k);
    if(k==='axe_financeiro')delete atual.baixasIntegradas;
    assert.deepEqual(atual,v);
  }
  console.log('OK · agendamento do Worker sem duplicidade, gira concorrente, corte e fechamento provisório sem apropriar Pix');
  // Avança o relógio da última execução simulada sem fazer qualquer chamada externa.
  await fixture(lock,null);
  await fixture(path+'agenda/estado/ultima',Date.now()-7200000);
  banco.status='LOGIN_ERROR';
  await rodar();
  const pausado=await fixture(path+'agenda/estado');
  assert.equal(pausado.bloqueio,true);
  assert.equal(pausado.erro,'MCP_REAUTORIZAR');
  await fixture(lock,null);
  await rodar();
  assert.deepEqual(await fixture(path+'agenda/estado'),pausado);
  assert.deepEqual(await fixture(path+'extrato/posicao'),inicial.posicao);
  await fixture(path+'agenda/config/ativa',false);
  await rodar();
  assert.equal(await fixture(lock),null);
  console.log('OK · consentimento expirado suspende agenda sem perder posição. Agenda desligada não abre reserva.');
  const antigo=await fixture('axe_financeiro');
  assert.equal(emAberto(projetar(antigo).mensalidades[0]),20);
  function incluir(base,u,id){
    const vista=projetar(base);
    vista.lancamentos.push({id,valor:10,tipo:'receita',status:'confirmado'});
    return planoEdicao(base,vista,u.localId,'evento'+id);
  }
  const loteA=incluir(antigo,boss,'A'),loteB=incluir(antigo,tes,'B');
  assert.equal(await patchUsuario(boss,loteA),200);
  assert.equal(await patchUsuario(tes,loteB),401);
  assert.equal(await fixture('auditoria_financeiro/eventoB'),null);
  const originalA=await fixture('');
  assert.equal(await patchUsuario(tes,incluir(originalA.axe_financeiro,tes,'B')),200);
  const apos=await fixture('axe_financeiro');
  assert.deepEqual(apos.lancamentos.map(l=>l.id),['manual','rifa','A','B']);
  assert.equal(apos._edicao.versao,2);
  assert.deepEqual(apos.baixasIntegradas,antigo.baixasIntegradas);
  assert.deepEqual(await fixture('.settings/rules'),JSON.parse(readFileSync('database.rules.json','utf8')));
  assert.equal(await fixture('restauracaoIsolada'),null);
  await fixture('restauracaoIsolada',JSON.parse(JSON.stringify(originalA)));
  assert.deepEqual(await fixture('restauracaoIsolada'),originalA);
  assert.deepEqual(await fixture('axe_financeiro'),apos);
  console.log('OK · escrita vencida negada, nova tentativa preservou A e B. Cópia sintética restaurada à parte, sem perder B');
}finally{
  if(seeded)await fixture('',null);
  await mf.dispose();
}
