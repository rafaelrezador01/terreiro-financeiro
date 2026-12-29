// Gera uma prévia sem Firebase, Worker ou recursos externos.
const fs=require('node:fs');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const output=process.argv[2];
if(!output)throw Error('Informe o destino HTML fora do repositório.');
const style=read('picpay.css');
const moduleText=['worker/src/errors.js','conciliacao.mjs','tests/livro-ficticio.mjs','picpay.js']
  .map(file=>read(file).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
function sample(){
  const now=Date.now(),ago=mins=>now-mins*60000;
  const labels=[
    ['Contribuição A','Mensalidade',6500,'Pix','POSTED'],
    ['Mercado de exemplo','Materiais',-12745,'Débito','POSTED'],
    ['Contribuição B','Rifa',2000,'Pix','POSTED'],
    ['Contribuição C','Cantina',1500,'Pix','PENDING'],
    ['Contribuição D','Mensalidade',6500,'Pix','POSTED'],
    ['Papelaria de exemplo','Impressos',-3200,'Pix','REVERSED']
  ];
  const movimentos=Array.from({length:26},(_,i)=>{
    const [nome,categoria,valor,forma,estado]=i===0?['Contribuição A','Divisão em três',10000,'Pix','POSTED']:
      i===4?['Familiar de exemplo','Duas competências',13000,'Pix','POSTED']:labels[i%labels.length];
    return {id:'t_'+(i+1),instante:ago(105+i*1350),nome,categoria,centavos:Math.abs(valor),forma,estado,
      sentido:valor>0?'entrada':'saida',descricao:'Movimento fictício '+(i+1)};
  });
  const base=day.format(now);
  const data={movimentos,to:base,from:new Date(Date.parse(base)-29*86400000).toISOString().slice(0,10),
    posicao:{centavos:182455,aplicadoCentavos:182455,bloqueadoCentavos:0,instante:ago(30),provedor:ago(30),sucesso:ago(24)},
    historico:[24,185,290].map((v,i)=>({instante:ago(v),estado:i===1?'erro':'ok',quantidade:26}))};
  const io=ficticio(movimentos);
  async function local(path,payload){
    if(path==='conciliacao')return executar(io,payload,'Supremo fictício',true);
    if(path==='atualizar-extrato'){
      await new Promise(r=>setTimeout(r,350));
      data.posicao.sucesso=Date.now();
      data.historico.unshift({instante:Date.now(),estado:'ok',quantidade:26});
      data.historico.length=Math.min(data.historico.length,10);
    }
    return {...data,movimentos:movimentos.map(m=>({...m,...resumo(m,io.ficha(m.id))}))};
  }
  montar(document.querySelector('main'),local,new AbortController().signal,true,()=>io.db);
}
fs.writeFileSync(output,`<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>TULUCA · Conciliação manual</title>
<style>body{margin:0;background:#f4f1eb;font-family:Inter,system-ui,sans-serif}header{background:#204e3b;color:white;padding:16px 5%;display:flex;justify-content:space-between;gap:12px;align-items:center}header b{letter-spacing:2px}header span{font-size:13px;text-align:right}main{padding:clamp(12px,4vw,44px)}${style}</style></head>
<body><header><b>TULUCA</b><span>Prévia offline · Sem conexão bancária</span></header><main></main>
<script>${moduleText}\n(${sample.toString()})();</script></body></html>`);
