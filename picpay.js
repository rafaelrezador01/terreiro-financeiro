// Dados externos são inseridos exclusivamente como texto.
const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const date=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'});
const money=n=>brl.format(n/100);
const when=n=>n?date.format(n):'Sem informação';
const fmt=s=>s.split('-').reverse().join('/');
const status={POSTED:'Confirmada',PENDING:'Pendente no banco',REVERSED:'Estornada'};
const reasons={
  MCP_REAUTORIZAR:'É necessário renovar a autorização bancária.',
  MCP_AUTORIZACAO:'O provedor recusou a autorização.',
  MCP_ATUALIZANDO:'O banco ainda está atualizando os dados.',
  MCP_LIMITE:'Limite do provedor atingido. Aguarde antes de tentar novamente.',
  MCP_ESCOPO:'A conta não corresponde à configuração. Confira o vínculo antes de atualizar.',
  MCP_ERROS_PARCIAIS:'O provedor retornou dados incompletos. A última posição foi mantida.',
  MCP_AVISO:'O provedor informou uma indisponibilidade. A última posição foi mantida.',
  SENTIDO_INVALIDO:'O tipo e o valor de um movimento precisam de revisão. Nenhum dado foi importado.',
  CONTRATO_PENDENTE:'A consulta real aguarda validação do formato do banco.',
  EXTRATO_VAZIO:'O banco devolveu uma lista vazia. A última posição foi mantida.',
  ID_A_REVISAR:'Movimento sem identificação estável. É preciso revisar o lote.',
  ID_CONFLITANTE:'O banco devolveu informações conflitantes. Revise o lote.',
  VOLUME_INVALIDO:'O volume excede o limite de segurança.',
  SONDA_INDISPONIVEL:'Aguarde um minuto. Se persistir, confira a configuração da conta.'
};
const text=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function node(tag,cls,content){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(content!==undefined)el.textContent=content;
  return el;
}
export function montar(root,call,signal,demo=false){
  let data,busy=false,page=0;
  const card=node('section','pp');
  card.setAttribute('aria-label','Extrato PicPay');
  // Somente marcação constante, sem interpolar dados recebidos.
  card.innerHTML=`
    <div class="pp-heading"><div><small>CONTA DO TERREIRO</small><h2>PicPay</h2></div>
      <button type="button" class="pp-update">Atualizar extrato</button></div>
    <div class="pp-msg" role="status"></div>
    <div class="pp-grid">
      <div class="pp-balance"><small>Saldo informado pelo banco</small><strong>—</strong><span>Sem posição</span></div>
      <div><small>Entradas confirmadas</small><strong>—</strong><span>Últimos 30 dias</span></div>
      <div><small>Saídas confirmadas</small><strong>—</strong><span>Últimos 30 dias</span></div>
    </div>
    <div class="pp-composicao" hidden></div>
    <div class="pp-meta"></div>
    <div class="pp-panel">
      <div class="pp-heading"><h3>Movimentações</h3><span class="pp-range"></span></div>
      <div class="pp-filters">
        <label>Buscar<input name="q" type="search" placeholder="Nome, descrição ou valor"></label>
        <label>De<input type="date" name="from"></label><label>Até<input type="date" name="to"></label>
        <label>Sentido<select name="direction"><option value="">Todos</option><option value="entrada">Entradas</option><option value="saida">Saídas</option></select></label>
        <label>Forma<select name="method"></select></label>
        <label>Categoria<select name="category"></select></label>
        <label>Situação bancária<select name="state"><option value="">Todas</option><option value="POSTED">Confirmada</option><option value="PENDING">Pendente</option><option value="REVERSED">Estornada</option></select></label>
        <button type="button" class="pp-clear">Limpar filtros</button>
      </div>
      <div class="pp-count" aria-live="polite"></div>
      <div class="pp-rows"></div>
      <div class="pp-pages"><button type="button">Anterior</button><span></span><button type="button">Próxima</button></div>
    </div>
    <details class="pp-panel"><summary>Histórico das últimas atualizações</summary><div class="pp-log"></div></details>
    <p class="pp-note">O extrato não cria lançamentos. A conciliação e o cálculo da diferença de saldo ainda não estão ativos. Horários de São Paulo.</p>`;
  root.replaceChildren(card);
  const $=s=>card.querySelector(s);
  const field=name=>$('[name="'+name+'"]');
  const update=$('.pp-update'),msg=$('.pp-msg'),pages=$('.pp-pages');
  if(demo)$('small').textContent='DEMONSTRAÇÃO • DADOS FICTÍCIOS';
  function reset(){
    for(const key of ['q','state','direction','method','category'])field(key).value='';
    field('from').value=data.from;field('to').value=data.to;
    page=0;render();
  }
  function render(){
    if(!data)return;
    const from=field('from').value,to=field('to').value;
    const q=text(field('q').value.trim());
    const matches=data.movimentos.filter(m=>{
      const d=day.format(m.instante);
      return (!from||d>=from)&&(!to||d<=to)&&
        (!field('state').value||field('state').value===m.estado)&&
        (!field('method').value||field('method').value===m.forma)&&
        (!field('category').value||field('category').value===m.categoria)&&
        (!field('direction').value||field('direction').value===m.sentido)&&
        (!q||text([m.nome,m.descricao,money(m.centavos), (m.centavos/100).toFixed(2)].join(' ')).includes(q));
    });
    $('.pp-count').textContent=matches.length+' de '+data.movimentos.length+' movimentações';
    const rows=$('.pp-rows');
    rows.replaceChildren();
    if(!matches.length)rows.append(node('p','pp-empty',from&&to&&from>to?'A data inicial deve vir antes da final.':data.movimentos.length?'Nenhum resultado para estes filtros.':'Nenhuma movimentação disponível neste período.'));
    for(const m of matches.slice(page*20,page*20+20)){
      const incoming=m.sentido==='entrada';
      const row=node('div','pp-row '+(incoming?'pp-in':'pp-out'));
      const left=node('div'),right=node('div');
      left.append(node('b','',m.nome||m.descricao||'Sem identificação'),
        node('span','',[when(m.instante),m.forma,m.categoria].filter(Boolean).join(' · ')));
      if(m.nome&&m.descricao)left.append(node('span','',m.descricao));
      right.append(node('b','',(incoming?'+ ':'− ')+money(m.centavos)),node('span','',status[m.estado]||'Em análise'));
      row.append(node('i','',incoming?'↙':'↗'),left,right);rows.append(row);
    }
    pages.hidden=matches.length<=20;
    pages.firstElementChild.disabled=page===0;
    pages.lastElementChild.disabled=(page+1)*20>=matches.length;
    pages.querySelector('span').textContent=(page+1)+' / '+Math.ceil(matches.length/20);
  }
  function show(next){
    const first=!data;
    data=next;
    const {posicao:p,movimentos:ms,historico:hist,from,to}=data;
    const cells=$('.pp-grid').children;
    cells[0].querySelector('strong').textContent=p?money(p.centavos):'—';
    cells[0].querySelector('span').textContent=p?'Conta corrente · BRL':'Sem posição';
    const comp=$('.pp-composicao');
    comp.replaceChildren();
    for(const [titulo,valor] of [['Aplicação automática',p?.aplicadoCentavos],['Valor bloqueado',p?.bloqueadoCentavos]]){
      if(Number.isSafeInteger(valor)){
        const linha=node('div');
        linha.append(node('span','',titulo),node('b','',money(valor)));
        comp.append(linha);
      }
    }
    comp.hidden=comp.childElementCount===0;
    if(!comp.hidden)comp.append(node('span','','Valores informativos. Não são somados ao saldo acima.'));
    for(const [i,k] of ['entrada','saida'].entries()){
      const value=ms.filter(m=>m.estado==='POSTED'&&m.sentido===k).reduce((s,m)=>s+m.centavos,0);
      cells[i+1].querySelector('strong').textContent=p&&!data.limitado&&Number.isSafeInteger(value)?money(value):'—';
    }
    $('.pp-range').textContent=fmt(from)+' a '+fmt(to);
    const meta=$('.pp-meta');meta.replaceChildren();
    for(const [label,time] of [['Última consulta',hist[0]?.instante],['Posição do banco',p?.provedor],['Último movimento',ms[0]?.instante],['Último sucesso',p?.sucesso]]){
      const div=node('div');div.append(node('span','',label),node('b','',when(time)));meta.append(div);
    }
    for(const key of ['from','to'])Object.assign(field(key),{min:from,max:to});
    for(const [name,key] of [['method','forma'],['category','categoria']]){
      const input=field(name),old=input.value;
      input.replaceChildren(new Option('Todas',''));
      for(const v of [...new Set(ms.map(m=>m[key]).filter(Boolean))].sort())input.add(new Option(v,v));
      input.value=old;if(input.selectedIndex<0)input.selectedIndex=0;
    }
    const log=$('.pp-log');log.replaceChildren();
    for(const h of hist)log.append(node('p','',when(h.instante)+' · '+(h.estado==='ok'?h.quantidade+' movimentações consultadas':reasons[h.motivo]||'Falha ao consultar o extrato.')));
    if(!hist.length)log.append(node('p','','Sem atualizações anteriores.'));
    if(first)reset();else{page=0;render()}
    msg.textContent=data.limitado?'Exibição parcial. Totais indisponíveis.':hist[0]?.estado==='erro'?reasons[hist[0].motivo]||'Última consulta falhou. Exibindo a última posição disponível.':p?'Última consulta concluída. Atualização manual.':'Use Atualizar extrato para iniciar a primeira consulta.';
  }
  async function load(refresh){
    if(busy||signal.aborted)return;
    busy=true;update.disabled=true;
    msg.textContent=refresh?'Consultando o banco…':'Carregando dados salvos…';
    let error;
    try{
      if(refresh)await call('atualizar-extrato');
    }catch(e){error=e}
    try{
      if(error?.blocked)throw error;
      if(signal.aborted)return;
      const result=await call('extrato');
      if(!signal.aborted)show(result);
      if(error)throw error;
    }catch(e){
      if(signal.aborted)return;
      if(e.blocked){data=null;card.replaceChildren(node('p','pp-msg','Acesso indisponível. Confira a sessão e as permissões.'));return}
      msg.textContent=reasons[e.message]||'Não foi possível atualizar. Nenhum lançamento foi criado.';
    }finally{busy=false;update.disabled=false}
  }
  signal.addEventListener('abort',()=>{data=null;card.remove()},{once:true});
  update.onclick=()=>load(true);
  $('.pp-filters').oninput=()=>{page=0;render()};
  $('.pp-clear').onclick=()=>{if(data)reset()};
  pages.firstElementChild.onclick=()=>{page--;render()};
  pages.lastElementChild.onclick=()=>{page++;render()};
  return load(false);
}
