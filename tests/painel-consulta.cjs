// Executar com jsdom disponível no ambiente de testes. Sem rede ou Firebase.
const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
async function testar(){
  const {montarConsulta}=await import('../picpay.js');
  const dom=new JSDOM('<main></main>');
  global.document=dom.window.document;
  const root=document.querySelector('main');
  const controller=new AbortController();
  let calls=0,resolve;
  montarConsulta(root,path=>{
    assert.equal(path,'painel-picpay');calls++;
    return new Promise(r=>{resolve=r});
  },controller.signal);
  assert.equal(calls,0);
  const button=root.querySelector('button');
  const amostra={estado:'AMOSTRA',from:'2026-02-01',to:'2026-03-02',saldo:900,
    consultado:Date.now(),posicao:Date.now(),movimentos:[
      {instante:Date.now(),valor:-423,estado:'PENDING',descricao:'NÃO MOSTRAR'}]};
  const first=button.onclick();
  await button.onclick();
  assert.equal(calls,1);
  resolve(amostra);await first;
  assert.match(root.textContent,/9,00/);
  assert.match(root.textContent,/4,23/);
  assert.doesNotMatch(root.textContent,/NÃO MOSTRAR|Conciliar|Gira/);
  const informativo=button.onclick();
  resolve({...amostra,aviso:'CARTAO_CREDITO'});await informativo;
  assert.match(root.textContent,/cartão de crédito PicPay/);
  assert.match(root.textContent,/9,00/);assert.match(root.textContent,/4,23/);
  assert.equal(root.querySelector('a').href,'https://status.pluggy.ai/');
  const desconhecido=button.onclick();
  resolve({...amostra,aviso:'OUTRO'});await desconhecido;
  assert.doesNotMatch(root.textContent,/9,00|4,23/);
  const second=button.onclick();
  assert.doesNotMatch(root.textContent,/9,00|4,23/);
  resolve({...amostra,estado:'ALERTA_PROVEDOR'});await second;
  assert.match(root.textContent,/incidente/);
  assert.doesNotMatch(root.textContent,/9,00|4,23/);
  assert.equal(root.querySelector('a').href,'https://status.pluggy.ai/');
  const third=button.onclick();
  controller.abort();resolve(amostra);await third;
  assert.equal(root.textContent,'');
  dom.window.close();
  console.log('OK · consulta manual, duplo clique, alerta sem valores e cancelamento');
}
testar().catch(e=>{console.error(e);process.exitCode=1});
