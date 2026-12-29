// Executar somente no projeto local demo-tuluca, com base descartável.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');
const project = 'demo-tuluca';
const auth = 'http://127.0.0.1:19199/identitytoolkit.googleapis.com/v1/';
const db = 'http://127.0.0.1:19104/';
const admin = { idToken:'owner' }; // credencial fictícia reservada ao emulador
const doc = JSON.parse(fs.readFileSync(require.resolve('../database.rules.json')));
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const source = html.split('<script type="module">')[1].split('</script>')[0];
const role = 'usuarios_acessos/';
const account = 'picpay/contas/unica/';
const checks = 'picpay/autorizacoes/';
const time = Date.now();
const entry = {centavos:6500, instante:time, sentido:'entrada'};
const balance = {centavos:10000, instante:time};
const query = '&orderBy=%22instante%22&limitToLast=100';
let allowed=0, refused=0;

async function authPost(op, payload, owner=false) {
  const res = await fetch(auth+'accounts:'+op+'?key=demo',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json',
      ...(owner?{Authorization:'Bearer owner'}:{})},body:JSON.stringify(payload)
  });
  assert.ok(res.ok,op+' no emulador Auth: '+res.status);
  return res.json();
}
async function person(service=false) {
  const credentials = {email:randomUUID()+'@example.invalid', password:randomUUID(), returnSecureToken:true};
  const user = await authPost('signUp',credentials);
  if(service) await authPost('update',{localId:user.localId,customAttributes:JSON.stringify(
    service==='manual'?{picpay_conciliar:true}:{picpay_sync:true})},true);
  return authPost('signInWithPassword',credentials);
}
async function request(user,path,body,method,params='',deny=false,headers={}) {
  // O emulador RTDB trata Bearer como acesso administrativo. Só tokens
  // fictícios do Auth Emulator trafegam aqui, exclusivamente no loopback.
  const authParam=user&&user!==admin?'&auth='+encodeURIComponent(user.idToken):'';
  const res=await fetch(db+path+'.json?ns='+project+'-default-rtdb'+params+authParam,{
    method:method||(body===undefined?'GET':'PUT'),redirect:'error',
    headers:{'Content-Type':'application/json',...(user===admin?{Authorization:'Bearer owner'}:{}),...headers},
    body:JSON.stringify(body)
  });
  const label=(method||(body===undefined?'GET':'PUT'))+' '+path+' HTTP '+res.status;
  if(deny){
    assert.ok([401,403].includes(res.status), 'Deveria negar: '+label);
    refused++;
    return;
  }
  assert.ok(res.ok,'Deveria permitir: '+label);
  allowed++;
  return res.json();
}
const deny=(user,path,body,method,params)=>request(user,path,body,method,params,true);
const pathOf=u=>role+u.localId;
const active={perfil:'usuario',ativo:true};
const pending=u=>({perfil:'usuario',ativo:false,pendente:true,email:u.email,criadoEm:time});

// Executa o fluxo real de primeiro login e aprovação com dependências locais.
function frontend(user, supreme=false) {
  const state={
    firebaseDB:null, firebaseAuth:{currentUser:{uid:user.localId,email:user.email}},
    perfilAcessoAtual:{},raizRef:'',_usuariosConfigCache:{},
    ref:(_,path)=>path, exigirSupremo:()=>supreme,uid:randomUUID,
    update:(path,v)=>request(user,path,v,'PATCH'),confirm:()=>true,
    alert:()=>assert.fail('Falha do fluxo administrativo'),
    get:async path=>{
      const data=await request(user,path);
      return {exists:()=>data!==null,val:()=>data};
    }
  };
  vm.runInNewContext([
    source.slice(source.indexOf('function dadosPerfilNormalizados'),source.indexOf('function aplicarPerfilNaInterface')),
    source.slice(source.indexOf('async function salvarConfiguracaoUsuario'),source.indexOf('async function alterarPermissaoUsuario')),
    source.slice(source.indexOf('async function alterarStatusUsuario'),source.indexOf('// RELATORIOS',source.indexOf('async function alterarStatusUsuario')))
  ].join('\n'),state);
  return state;
}
async function banking(user, ok, supreme=false) {
  if(ok){
    assert.deepEqual(await request(user,account+'saldo'),balance);
    assert.deepEqual(await request(user,account+'transacoes',undefined,'GET',query),{p1:entry});
    for(const action of ['conciliar','sincronizar'])assert.equal(await request(user,checks+action),true);
  }else{
    for(const path of ['saldo','transacoes/p1','conciliacoes/p1']) await deny(user,account+path);
    for(const action of ['conciliar','sincronizar'])await deny(user,checks+action);
  }
  if(supreme)assert.equal(await request(user,checks+'desfazer'),true);
  else await deny(user,checks+'desfazer');
  for(const path of ['saldo','transacoes/p1','conciliacoes/p1'])await deny(user,account+path,entry);
  await deny(user,'picpay/controle/ativo',true);
  await deny(user,checks+'desfazer',true);
  await deny(user,'picpay/contas/outra/saldo');
  await deny(user,account+'transacoes');
  await deny(user,account+'transacoes',undefined,'GET',query.replace('100','101'));
}

async function main(){
  const loaded=await request(admin,'.settings/rules');
  assert.deepEqual(loaded,doc,'Regras locais diferentes das configuradas no emulador');
  if(await request(admin,'')!==null)throw Error('Use uma instância vazia e descartável.');
  const [boss,legacy,fresh,blocked,reader,service,other]=await Promise.all(
    [false,false,false,false,false,true,true].map(person));
  const before={
    axe_financeiro:{lancamentos:{original:{id:'original',valor:65}}},
    app_banco:{transacoes:{ofx:{valor:65}}},
    usuarios_acessos:{
      [boss.localId]:{perfil:'supremo',ativo:true},
      [legacy.localId]:active,
      [blocked.localId]:{perfil:'usuario',ativo:false},
      [reader.localId]:{...active,permissoes:{app_banco_visualizar:true},picpayAprovado:true}
    }
  };
  const ctrl='picpay/controle/ativo';
  await request(admin,'',before);
  try{
    await request(admin,'picpay',{
      controle:{ativo:false,conta:'unica',sincronizador:service.localId},
      autorizacoes:{sincronizar:true,conciliar:true,desfazer:true}
    });
    await deny(boss,checks+'conciliar');
    await deny(reader,account+'saldo');
    await deny(service,account+'saldo',balance);
    await request(admin,ctrl,true);
    await request(service,account+'saldo',balance);
    await request(service,account+'transacoes/p1',entry);
    await request(service,account+'sincronizacoes/l1',{estado:'ok',instante:time});
    await deny(service,account+'sincronizacoes/l1',{estado:'erro',instante:time});
    await deny(service,account+'transacoes/p1',null);
    await deny(service,account+'transacoes/p2',{...entry,centavos:2.5});
    await deny(service,account+'saldo',{...balance,extra:'indevido'});
    await deny(other,account+'saldo',balance);
    await deny(service,'picpay/contas/outra/saldo',balance);
    for(const path of ['axe_financeiro','auditoria_financeiro','app_banco',role+boss.localId,account+'conciliacoes/p1',ctrl]){
      await deny(service,path,true);
      await deny(service,path);
    }
    await deny(service,pathOf(service),pending(service));
    // Mesmo uma associação administrativa acidental não deve liberar o serviço.
    await request(admin,pathOf(service),{perfil:'supremo',ativo:true});
    await deny(service,account+'saldo',balance);
    await deny(service,'axe_financeiro');
    await deny(service,'app_banco');
    await deny(service,role+fresh.localId,active);
    await deny(service,checks+'desfazer');
    await request(admin,pathOf(service),null);
    console.log('OK · integração desligada, sincronizador isolado, escopo, tipos e exclusões');
    for(const u of [null,fresh,blocked]){
      await deny(u,'axe_financeiro');
      await deny(u,'axe_financeiro/lancamentos/outro',{valor:10});
      await deny(u,'app_banco');
      await deny(u,'auditoria_financeiro');
      await banking(u,false);
    }
    const conc=await person('manual');
    await request(admin,'picpay/controle/conciliador',conc.localId);
    await deny(conc,pathOf(conc),pending(conc));
    await request(admin,pathOf(conc),{perfil:'supremo',ativo:true});
    for(const target of ['axe_financeiro','app_banco',account+'saldo',checks+'conciliar']){
      await deny(conc,target);
      await deny(conc,target,true);
    }
    await request(admin,pathOf(conc),null);
    const livro=account+'manual/';
    for(const u of [null,fresh,blocked,legacy,service,conc,boss,reader]){
      for(const k of ['fichas/t_1','destinos/mensalidades_m1','historico/t_1/evento']){
        await deny(u,livro+k,entry);
        await deny(u,livro+k,null);
      }
      await deny(u,livro+'historico/t_1');
      await deny(u,livro+'regras/ativa',true);
      await deny(u,livro+'pagadores/t_1/v_1',{trabalhadorId:'a'});
      await deny(u,livro+'pagadores/t_1');
      if(u!==boss&&u!==reader)await deny(u,livro+'regras');
      await deny(u,livro+'fichas');
      if(u!==boss&&u!==reader)await deny(u,livro+'fichas/t_1');
    }
    // Gravação de teste com saldo concorrente. Uma falha no último
    // destino tem de rejeitar também a ficha e o evento válidos.
    await request(admin,account+'extrato/movimentos/t_1',{...entry,estado:'POSTED'});
    const depois={referencia:'ref1',valor:6500,sentido:'entrada',instante:time,versao:1,total:6500,situacao:'Conciliado',
      itens:[{tipo:'receita',detalhe:'Teste',centavos:6500}]};
    const change={'fichas/t_1':{...depois,evento:'ev'},'historico/t_1/ev':{id:'t_1',versao:1,antes:{total:0},depois,
      acao:'confirmar',autor:reader.localId,quando:{'.sv':'timestamp'},motivo:'Teste'}};
    const reflexo={versao:1,evento:'ev',dia:'2026-05-01',forma:'Pix',itens:[{tipo:'receita',categoria:'Outros',centavos:6500}]};
    const lote=c=>({...Object.fromEntries(Object.entries(c).map(([k,v])=>[livro+k,v])),
      [livro+'revisao']:'ev','axe_financeiro/baixasIntegradas/ref1':reflexo});
    await deny(conc,livro,change,'PATCH');
    await deny(conc,'',lote({...change,'destinos/mensalidades_m1':{id:'t_1',evento:'ev',versao:2,usado:6500}}),'PATCH');
    assert.equal(await request(admin,livro),null);
    await deny(conc,'',lote({'fichas/t_1':change['fichas/t_1']}),'PATCH');
    await deny(conc,'',lote({...change,'historico/t_1/ev':{...change['historico/t_1/ev'],acao:'desfazer'}}),'PATCH');
    await request(admin,livro+'regras',{ativa:true});
    await request(admin,livro+'pagadores/t_1/v_1',{versao:1,trabalhadorId:'a'});
    await deny(conc,'',lote({...change,'historico/t_1/ev':{...change['historico/t_1/ev'],vinculo:0}}),'PATCH');
    assert.equal(await request(admin,livro+'fichas/t_1'),null);
    await request(conc,'',lote(change),'PATCH');
    await deny(conc,livro,change,'PATCH');
    await deny(conc,livro+'historico/t_1/ev',null);
    await deny(conc,livro+'historico/t_1/ev/motivo','Alterado');
    assert.equal((await request(reader,livro+'fichas/t_1')).total,6500);
    console.log('OK · livro isolado, lote atômico, auditoria imutável, conflito e reversão protegida');
    for(const u of [null,fresh,blocked,legacy,service,conc,boss,reader]){
      for(const k of ['giras/atual','giras/historico/v_1','agenda/config','agenda/estado']){
        await deny(u,account+k,entry);
        await deny(u,account+k,null);
      }
      await deny(u,account+'giras/historico');
      if(u!==boss&&u!==reader)await deny(u,account+'giras/atual');
    }
    await banking(boss,true,true);
    await banking(reader,true);
    await banking(legacy,false);
    assert.deepEqual(await request(legacy,'axe_financeiro'),{...before.axe_financeiro,baixasIntegradas:{ref1:reflexo}});
    assert.deepEqual(await request(reader,'app_banco'),before.app_banco);
    await deny(reader,'app_banco/transacoes/outro',entry);
    await deny(legacy,'app_banco');
    await deny(legacy,pathOf(legacy)+'/picpayAprovado',true);
    await deny(legacy,pathOf(fresh),active);
    for(const patch of [{ativo:true},{perfil:'supremo'},{picpayAprovado:true},{uid:'outro'},
                        {email:boss.email},{permissoes:{cantina_admin:true}}]){
      await deny(fresh,pathOf(fresh),{...pending(fresh),...patch});
    }
    const client=frontend(fresh);
    const login=()=>client.carregarPerfilAcesso(client.firebaseAuth.currentUser);
    await assert.rejects(login,/AGUARDA_APROVACAO/);
    await assert.rejects(login,/AGUARDA_APROVACAO/);
    await deny(fresh,pathOf(fresh)+'/ativo',true);
    await deny(fresh,'axe_financeiro');
    await banking(fresh,false);
    console.log('OK · anônimo, desconhecido, bloqueado, pendente e contas antigas');
    const ui=frontend(boss,true);
    ui._usuariosConfigCache[fresh.localId]=pending(fresh);
    await ui.alterarStatusUsuario(fresh.localId,true,{});
    assert.equal((await login()).ativo,true);
    await banking(fresh,true);
    await deny(fresh,pathOf(fresh)+'/perfil','supremo');
    await deny(fresh,pathOf(legacy)+'/picpayAprovado',true);
    await deny(fresh,role);
    await deny(fresh,'auditoria_financeiro/evento',{usuarioUid:boss.localId});
    await ui.alterarStatusUsuario(fresh.localId,false,{});
    await assert.rejects(login,/ACESSO_DESATIVADO/);
    await banking(fresh,false);
    await ui.salvarConfiguracaoUsuario(legacy.localId,{picpayAprovado:true},'Aprovação de teste');
    await banking(legacy,true);
    await ui.salvarConfiguracaoUsuario(legacy.localId,{picpayAprovado:null},'Revogação de teste');
    await banking(legacy,false);
    assert.equal(Object.keys(await request(boss,'auditoria_financeiro')).length,4);
    console.log('OK · Supremo aprova e bloqueia, acesso igual para aprovados, reversão só do Supremo');
    const later={id:'posterior',valor:35};
    const path='axe_financeiro/lancamentos/0';
    const {planoEdicao,projetar}=await import('../integridade.mjs');
    const editado=projetar(before.axe_financeiro);
    editado.lancamentos.push(later);
    const patch=planoEdicao(before.axe_financeiro,editado,legacy.localId,'ensaio');
    await deny(legacy,path,later);
    await deny(legacy,'axe_financeiro',before.axe_financeiro);
    await deny(legacy,'axe_financeiro/baixasIntegradas/falso',{versao:1});
    await deny(legacy,'',{...patch,'auditoria_financeiro/ensaio':null},'PATCH');
    await request(legacy,'',patch,'PATCH');
    await deny(reader,'',{[path]:null,[account+'saldo']:balance},'PATCH');
    await request(admin,ctrl,false);
    await banking(boss,false);
    await banking(reader,false);
    await deny(reader,checks+'sincronizar');
    await deny(service,account+'saldo',balance);
    assert.deepEqual(await request(legacy,'axe_financeiro/lancamentos'),{
      original:before.axe_financeiro.lancamentos.original,0:later
    });
    assert.deepEqual(await request(reader,'app_banco'),before.app_banco);
    console.log('OK · atualização recusada por inteiro, desligamento preserva lançamento posterior e OFX');
    console.log({allowed,refused});
  }finally{
    await request(admin,'',null);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
