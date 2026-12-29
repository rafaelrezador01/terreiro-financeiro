import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sugerir} from '../../sugestoes.mjs';
import {executar} from '../../conciliacao.mjs';
import {ficticio} from '../../tests/livro-ficticio.mjs';

function exemplo(descricao='Mensalidade',centavos=6500,nome='Participante A'){
  const mov={id:'t_1',centavos:Math.abs(centavos),instante:Date.parse('2026-05-02T01:45:00Z'),
    estado:'POSTED',sentido:centavos<0?'saida':'entrada',descricao,nome};
  const io=ficticio([mov]);
  const db=io.db;
  db.mensalidades.length=1;
  const acao=(acao,info={})=>executar(io,{id:mov.id,acao,...info},'operador',false);
  async function analisar(){
    const f=await acao('abrir');
    const anterior=JSON.stringify(io);
    const sugestao=await sugerir(f,db,async itens=>(await acao('saldos',{
      versao:f.versao,vinculo:f.assistido.versao,itens})).saldos);
    assert.equal(JSON.stringify(io),anterior,'A sugestão não pode gravar');
    assert.ok(['Baixa','Média','Alta'].includes(sugestao.nivel));
    assert.ok(sugestao.motivo.trim().length>10);
    assert.ok(!sugestao.motivo.includes('%'));
    return sugestao;
  }
  return {mov,io,db,analisar,acao};
}
test('nome e competência únicos, duas mensalidades e múltiplas opções',async()=>{
  const {db,analisar,mov}=exemplo('Mensalidades',6500,'  PÁRTICIPANTE  a ');
  assert.equal((await analisar()).nivel,'Alta');
  db.mensalidades.push({...db.mensalidades[0],mes:2,id:'m2'});
  assert.equal((await analisar()).itens.length,0);
  mov.centavos=13000;
  const s=await analisar();
  assert.deepEqual(s.itens.map(i=>i.alvo),['m1','m2']);
  assert.equal(s.nivel,'Alta');
  db.mensalidades[1].mes=1;
  assert.equal((await analisar()).nivel,'Baixa');
});
test('pagador desconhecido, homônimos e valor isolado não bastam',async()=>{
  const {db,mov,analisar}=exemplo('Mensalidade',6500,'');
  assert.equal((await analisar()).itens.length,0);
  mov.nome='Participante A';
  db.trabalhadores.push({id:'outro',nome:'Participante A'});
  assert.equal((await analisar()).itens.length,0);
  db.trabalhadores.pop();
  for(const desc of ['Estorno','Mensalidade e rifa','Curso','não pagar mensalidade']){
    mov.descricao=desc;
    assert.equal((await analisar()).itens.length,0);
  }
});
test('isento, inativo, futuro, lançamento já quitado e suspensão da regra',async()=>{
  const {db,io,analisar,mov}=exemplo();
  const pessoa=db.trabalhadores[0];
  pessoa.isencoesMensalidade=[{inicio:'2025-12',fim:'2026-02'}];
  assert.deepEqual((await analisar()).itens,[]);
  pessoa.isencoesMensalidade=[];pessoa.ativo=false;
  assert.deepEqual((await analisar()).itens,[]);
  pessoa.ativo=true;
  db.mensalidades[0].ano=2027;assert.deepEqual((await analisar()).itens,[]);
  db.mensalidades[0].ano=2026;
  io.regras.mensalidades=false;assert.deepEqual((await analisar()).itens,[]);
  io.regras.mensalidades=true;
  io.destinos.mensalidades_m1={usado:6500,limite:6500,sentido:'entrada'};
  assert.deepEqual((await analisar()).itens,[]);
  delete io.destinos.mensalidades_m1;
  for(const estado of ['PENDING','REVERSED']){
    mov.estado=estado;assert.deepEqual((await analisar()).itens,[]);
  }
  mov.estado='POSTED';io.regras.ativa=false;
  assert.deepEqual((await analisar()).itens,[]);
});
test('considera o saldo de outros Pix e não sugere distribuir excedente',async()=>{
  const {io,analisar,mov}=exemplo();
  io.destinos.mensalidades_m1={usado:4500,limite:6500,sentido:'entrada'};
  const s=await analisar();
  assert.equal(s.itens[0].centavos,2000);assert.equal(s.nivel,'Média');
  mov.centavos=1500;assert.equal((await analisar()).itens[0].centavos,1500);
});
test('associação de terceiro é auditada e removível, sem confirmação implícita',async()=>{
  const {analisar,acao,io}=exemplo('Mensalidade',6500,'Familiar');
  const p={alvo:'a',motivo:'Comprovante conferido',vinculo:0,versao:0};
  assert.equal((await analisar()).itens.length,0);
  await acao('associar',p);
  assert.equal((await analisar()).nivel,'Média');
  await assert.rejects(acao('associar',p),/REVISAR/);
  await acao('associar',{...p,alvo:'',vinculo:1});
  assert.equal(io.pagadores.t_1.length,2);
  assert.equal((await analisar()).itens.length,0);
  assert.deepEqual(io.eventos,{});
});
test('cantina exige a dívida e a gira no mesmo dia de São Paulo',async()=>{
  const {db,analisar}=exemplo('Cantina',1500);
  const data='2026-05-01';
  Object.assign(db.devedores[0],{dataDivida:data,cantinaId:'v1'});
  db.cantina=[{id:'v1',tipo:'entrada',data}];
  assert.equal((await analisar()).itens.length,0);
  db.cantina[0].dataGira=data;
  assert.equal((await analisar()).itens[0].alvo,'d1');
  db.cantina[0].dataGira='2026-05-02';
  assert.equal((await analisar()).itens.length,0);
});
test('rifa requer reserva, lançamento individual e uma única opção ativa',async()=>{
  const {db,analisar}=exemplo('Rifa',2000);
  const rifa={ativa:true,lancamentoArrId:'rifa',reservas:[]};
  db.rifas=[rifa];
  assert.deepEqual((await analisar()).itens,[]);
  rifa.reservas.push({trabalhadorId:'a',valor:20,status:'reservado'});
  assert.equal((await analisar()).itens[0].alvo,'rifa');
  rifa.ativa=false;assert.deepEqual((await analisar()).itens,[]);
  rifa.ativa=true;
  db.lancamentos.push({...db.lancamentos[0],id:'segunda'});
  db.rifas.push({...rifa,lancamentoArrId:'segunda'});
  assert.deepEqual((await analisar()).itens,[]);
});
test('doação exige intenção explícita e identidade, sem dedução pela categoria',async()=>{
  const {mov,analisar}=exemplo('Doação',5000,'');
  assert.equal((await analisar()).itens.length,0);
  mov.nome='Participante A';
  assert.equal((await analisar()).itens[0].tipo,'doacao');
  mov.descricao='Não é doação';assert.deepEqual((await analisar()).itens,[]);
  mov.descricao='Pix';mov.categoria='Doação';
  assert.ok(!(await analisar()).itens.some(i=>i.tipo==='doacao'));
});
test('prefere o lançamento já pago e recusa conflito de finalidade',async()=>{
  const {mov,db,analisar}=exemplo();
  Object.assign(db.mensalidades[0],{lancamentoId:'manual',status:'pago'});
  db.lancamentos[1].data='2026-05-01';
  assert.equal((await analisar()).itens[0].alvo,'manual');
  mov.descricao='Doação';assert.deepEqual((await analisar()).itens,[]);
});
test('fornecedor recorrente, conflito e vínculo da despesa já lançada',async()=>{
  const {db,analisar}=exemplo('Débito',-7800,'Oficina de exemplo');
  for(const mes of ['03','04'])db.lancamentos.push({id:'x'+mes,tipo:'despesa',descricao:'Oficina de exemplo',
    valor:77,status:'confirmado',data:'2026-'+mes+'-01',categoria:'Material'});
  const s=await analisar();assert.match(s.motivo,/2 meses/);assert.equal(s.nivel,'Média');
  db.lancamentos.at(-1).categoria='Outros';
  assert.deepEqual((await analisar()).itens,[]);
  Object.assign(db.lancamentos.at(-1),{data:'2026-05-01',valor:78});
  assert.equal((await analisar()).itens[0].tipo,'lancamentos');
});
test('somente confirmar grava e não permite repetir uma sugestão',async()=>{
  const {mov,analisar,acao,io}=exemplo();
  const {itens}=await analisar();
  const p={versao:0,valor:mov.centavos,sentido:mov.sentido,instante:mov.instante,itens,motivo:'Exemplo revisado'};
  assert.deepEqual(io.fichas,{});
  await acao('confirmar',p);
  assert.equal(io.ficha(mov.id).total,6500);
  await assert.rejects(acao('confirmar',p),/REVISAR/);
  assert.equal((await analisar()).itens.length,0);
});
