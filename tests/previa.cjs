// Gera uma prévia sem Firebase, Worker ou recursos externos.
const fs=require('node:fs');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const output=process.argv[2];
if(!output)throw Error('Informe o destino HTML fora do repositório.');
const style=read('picpay.css');
const moduleText=['worker/src/errors.js','conciliacao.mjs','integridade.mjs','sugestoes.mjs','agenda.mjs','gira.mjs','painel-gira.mjs','tests/livro-ficticio.mjs','picpay.js']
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
    const exemplos={
      0:['Participante B','Mensalidades',13000,'Pix','POSTED'],
      2:['Participante R','Rifa',2000,'Pix','POSTED'],
      4:['Familiar de exemplo','Mensalidades',13000,'Pix','POSTED'],
      6:['Contribuição A','Divisão em três',10000,'Pix','POSTED'],
      7:['Participante A','Cantina',1500,'Pix','POSTED'],
      8:['Participante C','Doação',5000,'Pix','POSTED'],
      10:['','Sem identificação',6500,'Pix','POSTED'],
      12:['Participante A','Mensalidade',6500,'Pix','POSTED'],
      14:['Oficina de exemplo','Manutenção',-7800,'Pix','POSTED']
    };
    const [nome,categoria,valor,forma,estado]=exemplos[i]||labels[i%labels.length];
    return {id:'t_'+(i+1),instante:ago(105+i*1350),nome,categoria,centavos:Math.abs(valor),forma,estado,
      sentido:valor>0?'entrada':'saida',descricao:i===10?'Pix sem identificação':
        exemplos[i]?categoria:'Movimento fictício '+(i+1)};
  });
  const base=day.format(now);
  const data={movimentos,to:base,from:new Date(Date.parse(base)-29*86400000).toISOString().slice(0,10),
    posicao:{centavos:182455,aplicadoCentavos:182455,bloqueadoCentavos:0,instante:ago(30),provedor:ago(30),sucesso:ago(24)},
    historico:[24,185,290].map((v,i)=>({instante:ago(v),estado:i===1?'erro':'ok',quantidade:26}))};
  const io=ficticio(movimentos);
  const db=io.db;
  for(const id of ['b','c','r'])db.trabalhadores.push({id,nome:'Participante '+id.toUpperCase()});
  for(const id of ['b','c'])for(const n of [2,1]){
    const data=new Date(Date.UTC(Number(base.slice(0,4)),Number(base.slice(5,7))-1-n,1));
    db.mensalidades.push({id:id+n,trabalhadorId:id,mes:data.getUTCMonth()+1,ano:data.getUTCFullYear(),valor:65,status:'pendente'});
  }
  const dataGira=day.format(movimentos[7].instante);
  Object.assign(db.devedores[0],{dataDivida:dataGira,cantinaId:'v1'});
  db.cantina=[{id:'v1',tipo:'entrada',data:dataGira,dataGira}];
  db.rifas=[{id:'sorteio',ativa:true,lancamentoArrId:'rifa',reservas:[{trabalhadorId:'r',valor:20,status:'reservado'}]}];
  db.lancamentos.find(l=>l.id==='saida').data=day.format(movimentos[1].instante);
  for(const n of [55,85])db.lancamentos.push({id:'oficina'+n,descricao:'Oficina de exemplo',status:'confirmado',
    data:day.format(ago(n*1440)),valor:75,tipo:'despesa',categoria:'Manutencao'});
  let gira=null,ajuste=0;
  const fechamentos=[];
  data.posicao.lote='inicio';
  const config={ativa:true,normal:60,gira:10,hora:5,limite:48};
  const estado={dia:day.format(now),usadas:1,ultima:now,conferencia:day.format(now)};
  const financeiro=document.querySelector('#financeiro');
  function visualizar(){
    const baixasIntegradas=Object.fromEntries(Object.values(io.fichas).map(f=>[f.referencia,visaoFinanceira(f)]));
    const vista=projetar({...db,baixasIntegradas});
    const moeda=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const pendente=itens=>moeda(itens.reduce((s,r)=>s+emAberto(r),0));
    financeiro.textContent='Em aberto · Mensalidades '+pendente(vista.mensalidades)+' · Dívidas '+pendente(vista.devedores)+
      ' · Novos lançamentos por conciliação '+vista.lancamentos.filter(l=>l._virtual).length;
    return {...data,revisao:String(Object.values(io.fichas).reduce((s,f)=>s+f.versao,0)),
      movimentos:movimentos.map(m=>({...m,...resumo(m,io.ficha(m.id))}))};
  }
  const sala={
    atual:()=>gira,extrato:visualizar,
    salvarGira:g=>{
      if(g.versao!==(gira?.versao||0)+1)throw Error('REVISAR');
      gira=g;
      if(g.fase==='fechada')fechamentos.unshift(g);
      if(g.fase==='conferencia'){
        for(const [n,centavos] of [2500,6000].entries()){
          const id='t_simulado_'+g.versao+'_'+n;
          movimentos.unshift({id,instante:g.corte,descricao:'Pix fictício '+(n+1),nome:'',forma:'Pix',estado:'POSTED',
            sentido:'entrada',categoria:'',centavos});
          ajuste+=centavos;
        }
      }
    }
  };
  async function local(path,payload){
    if(path==='gira')return operarGira(sala,payload,'Supremo fictício');
    if(path==='conciliacao')return executar(io,payload,'Supremo fictício',true);
    if(path==='atualizar-extrato'){
      await new Promise(r=>setTimeout(r,350));
      const atual=Date.now();
      data.posicao.centavos+=ajuste;ajuste=0;
      Object.assign(data.posicao,{sucesso:atual,instante:atual,provedor:atual,lote:'local_'+atual,aplicadoCentavos:data.posicao.centavos});
      data.historico.unshift({instante:atual,estado:'ok',quantidade:movimentos.length});
      data.historico.length=Math.min(data.historico.length,10);
    }
    const agenda={...planejar(config,estado,gira?.fase,Date.now()),limite:config.limite};
    return {...visualizar(),gira,agenda,fechamentos:fechamentos.slice(0,3)};
  }
  montar(document.querySelector('main'),local,new AbortController().signal,true,()=>io.db);
}
fs.writeFileSync(output,`<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>TULUCA · Modo Gira</title>
<style>body{margin:0;background:#f4f1eb;font-family:Inter,system-ui,sans-serif}header{background:#204e3b;color:white;padding:16px 5%;display:flex;justify-content:space-between;gap:12px;align-items:center}header b{letter-spacing:2px}header span{font-size:13px;text-align:right}main{padding:clamp(12px,4vw,44px)}${style}</style></head>
<body><header><b>TULUCA</b><span>Prévia offline · Dados fictícios</span></header>
<aside style="max-width:1180px;margin:22px auto 0;padding:0 18px;color:#215c46;font-size:15px">Experimente <b>Abrir uma gira</b> com R$ 100 de caixa. Ao encerrar o período, confira os dois Pix de exemplo. Recarregue a página para recomeçar.<p id="financeiro" aria-live="polite"></p></aside><main></main>
<script>${moduleText}\n(${sample.toString()})();</script></body></html>`);
