import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {ficticio} from '../../tests/livro-ficticio.mjs';
import {projetar,planoEdicao,jaRecebido,emAberto} from '../../integridade.mjs';
import {executar,visaoFinanceira} from '../../conciliacao.mjs';
import {totalizarGira} from '../../gira.mjs';
import {sugerir} from '../../sugestoes.mjs';

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8').replaceAll('\r','');
function trecho(inicio,fim){
  const a=html.indexOf(inicio),b=html.indexOf(fim,a+1);
  assert.ok(a>=0&&b>a);
  return html.slice(a,b);
}
const instante=Date.parse('2026-05-10T18:00:00Z');
const mov={id:'t_pix',nome:'Participante A',descricao:'Mensalidade',forma:'Pix',
  centavos:6500,sentido:'entrada',estado:'POSTED',instante};
async function parcela(centavos){
  const io=ficticio([mov]);
  io.db.mensalidades.length=1;
  io.db.trabalhadores[0].valorMensalidade=65;
  await executar(io,{id:mov.id,acao:'confirmar',valor:6500,sentido:'entrada',instante,
    versao:0,motivo:'Conferência fictícia',itens:[{tipo:'mensalidades',alvo:'m1',limite:6500,centavos}]},'a',false);
  const base={...io.db,baixasIntegradas:{ref:visaoFinanceira(io.ficha(mov.id))}};
  return {io,base,db:projetar(base)};
}
test('reajuste individual e em massa não muda uma cobrança de 65 com 20 pagos',async()=>{
  const {base,db}=await parcela(2000);
  const campos={tNome:'Participante A',tValor:'80',massaValor:'90'};
  const vazio=()=>{};
  const tela={db,filtroAno:2026,filtroMes:5,exigirPermissao:()=>true,
    document:{getElementById:k=>({value:campos[k]||'',checked:k==='tAtivo'})},
    obterIsencoesMensalidade:()=>[],obterIsencaoAberta:()=>null,trabIsentoNoPeriodo:()=>false,
    periodoParaNum:(m,a)=>a*100+m,salvarDB:()=>true,pgTrabalhadores:vazio,renderTrabs:vazio,
    closeModal:vazio,alert:vazio,notificar:vazio,mesNome:()=> 'Janeiro',uid:()=> 'novo',dataISOValida:()=>true};
  await runInNewContext(trecho('async function salvarTrab(id)','function delTrab(id)')+'\nsalvarTrab("a")',tela);
  assert.equal(db.trabalhadores[0].valorMensalidade,80);
  await runInNewContext(trecho('async function confirmarEditMassa(ids)','function formTrab(t)')+'\nconfirmarEditMassa(["a"])',tela);
  assert.equal(db.trabalhadores[0].valorMensalidade,90);
  const m=db.mensalidades[0];
  assert.equal(m.valor,65);assert.equal(jaRecebido(m),20);assert.equal(emAberto(m),45);
  assert.ok(!Object.keys(planoEdicao(base,db,'a','e')).some(k=>k.includes('mensalidades/')));
});
test('salvarDB envia só a alteração com revisão e relê o estado após conflito',async()=>{
  const {base}=await parcela(2000);
  const contexto={baseFinanceira:base,baseDoModal:null,db:{auditoria:[]},firebaseAuth:{currentUser:{uid:'u'}},
    _salvamentosPendentes:0,_eventosAuditoriaPendentes:[],projetar,planoEdicao,uid:()=> 'ev',
    prepararAuditoriaAntesSalvar:()=>{},atualizarBaseAuditoria:()=>{},notificar:()=>{},
    closeModal:()=>{},navigate:()=>{},paginaAtual:'dashboard',raizRef:'',dbRef:'base',
    get:async()=>({val:()=>base}),update:async(_,p)=>{contexto.patch=p}};
  runInNewContext(trecho('function aplicarBase(bruto)','// Carrega do Firebase')+'\naplicarBase(baseFinanceira)',contexto);
  contexto.db.lancamentos.push({id:'novo',valor:17});
  assert.ok(await contexto.salvarDB());
  assert.deepEqual(Object.keys(contexto.patch).sort(),['auditoria_financeiro/ev','axe_financeiro/_edicao','axe_financeiro/lancamentos/3']);
  contexto.update=async()=>{throw Error('conflito')};
  assert.equal(await contexto.salvarDB(),false);
  assert.equal(contexto.db.lancamentos.some(l=>l.id==='novo'),false);
  assert.equal(emAberto(contexto.db.mensalidades[0]),45);
});
test('descrições e movimentos sem receita ou despesa não vazam para o financeiro',()=>{
  for(const tipo of ['transferencia','estorno']){
    assert.deepEqual(visaoFinanceira({versao:1,itens:[{tipo,centavos:6500,detalhe:'Privado'}],categorias:['Outros']}),{versao:1});
  }
});
test('cartão não soma ao grupo bancário do painel original',()=>{
  const codigo=trecho('function nomeFormaPagamento','function lancamentosAtePeriodoAnterior');
  const grupo=runInNewContext(codigo+'\ngrupoFormaPagamento');
  for(const forma of ['Cartão','Cartao','Crédito','Débito'])assert.equal(grupo(forma),'cartao');
  assert.equal(grupo('PIX'),'bancario');assert.equal(grupo('Dinheiro'),'dinheiro');
});
test('vínculo anterior com lançamento manual protege o recebimento sem novo caixa',()=>{
  const base={mensalidades:[{id:'a',valor:65,status:'pago',lancamentoId:'l'}],
    lancamentos:[{id:'l',status:'confirmado',tipo:'receita',valor:65}],
    baixasIntegradas:{ref:{dia:'2026-05-01',itens:[{tipo:'lancamentos',alvo:'l',centavos:6500,limite:6500}]}}};
  const db=projetar(base);
  assert.ok(db.mensalidades[0]._integrado);
  assert.equal(db.lancamentos.length,1);
  db.mensalidades[0].status='pendente';
  assert.throws(()=>planoEdicao(base,db,'u','e'));
});
test('tela antiga bloqueia nova baixa parcial ou integral e não duplica receita',async()=>{
  for(const valor of [2000,6500]){
    const {base,db}=await parcela(valor);
    const ctx={db,exigirPermissao:()=>true,alert:msg=>assert.match(msg,/bancário/)};
    await runInNewContext(trecho('async function confirmarBaixa(id)','function removerLancamentoDaMensalidade')+'\nconfirmarBaixa("m1")',ctx);
    assert.equal(db.lancamentos.filter(l=>l._virtual).length,1);
    assert.equal(base.mensalidades[0].status,'pendente');
    assert.equal(planoEdicao(base,db,'a','e'),null);
    db.lancamentos.pop();
    assert.throws(()=>planoEdicao(base,db,'a','e'),/REVISAR/);
  }
});
test('exclusão não renumera índices e cobrança emitida não é reajustada',()=>{
  const base={mensalidades:{0:{id:'a',valor:65},9:{id:'b',valor:65}}},db=projetar(base);
  db.mensalidades.shift();
  db.mensalidades.push({id:'c',valor:80});
  const patch=planoEdicao(base,db,'u','e');
  assert.equal(patch['axe_financeiro/mensalidades/0'],null);
  assert.equal(patch['axe_financeiro/mensalidades/10'].valor,80);
  assert.equal(patch['axe_financeiro/mensalidades/9'],undefined);
  db.mensalidades[0].valor=80;
  assert.throws(()=>planoEdicao(base,db,'u','e'));
});
test('competência explícita, conflitante ou ambígua nunca é substituída pela única pendência',async()=>{
  const io=ficticio([mov]);
  const sugerida=async descricao=>sugerir({movimento:{...mov,descricao},restante:6500,situacao:'Pendente',assistido:io.ajuda(mov.id)},
    io.db,itens=>itens.map(i=>({...i,disponivel:6500,limite:6500})));
  for(const texto of ['fevereiro de 2026','fev/2026','02/2026','2026-02']){
    assert.equal((await sugerida('Mensalidade '+texto)).itens[0].alvo,'m2');
  }
  io.db.mensalidades.length=1;
  for(const texto of ['fevereiro de 2026','02/2026','janeiro de 2025','janeiro e março','02/26']){
    assert.deepEqual((await sugerida('Mensalidade '+texto)).itens,[]);
  }
});
test('gira respeita a divisão e separa transferência e estorno de receita',()=>{
  const g={fase:'conferencia',inicio:instante,corte:instante,caixa:0};
  const m={...mov,situacao:'Conciliado',distribuicao:[{categoria:'Mensalidade',centavos:3000},
    {categoria:'Transferencia',centavos:2500},{categoria:'Estorno',centavos:1000}]};
  const calcular=categoria=>totalizarGira(g,{movimentos:[m]},{caixa:0,linhas:[],
    banco:[{id:m.id,categoria,sentido:'entrada',centavos:6500}]});
  assert.throws(()=>calcular('Rifa'));
  const t=calcular('Usar conciliação');
  assert.equal(t.receitas,3000);assert.equal(t.transferencias,2500);assert.equal(t.estornos,1000);
  m.situacao='Parcial';
  assert.throws(()=>calcular('Rifa'));
  assert.equal(calcular('Fora da gira').receitas,0);
});
