import {tipos,fontes,elegivel,valorOriginal} from './conciliacao.mjs';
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
export function montar(root,call,signal,demo=false,cadastro=()=>({})){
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
        <label hidden>Conciliação<select name="manual"><option value="">Todas</option><option>Pendente</option><option>Parcial</option><option>Conciliado</option><option>Ignorado</option><option>Revertido</option><option>Em análise</option></select></label>
        <button type="button" class="pp-clear">Limpar filtros</button>
      </div>
      <div class="pp-count" aria-live="polite"></div>
      <div class="pp-rows"></div>
      <div class="pp-pages"><button type="button">Anterior</button><span></span><button type="button">Próxima</button></div>
    </div>
    <details class="pp-panel"><summary>Histórico das últimas atualizações</summary><div class="pp-log"></div></details>
    <p class="pp-note">A importação não cria lançamentos. A diferença aguarda saldo de abertura e data de corte. Horários de São Paulo.</p>`;
  root.replaceChildren(card);
  const $=s=>card.querySelector(s);
  const field=name=>$('[name="'+name+'"]');
  const update=$('.pp-update'),msg=$('.pp-msg'),pages=$('.pp-pages');
  if(demo)$('small').textContent='DEMONSTRAÇÃO • DADOS FICTÍCIOS';
  function reset(){
    for(const key of ['q','state','direction','method','category','manual'])field(key).value='';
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
        (!field('manual').value||field('manual').value===m.situacao)&&
        (!field('method').value||field('method').value===m.forma)&&
        (!field('category').value||field('category').value===m.categoria)&&
        (!field('direction').value||field('direction').value===m.sentido)&&
        (!q||text([m.nome,m.descricao,money(m.centavos), (m.centavos/100).toFixed(2)].join(' ')).includes(q));
    });
    const manual=data.movimentos.some(m=>m.situacao);
    field('manual').parentElement.hidden=!manual;
    if(page*20>=matches.length)page=0;
    const counts={};
    if(manual)for(const m of matches)counts[m.situacao]=(counts[m.situacao]||0)+1;
    $('.pp-count').textContent=[matches.length+' de '+data.movimentos.length+' movimentações',
      ...Object.entries(counts).map(([s,n])=>s+' ('+n+')')].join(' · ');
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
      if(m.situacao){
        const btn=node('button','pp-open',m.situacao==='Pendente'&&m.estado==='POSTED'?'Conciliar':m.situacao+' ›');
        btn.type='button';
        btn.onclick=()=>abrirManual(card,m,call,signal,cadastro,render,()=>{
          data=null;card.replaceChildren(node('p','pp-msg','Acesso indisponível. Confira a sessão e as permissões.'));
        });
        right.append(btn);
        if(m.situacao==='Parcial')left.append(node('span','pp-pending','Restam '+money(m.restante)));
      }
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

function abrirManual(card,row,call,signal,cadastro,render,bloquear){
  if(card.querySelector('dialog'))return;
  const id=row.id;
  const dialog=node('dialog','pp-manual'),area=node('div'),notice=node('p','pp-warn');
  const title=node('div','pp-heading');
  dialog.setAttribute('aria-label','Conciliação manual');
  notice.setAttribute('role','status');
  function botao(label,fn,cls=''){
    const el=node('button',cls,label);
    el.type='button';el.onclick=fn;return el;
  }
  function campo(label,el){
    const wrap=node('label','',label);wrap.append(el);return wrap;
  }
  function fechar(){dialog.remove()}
  const close=botao('Fechar',fechar);
  title.append(node('h3','','Conciliação manual'),close);
  dialog.append(title,area,notice);
  card.append(dialog);
  dialog.oncancel=e=>{if(close.disabled)e.preventDefault();else fechar()};
  if(dialog.showModal)dialog.showModal();else dialog.open=true;
  const errors={
    REVISAR:'Os valores, a situação ou o acesso mudaram. Reabra a movimentação e confira o histórico.',
    EXCEDE_ITEM:'A distribuição supera o saldo do item. Confira o valor ainda disponível.',
    EXCEDE_PIX:'O total supera o valor disponível deste movimento.',
    LIMITE:'Limite de consultas atingido. Aguarde um minuto e confira o histórico.',
    DADOS_INVALIDOS:'Revise os campos. Evite documentos, telefones e e-mails. Use até 12 parcelas por movimento.'
  };
  function avisar(s){notice.textContent=s;notice.scrollIntoView?.({block:'nearest'})}
  async function solicitar(p){
    if(signal.aborted||close.disabled)return;
    close.disabled=true;area.inert=true;notice.textContent='Aguarde…';
    try{
      const value=await call('conciliacao',{id,...p});
      notice.textContent='';
      if(!signal.aborted&&dialog.isConnected)return value;
    }catch(e){
      if(signal.aborted)return;
      if(e.blocked){fechar();bloquear();return}
      avisar(errors[e.message]||'Não foi possível confirmar a operação. Reabra o histórico antes de repetir.');
    }finally{area.inert=false;close.disabled=false}
  }
  function nome(tipo,reg){
    const db=cadastro();
    if(!reg)return 'Registro indisponível';
    if(tipo==='mensalidades'){
      const pessoa=db.trabalhadores?.find(t=>t.id===reg.trabalhadorId);
      return [pessoa?.nome||reg.trabalhadorId,reg.mes+'/'+reg.ano].join(' · ');
    }
    if(tipo==='devedores')return [reg.origem,reg.nome,reg.dataDivida].filter(Boolean).join(' · ');
    return [reg.categoria,reg.descricao,reg.data].filter(Boolean).join(' · ');
  }
  function descricao(i){
    const reg=i.alvo&&cadastro()[i.tipo]?.find(r=>r?.id===i.alvo);
    return [tipos[i.tipo],i.alvo?nome(i.tipo,reg)+' (#'+i.alvo+')':i.detalhe,money(i.centavos)].join(' · ');
  }
  async function abrir(){
    const f=await solicitar({acao:'abrir'});
    if(!f)return;
    const m=f.movimento;
    Object.assign(row,m,{situacao:f.situacao,restante:f.restante,versao:f.versao});
    render();
    area.replaceChildren();
    const cab=node('div','pp-ticket');
    cab.append(node('strong','',(m.sentido==='entrada'?'+ ':'− ')+money(m.centavos)),
      node('b','',m.nome||m.descricao||'Sem identificação'),
      node('span','',[when(m.instante),m.forma,status[m.estado],f.situacao].join(' · ')),
      node('small','',id));
    area.append(cab,node('p','pp-note','Simulação no PicPay. As baixas e os novos lançamentos ficam separados dos módulos originais.'));
    for(const i of f.itens)area.append(node('p','pp-item',descricao(i)));
    const pode=m.estado==='POSTED'&&['Pendente','Parcial','Revertido'].includes(f.situacao);
    const draft=[],list=node('div'),acoes=node('div','pp-actions'),editor=node('div'),review=node('div');
    const resto=()=>f.restante-draft.reduce((s,i)=>s+i.centavos,0);
    const motivo=node('input');motivo.maxLength=140;motivo.placeholder='Ex. comprovante conferido, sem dados pessoais';
    const salvar=botao('Revisar divisão',()=>revisar('confirmar'),'pp-update');
    const ignorar=botao('Ignorar',()=>revisar('ignorar'));
    function desenhar(){
      list.replaceChildren();
      for(const [n,i] of draft.entries()){
        const linha=node('div','pp-item');
        linha.append(node('span','',descricao(i)),botao('Remover',()=>{draft.splice(n,1);desenhar()}));
        list.append(linha);
      }
      list.append(node('b','pp-rest','Pendente de classificação · '+money(resto())));
      salvar.disabled=!draft.length;ignorar.disabled=!!draft.length;
    }
    const desfazer=f.podeDesfazer&&(f.itens.length||f.situacao==='Ignorado');
    const form=node('div','pp-form');
    if(pode){
      const tipo=node('select'),alvo=node('select'),detalhe=node('input'),valor=node('input');
      tipo.name='tipo';alvo.name='alvo';valor.name='valor';valor.inputMode='decimal';valor.placeholder='0,00';
      detalhe.name='detalhe';detalhe.maxLength=140;
      for(const [k,label] of Object.entries(tipos)){
        if(m.sentido==='entrada'?k!=='despesa':['lancamentos','despesa','estorno','transferencia'].includes(k))
          tipo.add(new Option(label,k));
      }
      const find=()=>cadastro()[tipo.value]?.find(r=>r?.id===alvo.value);
      const info=node('p','pp-note');
      const consultar=botao('Ver saldo do item',async()=>{
        if(!find())return avisar('Escolha um registro.');
        const d=await solicitar({acao:'consultar',tipo:tipo.value,alvo:alvo.value});
        if(d)info.textContent='Restante antes desta divisão · '+money(d.disponivel);
      });
      const source=campo('Registro original',alvo),detail=campo('Descrição ou evidência',detalhe);
      function escolher(){
        const k=tipo.value,isFonte=fontes.includes(k);
        source.hidden=consultar.hidden=!isFonte;detail.hidden=isFonte;
        detalhe.value='';valor.value='';
        detalhe.placeholder=k==='doacao'?'Informe a evidência da doação':'Categoria e referência, sem dados pessoais';
        alvo.replaceChildren(new Option('Selecione…',''));
        if(isFonte)for(const reg of cadastro()[k]||[]){
          if(elegivel(k,reg,m.sentido))alvo.add(new Option(nome(k,reg)+' · '+money(valorOriginal(reg))+' · #'+reg.id,reg.id));
        }
        info.textContent=isFonte?(alvo.length===1?'Nenhum registro elegível.':k==='lancamentos'?'Inclui rifas e baixas já lançadas. O vínculo não cria outra receita.':'Confira a pendência e eventuais pagamentos anteriores.'):'Registre apenas uma classificação comprovada.';
      }
      tipo.onchange=escolher;alvo.onchange=()=>{info.textContent='';valor.value=''};escolher();
      function adicionar(){
        const v=/^(\d{1,14})(?:[,.](\d{1,2}))?$/.exec(valor.value.trim());
        const centavos=v?Number(v[1]+(v[2]||'').padEnd(2,'0')):0;
        if(!centavos||centavos>resto())return avisar('Informe um valor positivo até '+money(resto())+'.');
        if(draft.length+f.itens.length>=12)return avisar('Limite de 12 parcelas por movimento.');
        const i={tipo:tipo.value,centavos};
        if(fontes.includes(i.tipo)){
          if(!find())return avisar('Escolha um registro.');
          i.alvo=alvo.value;i.limite=valorOriginal(find());
          const soma=[...draft,...f.itens].filter(x=>x.tipo===i.tipo&&x.alvo===i.alvo).reduce((s,x)=>s+x.centavos,0);
          if(soma+centavos>i.limite)return avisar('Valor acima do total do registro.');
        }else{
          i.detalhe=detalhe.value.trim();
          if(i.detalhe.length<3)return avisar('Informe uma descrição ou evidência.');
        }
        draft.push(i);valor.value='';detalhe.value='';notice.textContent='';desenhar();
      }
      form.append(campo('Destino',tipo),source,detail,info,consultar,campo('Valor em reais',valor),botao('Adicionar à divisão',adicionar));
      desenhar();
      editor.append(list,form);
      acoes.append(salvar);
      if(!f.itens.length)acoes.append(ignorar);
      acoes.append(botao('Deixar pendente',fechar));
    }else if(f.situacao==='Em análise')editor.append(node('p','pp-warn','O banco alterou o movimento. O Supremo deve revisar os vínculos.'));
    if(desfazer)acoes.append(botao('Desfazer conciliação',()=>revisar('desfazer'),'pp-danger'));
    if(pode||desfazer)editor.append(campo('Justificativa obrigatória',motivo),acoes);
    area.append(editor,review);
    function revisar(acao){
      if(motivo.value.trim().length<3)return avisar('Informe uma justificativa antes de continuar.');
      notice.textContent='';editor.hidden=true;review.replaceChildren();
      const frase=acao==='confirmar'?'Confirmar a distribuição?':acao==='desfazer'?'Desfazer todos os vínculos deste movimento e restaurar as pendências?':'Ignorar este movimento? Ele continuará contando no saldo bancário.';
      review.append(node('h4','',frase),node('p','',motivo.value));
      if(acao==='confirmar'){
        for(const i of draft)review.append(node('p','pp-item',descricao(i)));
        review.append(node('b','pp-rest','Restará '+money(resto())));
      }
      const btn=botao('Confirmar',async()=>{
        const result=await solicitar({acao,versao:f.versao,valor:m.centavos,instante:m.instante,sentido:m.sentido,
          motivo:motivo.value,...(acao==='confirmar'?{itens:draft}:{})});
        if(!result)return;
        Object.assign(row,result);render();fechar();
        card.querySelector('.pp-msg').textContent='Registro salvo · '+result.situacao+' · '+money(result.restante)+' sem distribuição.';
      },'pp-update');
      review.append(btn,botao('Voltar',()=>{review.replaceChildren();editor.hidden=false}));
    }
    const hist=node('details'),mais=botao('Ver anteriores',async()=>{
      const next=await solicitar({acao:'abrir',antes:cursor});
      if(next)pagina(next.historico);
    });
    let cursor;
    hist.append(node('summary','','Histórico de conciliação'));
    function pagina(eventos){
      mais.remove();
      for(const e of eventos){
        const box=node('div','pp-event');
        box.append(node('b','',when(e.quando)+' · '+e.acao+' · revisão '+e.versao),
          node('p','',e.antes.situacao+' ('+money(e.antes.total)+') → '+e.depois.situacao+' ('+money(e.depois.total)+')'),
          node('p','',e.motivo),node('small','','Usuário · '+e.autor));
        for(const i of e.depois.itens||[])box.append(node('p','',descricao(i)));
        hist.append(box);cursor=e.versao;
      }
      if(eventos.length===10&&cursor>1)hist.append(mais);
    }
    pagina(f.historico);
    if(f.historico.length)area.append(hist);
  }
  abrir();
}
