import {test} from 'node:test';
import assert from 'node:assert/strict';
import {executar,valorOriginal} from '../../conciliacao.mjs';
import {ficticio} from '../../tests/livro-ficticio.mjs';

function simular(valores=[6500]){
  const mov=valores.map((n,i)=>({id:'t_'+i,instante:100+i,centavos:Math.abs(n),
    sentido:n>0?'entrada':'saida',estado:'POSTED'}));
  const io=ficticio(mov);
  const enviar=(n,itens,acao='confirmar',over={},supremo=false)=>{
    const {id,instante,sentido,centavos:valor}=mov[n];
    return executar(io,{id,valor,instante,sentido,acao,versao:io.ficha(id)?.versao||0,
      motivo:'Comprovante familiar fictício',itens,...over},supremo?'supremo':'operador',supremo);
  };
  return {io,mov,enviar,undo:n=>enviar(n,undefined,'desfazer',{},true),
    ver:n=>executar(io,{id:mov[n].id,acao:'abrir'},'operador',false)};
}
const mensal=(alvo,centavos=6500)=>({tipo:'mensalidades',alvo,centavos,limite:6500});
const paga={tipo:'lancamentos',alvo:'manual',centavos:6500,limite:6500};
const livre=(tipo,centavos)=>({tipo,centavos,detalhe:'Referência fictícia fornecida'});
test('R$ 65 já lançado é apenas vinculado, sem duplicar nem repetir após perda de resposta',async()=>{
  const {io,enviar,undo}=simular();
  const before=structuredClone(io.db);
  assert.equal((await enviar(0,[paga])).situacao,'Conciliado');
  await assert.rejects(enviar(0,[paga],'confirmar',{versao:0}),/REVISAR/);
  await assert.rejects(enviar(0,[paga]),/REVISAR/);
  assert.equal(io.eventos.t_0.length,1);
  assert.equal((await undo(0)).restante,6500);
  assert.equal(io.destinos.lancamentos_manual.usado,0);
  assert.deepEqual(io.db,before);
});
test('R$ 130 de familiar quitam duas competências do mesmo participante',async()=>{
  const {io,enviar}=simular([13000]);
  assert.equal((await enviar(0,[mensal('m1'),mensal('m2')])).restante,0);
  assert.equal(io.destinos.mensalidades_m1.usado,6500);
  assert.equal(io.destinos.mensalidades_m2.usado,6500);
});
test('R$ 100 em mensalidade, dívida antiga e rifa. Preserva datas e estorna as três partes',async()=>{
  const {io,enviar,undo,ver}=simular([10000]);
  const before=structuredClone(io.db);
  const parts=[mensal('m1'),{tipo:'devedores',alvo:'d1',centavos:1500,limite:1500},
    {tipo:'lancamentos',alvo:'rifa',centavos:2000,limite:2000}];
  await enviar(0,parts);
  assert.deepEqual((await ver(0)).itens,parts);
  await assert.rejects(enviar(0,undefined,'desfazer'),/ACESSO_NEGADO/);
  assert.equal((await undo(0)).restante,10000);
  assert.ok(Object.values(io.destinos).every(d=>d.usado===0));
  assert.deepEqual(io.db,before);
  const h=(await ver(0)).historico;
  assert.equal(h.length,2);
  assert.equal(h[0].autor,'supremo');
  assert.deepEqual(h[0].antes,h[1].depois);
  assert.equal(h[0].depois.total,0);
});
test('vários Pix, sobra pendente e reversão preservando pagamento posterior',async()=>{
  const {io,enviar,undo,ver}=simular([2000,6000]);
  await enviar(0,[mensal('m1',2000)]);
  await assert.rejects(enviar(1,[mensal('m1',4501)]),/EXCEDE_ITEM/);
  const parcial=await enviar(1,[mensal('m1',4500)]);
  assert.equal(parcial.restante,1500);assert.equal(parcial.situacao,'Parcial');
  await assert.rejects(enviar(1,undefined,'ignorar'),/REVISAR/);
  await undo(0);
  assert.equal(io.destinos.mensalidades_m1.usado,4500);
  assert.equal((await ver(1)).restante,1500);
  await enviar(1,[mensal('m1',1500)]);
  assert.equal(io.destinos.mensalidades_m1.usado,6000);
  await undo(1);
  assert.equal(io.destinos.mensalidades_m1.usado,0);
});
test('doação requer evidência explícita, ignorar exige motivo e preserva o movimento',async()=>{
  const {mov,enviar,undo}=simular();
  const before=structuredClone(mov);
  await assert.rejects(enviar(0,[{tipo:'doacao',centavos:6500}]),/DADOS_INVALIDOS/);
  await assert.rejects(enviar(0,undefined,'ignorar',{motivo:'  '}),/DADOS_INVALIDOS/);
  assert.equal((await enviar(0,undefined,'ignorar')).situacao,'Ignorado');
  await undo(0);
  await enviar(0,[livre('doacao',6500)]);
  assert.deepEqual(mov,before);
});
test('transferência, estorno, despesa e receita permanecem distintos',async()=>{
  const {io,enviar}=simular([-2300,300,-400,100]);
  const original=structuredClone(io.db);
  await assert.rejects(enviar(0,[mensal('m1',2300)]),/DADOS_INVALIDOS/);
  await assert.rejects(enviar(1,[livre('despesa',300)]),/DADOS_INVALIDOS/);
  for(const [i,tipo,centavos] of [[0,'transferencia',2300],[1,'estorno',300],[2,'despesa',400],[3,'receita',100]]){
    await enviar(i,[livre(tipo,centavos)]);
    assert.equal(io.ficha('t_'+i).itens[0].tipo,tipo);
  }
  assert.deepEqual(io.db,original);
});
test('recusa excesso, valor fracionado, destino repetido acima do teto e ID inválido',async()=>{
  const {io,enviar}=simular([13000]);
  for(const n of [0,-1,2.5,Number.MAX_SAFE_INTEGER+1,'65'])await assert.rejects(enviar(0,[mensal('m1',n)]));
  await assert.rejects(enviar(0,[mensal('m1'),mensal('m1')]),/EXCEDE_ITEM/);
  await assert.rejects(enviar(0,[livre('receita',13001)]),/EXCEDE_PIX/);
  await assert.rejects(enviar(0,[livre(['despesa'],100)]),/DADOS_INVALIDOS/);
  await assert.rejects(enviar(0,[mensal('../m1')]),/DADOS_INVALIDOS/);
  await assert.rejects(enviar(0,[mensal('m1')],'confirmar',{autor:'outro'}),/DADOS_INVALIDOS/);
  await assert.rejects(enviar(0,[paga],'confirmar',{motivo:'0'.repeat(11)}),/DADOS_INVALIDOS/);
  assert.deepEqual(io.fichas,{});
  assert.equal(valorOriginal({valor:'65.105'}),0);
  assert.equal(valorOriginal({valor:1.15}),115);
});
test('item pago, isento, alterado ou ausente não aceita nova baixa',async()=>{
  const {io,enviar}=simular();
  for(const status of ['pago','isento']){
    io.db.mensalidades[0].status=status;
    await assert.rejects(enviar(0,[mensal('m1')]),/REVISAR/);
  }
  io.db.mensalidades[0]={id:'m1',valor:60,status:'pendente'};
  await assert.rejects(enviar(0,[mensal('m1')]),/REVISAR/);
  await assert.rejects(enviar(0,[mensal('m99')]),/REVISAR/);
});
test('mudança no extrato leva à revisão e permite liberar valor após remoção do cadastro',async()=>{
  const {io,mov,enviar,undo,ver}=simular();
  mov[0].estado='PENDING';
  await assert.rejects(enviar(0,[paga]),/REVISAR/);
  mov[0].estado='POSTED';
  await enviar(0,[paga]);
  mov[0].estado='REVERSED';
  io.db.lancamentos=[];
  assert.equal((await ver(0)).situacao,'Em análise');
  await undo(0);
  assert.equal(io.destinos.lancamentos_manual.usado,0);
});
test('interrupção antes da gravação não deixa resíduos',async()=>{
  const {io,enviar}=simular();
  io.gravar=()=>{throw Error('interrompido')};
  await assert.rejects(enviar(0,[paga]),/interrompido/);
  assert.deepEqual([io.fichas,io.eventos,io.destinos],[{},{},{}]);
});
