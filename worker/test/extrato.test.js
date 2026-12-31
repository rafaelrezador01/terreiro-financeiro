import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {importar,intervalo} from '../src/extrato.js';
import {simular} from './banco-ficticio.js';
const env={MCP_ACCOUNT_ID:randomUUID(),MCP_ITEM_ID:randomUUID(),MCP_TOKEN:randomUUID()};
const now=Date.parse('2026-03-01T02:59:59Z');
const mock=()=>simular(env.MCP_ITEM_ID,env.MCP_ACCOUNT_ID,now);
const run=m=>importar(env,(url,init)=>m.fetch(new Request(url,init)),async()=>{},now);
test('30 dias inclusive em São Paulo, com troca de dia às 03 UTC',()=>{
  assert.equal(intervalo(now).from,'2026-01-30');
  assert.equal(intervalo(now).to,'2026-02-28');
  assert.equal(intervalo(now+1000).to,'2026-03-01');
});
test('paginação e dois Pix legítimos com o mesmo valor',async()=>{
  const m=mock();
  const base=m.rows[0];
  m.rows.push(...Array.from({length:98},(_,i)=>({...base,id:'r'+i})));
  const {posicao,rows}=await run(m);
  assert.deepEqual(m.pages,[1,2]);
  assert.equal(rows.size,101);
  assert.equal(posicao.centavos,21745);
  assert.equal(rows.get('t_saida').centavos,1235);
  assert.equal(rows.get('t_saida').sentido,'saida');
  assert.equal(rows.get('t_pix02').centavos,6500);
  m.rows.push(base);
  await assert.rejects(run(m),/PAGINA_INCOMPLETA/);
});
test('lotes fora de escopo, sem ID ou incompletos não são aceitos',async()=>{
  for(const patch of [{id:''},{id:'../x'},{amount:1.1},{amount:'0.019'},{account_id:randomUUID()},
    {item_id:randomUUID()},{date:'2026-01-30T02:59:59Z'},{currencyCode:'USD'},{status:'UNKNOWN'}]){
    const m=mock();Object.assign(m.rows[0],patch);await assert.rejects(run(m));
  }
  for(const patch of [{rows:[]},{total:9},{total:501},{status:'OUTDATED'}]){
    await assert.rejects(run(Object.assign(mock(),patch)));
  }
  const m=mock();m.rows.push({...m.rows[0],amount:'25.00'});
  await assert.rejects(run(m),/ID_CONFLITANTE/);
});
test('não persiste campos livres da resposta nem CPF',async()=>{
  const m=mock();
  m.rows[0].documento='ignorar';m.rows[0].description='documento '+ '0'.repeat(11);
  const row=(await run(m)).rows.get('t_pix01');
  assert.equal(row.documento,undefined);
  assert.equal(row.descricao,'documento …');
  assert.equal(JSON.stringify(row).includes('NÃO EXPORTAR'),false);
  assert.equal(row.forma,'PIX');
  assert.equal(row.nome,'');
});
test('o saldo corrente não é somado ao aplicado, bloqueado ou fechamento',async()=>{
  const m=mock();
  m.snapshot.blockedBalance='9.80';
  m.pageAccount.balance='888.00';
  const {posicao}=await run(m);
  assert.equal(posicao.centavos,21745);
  assert.equal(posicao.aplicadoCentavos,21745);
  assert.equal(posicao.bloqueadoCentavos,980);
  assert.equal(posicao.provedor,Date.parse(m.snapshot.updateDateTime));
  delete m.snapshot.blockedBalance;
  delete m.snapshot.automaticallyInvestedBalance;
  m.balance='-1.02';
  const negative=(await run(m)).posicao;
  assert.equal(negative.centavos,-102);
  assert.ok(!('aplicadoCentavos' in negative)&&!('bloqueadoCentavos' in negative));
});
test('valida conta no cabeçalho e rejeita erros parciais e incidentes',async()=>{
  for(const patch of [{pageAccount:null},{pageAccount:{id:randomUUID()}},{balanceAccount:randomUUID()},
    {pageAccount:{...mock().pageAccount,type:'CREDIT'}},{pageAccount:{...mock().pageAccount,id:randomUUID()}},
    {pageAccount:{...mock().pageAccount,bank:'Outra'}},
    {errors:[{}]},{incident:true},{totalPages:4}]){
    await assert.rejects(run(Object.assign(mock(),patch)));
  }
  const m=mock();m.pageAccount=env.MCP_ACCOUNT_ID;
  await assert.rejects(run(m),/MCP_ESCOPO/);
});
test('o tipo deve concordar com o sinal do valor',async()=>{
  for(const [type,amount] of [['DEBIT','1.00'],['CREDIT','-1.00'],['DEBIT','0.00'],['OUTRO','22.00']]){
    const m=mock();Object.assign(m.rows[0],{type,amount});
    await assert.rejects(run(m),/SENTIDO_INVALIDO/);
  }
});
test('data UTC original preservada mesmo quando o dia local é anterior',async()=>{
  const m=mock();m.rows[0].date='2026-03-01T01:20:00.000Z';
  const row=(await run(m)).rows.get('t_pix01');
  assert.equal(row.original,m.rows[0].date);
  assert.equal(intervalo(row.instante).to,'2026-02-28');
});

test('lote rejeita emissão parcial, cartão ou incidente na segunda página',async()=>{
  for(const alterar of [
    res=>res.complete=false,
    res=>res.provider_incident={degraded:true},
    res=>res.results[0].creditCardMetadata={},
    res=>res.results[0].scheduled=true,
    res=>res.account.type='CREDIT'
  ]){
    const m=mock();
    m.rows=Array.from({length:101},(_,i)=>({...m.rows[0],id:'pix'+i}));
    const enviar=async(url,init)=>{
      const envelope=await (await m.fetch(new Request(url,init))).json();
      if(envelope.result.page===2)alterar(envelope.result);
      return Response.json(envelope);
    };
    await assert.rejects(importar(env,enviar,async()=>{},now),/MCP_(AVISO|ESCOPO)/);
    assert.deepEqual(m.pages,[1,2]);
  }
});
