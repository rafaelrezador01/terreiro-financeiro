import {agendar} from '../src/sincronizacao.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planejar,reservarCiclo,concluirCiclo,alertas} from '../../agenda.mjs';
import {operarGira,totalizarGira} from '../../gira.mjs';

const inicio=Date.parse('2026-08-07T00:00:00-03:00');
const min=60000;
const cfg={ativa:true,normal:60,gira:10,hora:5,limite:48};
function diaSimulado(ativa){
  let e,conferencias=0;
  for(let n=0;n<1440;n+=10){
    const agora=inicio+n*min;
    const plano=planejar(cfg,e,ativa(n)?'aberta':'fechada',agora);
    if(!plano.executar)continue;
    if(plano.diaria)conferencias++;
    e=concluirCiclo(reservarCiclo(plano,e,agora,'ciclo-'+n),null,agora);
    assert.equal(!!planejar(cfg,e,'aberta',agora).executar,false);
  }
  return [e.usadas,conferencias];
}
test('144 disparos locais por dia, ciclos combinados com a conferência e teto de 48',()=>{
  assert.deepEqual(diaSimulado(()=>false),[24,1]);
  assert.deepEqual(diaSimulado(n=>n>=18*60&&n<22*60),[44,1]);
  assert.deepEqual(diaSimulado(()=>true),[48,1]);
});
test('agenda desligada ou fora da faixa não dispara e orçamento vira em São Paulo',()=>{
  for(const c of [null,{...cfg,ativa:false},{...cfg,gira:1},{...cfg,limite:999},{...cfg,hora:25}]){
    assert.ok(planejar(c,null,'aberta',inicio).pausa);
  }
  const e={dia:'2026-08-07',usadas:48,ultima:inicio};
  assert.ok(planejar(cfg,e,'aberta',inicio+1439*min).pausa);
  assert.equal(planejar(cfg,e,'aberta',inicio+1440*min).usadas,0);
});
test('configuração mais espaçada, falhas sucessivas e consentimento expirado',()=>{
  const p=planejar(cfg,null,'aberta',inicio);
  const r=reservarCiclo(p,null,inicio,'reserva');
  assert.equal(planejar({...cfg,gira:20},r,'aberta',inicio+min).proxima,inicio+20*min);
  const falha=concluirCiclo(r,'MCP_LIMITE',inicio);
  assert.equal(planejar(cfg,falha,'aberta',inicio+min).proxima,inicio+60*min);
  const erro=concluirCiclo(falha,'MCP_REDE',inicio+60*min);
  assert.equal(erro.aguardar,inicio+80*min);
  for(const status of ['MCP_REAUTORIZAR','MCP_AUTORIZACAO','MCP_ESCOPO']){
    const travado=concluirCiclo(r,status,inicio);
    assert.ok(planejar(cfg,travado,'aberta',inicio+10*86400000).pausa);
  }
});
test('alertas indicam falha, dados incompletos, atrasos e pendências sem nomes ou valores',()=>{
  const a=alertas({agenda:{pausa:'Limite diário atingido'},historico:[{estado:'erro'}],limitado:true,
    posicao:{provedor:inicio},movimentos:[{situacao:'Parcial',nome:'Privado'},{estado:'POSTED',situacao:'Pendente'}]},inicio+120*min);
  assert.equal(a.length,6);
  assert.ok(!a.join(' ').includes('Privado'));
});

const g={fase:'conferencia',inicio,caixa:10000,bancoInicial:54000,corte:inicio+120*min};
const pix={id:'t_a',estado:'POSTED',instante:inicio+10*min,forma:'PIX',sentido:'entrada',centavos:2500};
const dados={posicao:{lote:'um',provedor:g.corte,sucesso:g.corte,centavos:56500},from:'2026-08-01',historico:[{estado:'ok'}],movimentos:[
  {...pix,id:'t_antes',instante:inicio-1},pix,{...pix,id:'t_depois',instante:g.corte+1}
]};
const selecionar={id:'t_a',categoria:'Rifa',sentido:'entrada',centavos:2500};
const p={banco:[selecionar],linhas:[],caixa:10000};
test('o horário sozinho nunca inclui o Pix e o extrato não é modificado',()=>{
  const copia=structuredClone(dados);
  const t=totalizarGira(g,dados,{...p,banco:[]});
  assert.equal(t.naoIdentificados.entrada,2500);assert.equal(t.receitas,0);assert.ok(t.provisorio);
  const fora=totalizarGira(g,dados,{...p,banco:[{...selecionar,categoria:'Fora da gira'}]});
  assert.equal(fora.receitas,0);assert.equal(fora.naoIdentificados.quantidade,0);
  assert.deepEqual(copia,dados);
});
test('fechamento por categoria e forma separa caixa, despesas, transferência e recebíveis',()=>{
  const linhas=[
    {forma:'Dinheiro',categoria:'Cantina',centavos:1500,sentido:'entrada'},
    {forma:'Dinheiro',categoria:'Material',centavos:500,sentido:'saida'},
    {forma:'Dinheiro',categoria:'Transferência',centavos:100,sentido:'saida'},
    {forma:'Cartão a receber',categoria:'Cantina',centavos:800,sentido:'entrada'}
  ];
  const t=totalizarGira(g,dados,{...p,linhas,caixa:10900});
  assert.equal(t.provisorio,false);assert.equal(t.receitas,4000);assert.equal(t.despesas,500);
  assert.equal(t.recebiveis,800);assert.equal(t.transferencias,-100);
  assert.equal(t.caixa.esperado,10900);assert.equal(t.caixa.diferenca,0);
  assert.equal(t.formas.Pix.entrada,2500);assert.equal(t.categorias.Cantina.entrada,1500);
  assert.equal(t.bancoFinal,56500);
});
test('sem extrato, com consulta antiga, pendente, falha ou divergência nunca fecha como conferido',()=>{
  for(const mod of [{posicao:null},{posicao:{...dados.posicao,provedor:g.corte-1}},
    {limitado:true},{historico:[{estado:'erro'}]},{from:'2026-08-08'},
    {movimentos:[pix,{...pix,id:'t_pendente',estado:'PENDING'}]}]){
    assert.equal(totalizarGira(g,{...dados,...mod},p).provisorio,true);
  }
  const t=totalizarGira(g,dados,{...p,caixa:9999});
  assert.equal(t.caixa.diferenca,-1);assert.equal(t.provisorio,true);
});
test('rejeita valor alterado, repetido, fora do período ou fracionado',()=>{
  for(const mod of [{caixa:-1},{caixa:0.1},{banco:[selecionar,selecionar]},
    {banco:[{...selecionar,centavos:1}]},{banco:[{...selecionar,id:'t_antes'}]},
    {linhas:[{forma:'Pix',categoria:'Rifa',centavos:2500,sentido:'entrada'}]}])
    assert.throws(()=>totalizarGira(g,dados,{...p,...mod}));
});
test('abertura sem extrato e conferência mantêm responsável e não aceitam versão antiga',async()=>{
  let atual;
  const io={atual:()=>atual,extrato:()=>({...dados,posicao:null}),salvarGira:g=>{atual=g}};
  const abrir={acao:'abrir',versao:0,caixa:0,lote:'',evento:'Teste',rifas:'Exemplo',pendencias:'Caixa'};
  await operarGira(io,abrir,'operador',inicio);
  await assert.rejects(operarGira(io,abrir,'outro',inicio),/REVISAR/);
  await operarGira(io,{acao:'cortar',versao:1},'conferente',g.corte);
  await operarGira(io,{acao:'fechar',versao:2,caixa:0,lote:'',banco:[],linhas:[]},'responsavel',g.corte+min);
  assert.equal(atual.abertaPor,'operador');assert.equal(atual.fechadaPor,'responsavel');
  assert.ok(atual.resumo.provisorio);
});

test('agenda ignora disparo vencido, prévia e chaves desligadas antes de autenticar',async()=>{
  const env={PICPAY_ATIVO:'true',AGENDA_ATIVA:'true',SONDA_ATIVA:'true',EXTRATO_ATIVO:'true'};
  const evento={scheduledTime:Date.now()};
  const recusar=()=>assert.fail('Sessão indevida');
  await agendar({scheduledTime:Date.now()-90000},env,recusar);
  for(const chave of Object.keys(env))await agendar(evento,{...env,[chave]:'false'},recusar);
  await agendar(evento,{...env,PICPAY_PAINEL_ATIVO:'true'},recusar);
  await agendar(evento,{...env,PICPAY_LEITURA:{}},recusar);
  await assert.rejects(agendar(evento,env,recusar),/CONFIGURACAO/);
});
