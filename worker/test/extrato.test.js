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
test('paginação, dois Pix legítimos e sobreposição do mesmo ID',async()=>{
  const m=mock();
  const base=m.rows[0];
  m.rows.push(...Array.from({length:98},(_,i)=>({...base,id:'r'+i})),base);
  const {posicao,rows}=await run(m);
  assert.deepEqual(m.pages,[1,2]);
  assert.equal(rows.size,101);
  assert.equal(posicao.centavos,21745);
  assert.equal(rows.get('t_saida').centavos,1235);
  assert.equal(rows.get('t_saida').sentido,'saida');
  assert.equal(rows.get('t_pix02').centavos,6500);
});
test('lotes fora de escopo, sem ID ou incompletos não são aceitos',async()=>{
  for(const patch of [{id:''},{id:'../x'},{amount:1.1},{amount:'0.019'},{account_id:randomUUID()},
    {item_id:randomUUID()},{date:'2026-01-30T02:59:59Z'},{currency:'USD'},{status:'UNKNOWN'}]){
    const m=mock();Object.assign(m.rows[0],patch);await assert.rejects(run(m));
  }
  for(const patch of [{rows:[]},{total:9},{total:501},{institution:'outro'},{status:'OUTDATED'}]){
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
});
