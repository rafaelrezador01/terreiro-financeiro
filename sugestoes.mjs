import {elegivel,valorOriginal} from './conciliacao.mjs';

// Sugestões transitórias. O único adaptador necessário consulta saldos.
// O motor não recebe função de gravação nem acessa o provedor bancário.
const dataSP=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'});
const normalizar=s=>typeof s==='string'?s.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .trim().toLowerCase().replace(/\s+/g,' '):'';
const sem=(motivo,nivel='Baixa')=>({nivel,motivo,titulo:'Revisão manual',itens:[]});
const categoriasDespesa=['Mensalidade','Cantina','Rifa','Doacao','Curso','Material','Manutencao','Agua/Luz','Aluguel','Outros'];
const valido=s=>s.length>=3&&/[a-z]/.test(s)&&!['pix','anonimo','desconhecido','sem identificacao','nao informado'].includes(s);
function isento(t,periodo){
  if(!Array.isArray(t.isencoesMensalidade))return t.isentoMensalidade===true&&
    (!t.competenciaIsencao||periodo>=t.competenciaIsencao);
  return t.isencoesMensalidade.some(i=>i&&i.inicio<=periodo&&(!i.fim||periodo<=i.fim));
}
function competencia(m){return String(m.ano)+'-'+String(m.mes).padStart(2,'0')}

function periodoInformado(texto){
  const meses=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const pedidos=new Set(),anos=new Set(texto.match(/\b(?:19|20)\d{2}\b/g)||[]);
  for(const [i,mes] of meses.entries()){
    if(new RegExp('\\b(?:'+mes+'|'+mes.slice(0,3)+')\\b').test(texto))pedidos.add(i+1);
  }
  for(const m of texto.matchAll(/\b(\d{1,2})[./-](?:19|20)\d{2}\b|\b(?:19|20)\d{2}[./-](\d{1,2})\b/g))
    pedidos.add(Number(m[1]||m[2]));
  const ambigua=anos.size>1||pedidos.size>1||/\b\d{1,2}[./-]\d{1,2}\b/.test(texto)||
    /\b(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\w*[./-]\d{2}\b/.test(texto);
  return {mes:[...pedidos][0],ano:[...anos][0],ambigua};
}

export async function sugerir(f,db,consultar){
  const {movimento:m,assistido:a,restante:valor}=f;
  if(a?.regras?.ativa!==true)return sem('Sugestões desativadas.');
  if(m.estado!=='POSTED'||!['Pendente','Parcial','Revertido'].includes(f.situacao)||
    !Number.isSafeInteger(valor)||valor<1)return sem('O movimento não está confirmado ou não tem valor livre.');
  const r=a.regras,dia=dataSP.format(m.instante),pagador=normalizar(m.nome),texto=normalizar(m.descricao);
  const entradaBanco=m.sentido==='entrada',terceiro=!!a.trabalhadorId;
  if(!terceiro&&!valido(pagador))return sem('Contraparte sem identificação. O valor isolado não comprova a finalidade.');
  const pessoas=(db.trabalhadores||[]).filter(t=>t&&(terceiro?t.id===a.trabalhadorId:normalizar(t.nome)===pagador));
  if(entradaBanco&&pessoas.length>1)return sem('Há homônimos no cadastro. Confira o pagador e escolha o trabalhador correto.');
  const pessoa=pessoas[0];
  if(terceiro&&(!pessoa||pessoa.ativo===false))return sem('A associação do terceiro precisa ser revisada.');
  const confirmado=(db.lancamentos||[]).filter(l=>elegivel('lancamentos',l,m.sentido));
  const mesmoNome=l=>normalizar(l.descricao)===pagador||normalizar(l.fornecedor)===pagador;
  const vinculados=new Set();
  if(entradaBanco&&pessoa){
    for(const m of db.mensalidades||[])if(m?.trabalhadorId===pessoa.id&&m.status==='pago'&&m.lancamentoId)vinculados.add(m.lancamentoId);
    for(const d of db.devedores||[])if(d?.status==='pago'&&d.lancamentoPagamentoId&&normalizar(d.nome)===normalizar(pessoa.nome))vinculados.add(d.lancamentoPagamentoId);
  }
  const existentes=confirmado.filter(l=>l.data===dia&&((valido(pagador)&&mesmoNome(l))||vinculados.has(l.id)));
  const possibilidades=[];
  function incluir(tipo,reg,grupo){possibilidades.push({tipo,reg,grupo})}
  for(const l of existentes)incluir('lancamentos',l,'registro');
  const intencoes=['mensalidade','cantina','rifa','doacao'].filter(k=>new RegExp('\\b'+k+'s?\\b').test(texto));
  if(intencoes.length>1)return sem('A descrição indica finalidades diferentes. Divida o valor manualmente.');
  const finalidade=intencoes[0];
  const pedido=periodoInformado(texto);
  const comPeriodo=entradaBanco&&(!finalidade||finalidade==='mensalidade')&&
    (pedido.ambigua||pedido.mes!==undefined||pedido.ano);
  if(comPeriodo&&(pedido.ambigua||!pedido.mes||existentes.length))
    return sem('Competência ambígua ou com lançamento anterior. Confira mês e ano antes de vincular.');
  if(entradaBanco&&existentes.length&&finalidade&&existentes.some(l=>normalizar(l.categoria)!==finalidade))
    return sem('A descrição diverge do lançamento já registrado. Verifique uma possível duplicidade.');
  if(entradaBanco&&existentes.some(l=>normalizar(l.categoria)==='rifa'))
    return sem('Há uma arrecadação de rifa já lançada. Confira a reserva e faça o vínculo manualmente.');
  if(entradaBanco&&/\b(curso|aluguel|material|nao|devolvido|doacoes|cancelado)\b/.test(texto))
    return sem('A descrição exige conferência manual da finalidade.');
  if(/\b(estorno|devolucao|reembolso|transferencia interna|cancelamento)\b/.test(texto))
    return sem('Há indicação de estorno ou transferência. Confira a operação original.');
  if(!entradaBanco&&!existentes.length){
    if(r.despesas!==true)return sem('A regra de despesas está desativada.');
    if(f.situacao==='Parcial')return sem('Parte da despesa já foi distribuída. Confira o restante manualmente.');
    const historico=confirmado.filter(l=>mesmoNome(l)&&/^\d{4}-\d{2}-\d{2}$/.test(l.data)&&l.data<dia)
      .sort((a,b)=>b.data.localeCompare(a.data)).slice(0,12);
    const categorias=new Set(historico.map(l=>l.categoria));
    if(categorias.size!==1||!categoriasDespesa.includes(historico[0]?.categoria))
      return sem(historico.length?'O histórico do fornecedor tem categorias conflitantes ou não reconhecidas.':'Fornecedor sem histórico confirmado.');
    const categoria=historico[0].categoria,meses=new Set(historico.map(l=>l.data.slice(0,7))).size;
    const motivo=meses>1?'O mesmo fornecedor aparece em '+meses+' meses com essa categoria.':'O fornecedor tem despesa anterior nessa categoria.';
    return {nivel:'Média',titulo:'Despesa · '+categoria,motivo:motivo+' Confira se a despesa já foi lançada.',
      itens:[{tipo:'despesa',centavos:valor,detalhe:categoria+' · histórico do fornecedor'}]};
  }
  if(entradaBanco&&!existentes.length){
    if(finalidade==='doacao'){
      if(r.doacoes!==true||terceiro||!pessoa||pessoa.ativo===false||!/^(pix )?doacao( voluntaria)?$/.test(texto)||f.situacao==='Parcial')
        return sem('Doação sem evidência suficiente. Confirme a identidade e a intenção do pagador.');
      return {nivel:'Média',titulo:'Possível doação',motivo:'Pagador cadastrado e descrição explícita de doação. Confira o comprovante.',
        itens:[{tipo:'doacao',centavos:valor,detalhe:'Doação indicada na descrição do Pix'}]};
    }
    if(!pessoa||pessoa.ativo===false)return sem('Pagador sem correspondência ativa. Se for um terceiro, confira o comprovante antes de associar.');
    if(r.mensalidades===true&&(!finalidade||finalidade==='mensalidade')){
      for(const item of db.mensalidades||[]){
        if(!elegivel('mensalidades',item,'entrada')||item.trabalhadorId!==pessoa.id)continue;
        if(comPeriodo&&(Number(item.mes)!==pedido.mes||pedido.ano&&String(item.ano)!==pedido.ano))continue;
        const periodo=competencia(item);
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)||periodo>dia.slice(0,7)||isento(pessoa,periodo))continue;
        incluir('mensalidades',item,'mensalidade');
      }
    }
    if(comPeriodo&&possibilidades.length!==1)return sem('A competência indicada não corresponde a uma única cobrança disponível.');
    if(!comPeriodo&&r.cantina===true&&(!finalidade||finalidade==='cantina')){
      for(const d of db.devedores||[]){
        if(!elegivel('devedores',d,'entrada')||d.origem!=='Cantina'||d.dataDivida!==dia)continue;
        const venda=d.cantinaId&&(db.cantina||[]).find(v=>v?.id===d.cantinaId&&v.tipo==='entrada');
        if(!venda||venda.data!==dia||venda.dataGira!==dia)continue;
        if(d.trabalhadorId?d.trabalhadorId===pessoa.id:normalizar(d.nome)===normalizar(pessoa.nome))
          incluir('devedores',d,'cantina');
      }
    }
    if(!comPeriodo&&r.rifas===true&&(!finalidade||finalidade==='rifa')&&f.situacao!=='Parcial'){
      for(const rifa of db.rifas||[]){
        if(rifa?.ativa!==true||!Array.isArray(rifa.reservas))continue;
        for(const res of rifa.reservas){
          if(res?.trabalhadorId!==pessoa.id||res.status!=='reservado'||valorOriginal(res)!==valor)continue;
          const l=confirmado.find(l=>l.id===rifa.lancamentoArrId&&l.categoria==='Rifa'&&valorOriginal(l)===valor);
          if(l)incluir('lancamentos',l,'rifa');
        }
      }
    }
    if(finalidade==='rifa'&&!possibilidades.length)return sem('Falta uma rifa ativa com reserva identificada e lançamento individual compatível.');
    if(finalidade==='cantina'&&!possibilidades.length)return sem('É preciso conferir a dívida da pessoa, a venda e a data da gira.');
  }
  if(!possibilidades.length)return sem('Nenhuma pendência comprovada para essa pessoa, finalidade e data.');
  if(possibilidades.length>12)return sem('Há mais de 12 registros possíveis. Confira os vínculos manualmente.','Média');
  if(new Set(possibilidades.map(x=>x.tipo+'_'+x.reg.id)).size!==possibilidades.length)
    return sem('Há referências repetidas ou reservas ambíguas. Selecione manualmente.');
  if(possibilidades.filter(c=>c.grupo==='rifa').length>1)
    return sem('Há várias rifas com reservas compatíveis. Confira cada reserva manualmente.','Média');
  const pedidos=possibilidades.map(x=>({tipo:x.tipo,alvo:x.reg.id}));
  const saldos=await consultar(pedidos);
  if(!Array.isArray(saldos)||saldos.length!==pedidos.length)return sem('Não foi possível verificar todos os saldos.');
  for(const [i,c] of possibilidades.entries()){
    const d=saldos[i];
    if(d?.tipo!==c.tipo||d.alvo!==c.reg.id||d.limite!==valorOriginal(c.reg)||
      !Number.isSafeInteger(d.disponivel)||d.disponivel<0||d.disponivel>d.limite)
      return sem('Os registros mudaram. Reabra o movimento antes de decidir.');
    c.disponivel=d.disponivel;
  }
  const livres=possibilidades.filter(c=>c.disponivel>0);
  if(!livres.length)return sem('O saldo dos registros compatíveis já foi utilizado. Verifique uma possível duplicidade.');
  const grupo=livres[0].grupo,soma=livres.reduce((s,c)=>s+c.disponivel,0);
  if(!Number.isSafeInteger(soma))return sem('Valores fora do limite de cálculo.');
  if(livres.length>1){
    if(livres.some(c=>c.grupo!==grupo))return sem('Há pendências de tipos diferentes para a mesma pessoa. Confira como dividir.');
    if(grupo!=='mensalidade'||soma!==valor)return sem('Há '+livres.length+' registros compatíveis. Escolha manualmente.','Média');
    if(new Set(livres.map(c=>competencia(c.reg))).size!==livres.length)return sem('Há cobranças repetidas na mesma competência.');
    livres.sort((a,b)=>competencia(a.reg).localeCompare(competencia(b.reg)));
  }
  if(livres.length+(f.itens?.length||0)>12)return sem('O limite de parcelas exige revisão manual.');
  if(grupo==='rifa'&&soma!==valor)return sem('O lançamento da rifa já recebeu outra distribuição.');
  const parcial=soma!==valor||f.situacao==='Parcial'||livres.some(c=>c.disponivel!==valorOriginal(c.reg));
  const itens=livres.map(c=>({tipo:c.tipo,alvo:c.reg.id,limite:valorOriginal(c.reg),centavos:Math.min(valor,c.disponivel)}));
  const explicacoes={
    mensalidade:['Mensalidade'+(livres.length>1?'s':''),'Cadastro e competências em aberto conferem.'],
    rifa:['Vincular rifa','Rifa ativa, reserva da pessoa e valor do lançamento conferem.'],
    cantina:['Baixa da cantina','Dívida da pessoa na mesma data da gira, no horário de São Paulo.'],
    registro:['Vincular lançamento existente','Contraparte e data coincidem com lançamento confirmado. Evita uma nova receita ou despesa.']
  };
  const [titulo,base]=explicacoes[grupo];
  const motivo=[terceiro?'Terceiro associado apenas a este movimento.':'',base,
    soma<valor?'O excedente fica pendente.':soma>valor?'O pagamento cobre apenas parte do saldo.':
    parcial?'Há uma distribuição parcial anterior.':'O valor corresponde ao saldo em aberto.'].filter(Boolean).join(' ');
  return {nivel:terceiro||parcial?'Média':'Alta',titulo,motivo,itens};
}
