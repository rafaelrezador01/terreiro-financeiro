// Ensaio offline. Não possui caminho de implantação, rede bancária ou credenciais reais.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {importar} from '../worker/src/extrato.js';
import {simular} from '../worker/test/banco-ficticio.js';
const raiz=new URL('../',import.meta.url);
const ler=nome=>readFileSync(new URL(nome,raiz),'utf8');
const json=nome=>JSON.parse(ler(nome));
const html=ler('index.html');
const modulo=html.split('<script type="module">')[1]?.split('</script>')[0];
assert.ok(modulo);
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:modulo}).status,0,'Sintaxe do módulo da página');
assert.match(modulo,/const configPicPay = Object.freeze\(\{ ativa: true, origemWorker: 'https:\/\/tuluca-picpay-manual\.rafaelrezador1040\.workers\.dev' \}\)/);
const visitados=new Set();
function ativos(codigo,url){
  for(const [,rel] of codigo.matchAll(/(?:from\s*|import\s*\(\s*|href\s*=\s*)['"](\.\.?\/[^'"]+)['"]/g)){
    const caminho=new URL(rel,url);
    assert.ok(caminho.href.startsWith(raiz.href));
    if(visitados.has(caminho.href))continue;
    visitados.add(caminho.href);
    assert.ok(existsSync(caminho),'Arquivo ausente '+rel);
    if(/\.m?js$/.test(rel))ativos(readFileSync(caminho,'utf8'),caminho);
  }
}
ativos(modulo,new URL('index.html',raiz));
for(const nome of ['integridade.mjs','picpay.js','picpay.css','gira.mjs','worker/src/errors.js']){
  assert.ok(visitados.has(new URL(nome,raiz).href),'Dependência ausente '+nome);
}
const emu=json('firebase.emulator.json');
assert.equal(emu.database.rules,'database.rules.json');
for(const [nome,porta] of [['auth',19199],['database',19104]]){
  assert.deepEqual(emu.emulators[nome],{host:'127.0.0.1',port:porta});
}
const regras=json('database.rules.json').rules;
assert.equal(regras['.read'],false);
assert.equal(regras['.write'],false);
assert.ok(regras.axe_financeiro._edicao['.validate']);
for(const grupo of ['lancamentos','mensalidades','devedores','trabalhadores']){
  assert.ok(regras.axe_financeiro[grupo]['.indexOn'].includes('id'));
}
const cfg=json('worker/wrangler.jsonc');
for(const k of ['PICPAY_ATIVO','SONDA_ATIVA','EXTRATO_ATIVO','CONCILIACAO_ATIVA','GIRA_ATIVA','AGENDA_ATIVA']){
  assert.equal(cfg.vars[k],'false','Verificar chave '+k);
}
assert.equal(Object.keys(cfg.vars).length,6);
assert.equal(cfg.workers_dev,false);
assert.equal(cfg.preview_urls,false);
for(const k of ['route','routes','triggers'])assert.equal(cfg[k],undefined);
const perfil=cfg.env.operacao;
assert.equal(perfil.workers_dev,false);
assert.equal(perfil.preview_urls,false);
assert.equal(perfil.observability.enabled,false);
assert.equal(perfil.logpush,false);
assert.deepEqual(perfil.vars,cfg.vars);
assert.deepEqual(perfil.triggers.crons,[]);
assert.deepEqual(perfil.services,[{binding:'PICPAY_IMPORTACAO',
  service:json('worker/wrangler.development.jsonc').name,entrypoint:'Importacao'}]);
const variaveis=ler('worker/.dev.vars.example').trimEnd().split(/\r?\n/);
assert.ok(variaveis.every(l=>/^[A-Z_]+=$/.test(l)),'O exemplo deve permanecer vazio');
assert.deepEqual(variaveis.map(l=>l.slice(0,-1)).sort(),
  ['FIREBASE_WEB_API_KEY','SYNC_EMAIL','SYNC_PASSWORD','SYNC_UID','CONC_UID','CONC_EMAIL','CONC_PASSWORD',
   'CONTA_INTERNA','PICPAY_VINCULO'].sort());
const pacote=ler('worker/dist/index.js');
assert.match(pacote,/scheduled\(/);
assert.match(pacote,/PICPAY_IMPORTACAO/);
assert.doesNotMatch(pacote,/CONTRATO_PENDENTE|\.FAKE\.fetch|demo-tuluca|127\.0\.0\.1:191|api\.mcp\.ai/);
assert.equal(json('worker/wrangler.development.jsonc').vars.IMPORTACAO_ATIVA,'false');
console.log('Ensaio local · dependências web',visitados.size,'· Worker em bytes',Buffer.byteLength(pacote),'· gzip',gzipSync(pacote).length);
const instante=Date.parse('2026-03-20T15:00:00Z');
for(const n of [30,100,500]){
  const env={MCP_ITEM_ID:randomUUID(),MCP_ACCOUNT_ID:randomUUID(),MCP_TOKEN:randomUUID()};
  const exemplo=simular(env.MCP_ITEM_ID,env.MCP_ACCOUNT_ID,instante);
  exemplo.rows=Array.from({length:n},(_,i)=>({...exemplo.rows[0],id:'ficticio_'+i}));
  let chamadas=0;
  const resultado=await importar(env,(url,init)=>{
    chamadas++;
    return exemplo.fetch(new Request(url,init));
  },async()=>{},instante);
  assert.equal(resultado.rows.size,n);
  assert.equal(chamadas,1+Math.ceil(n/100));
  const bytes=Buffer.byteLength(JSON.stringify(Object.fromEntries(resultado.rows)));
  console.log(n,'movimentos · chamadas simuladas',chamadas,'· bytes JSON dos movimentos',bytes,
    '· MB em 3000 leituras integrais',Math.round(bytes*3000/1e5)/10);
}
console.log('Simulação concluída. Publicação BLOQUEADA. Ativação e cotas externas pendentes.');
if(process.argv.includes('--exigir-publicacao'))process.exitCode=2;
