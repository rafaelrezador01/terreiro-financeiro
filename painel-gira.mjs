import {totalizarGira,janelaGira,categoriasGira} from './gira.mjs';
import {alertas} from './agenda.mjs';

export function criarPainel(area,{node,money,when,acao,demo}){
  const centavos=s=>{
    const m=/^(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(s.trim());
    return m?Number(m[1]+(m[2]||'').padEnd(2,'0')):null;
  };
  const saldo=n=>Number.isSafeInteger(n)?money(n):'Sem posição';
  function button(t,fn,cls=''){
    const b=node('button',cls,t);
    b.type='button';b.onclick=fn;return b;
  }
  function input(id,hint,decimal=false){
    const el=node('input');el.name=id;el.maxLength=decimal?13:100;el.placeholder=hint;
    if(decimal)el.inputMode='decimal';
    return el;
  }
  function opcoes(id,lista){
    const el=node('select');el.name=id;
    for(const s of lista)el.add(new Option(s,s));
    return el;
  }
  function campo(label,el){
    const wrap=node('label','',label);wrap.append(el);return wrap;
  }
  const linha=(k,v)=>{
    const el=node('div','pp-g-line');el.append(node('span','',k),node('b','',v));return el;
  };
  function resumoGira(t){
    const b=node('div','pp-g-report');
    b.append(node('h3','',t.provisorio?'Fechamento provisório':'Fechamento conferido'));
    for(const motivo of t.motivos||[])b.append(node('p','pp-warn','• '+motivo));
    const n=t.naoIdentificados;
    for(const [k,v] of [
      ['Receitas recebidas',t.receitas],['Despesas',t.despesas],['Transferências líquidas',t.transferencias],
      ['Estornos líquidos',t.estornos||0],['Cartão a receber',t.recebiveis],['Caixa esperado',t.caixa.esperado],['Caixa contado',t.caixa.contado],
      ['Diferença física',t.caixa.diferenca],['Saldo informado pelo banco',t.bancoFinal],
      ['Entradas sem decisão',n.entrada],['Saídas sem decisão',n.saida]
    ])b.append(linha(k,saldo(v)));
    b.append(linha('Sem decisão',n.quantidade),linha('Pendentes no banco',t.pendentes),linha('Posição do banco',when(t.provedor)));
    for(const [titulo,grupo] of [['Por categoria',t.categorias],['Por forma',t.formas]]){
      b.append(node('h4','',titulo));
      if(!grupo)b.append(node('span','','Sem movimentos atribuídos.'));
      for(const [k,v] of Object.entries(grupo||{}))b.append(linha(k,'+ '+money(v.entrada)+' / − '+money(v.saida)+
        (v.recebiveis?' · a receber '+money(v.recebiveis):'')));
    }
    return b;
  }
  let versao=-1,rascunho={};
  return dados=>{
    area.replaceChildren();
    if(!Object.hasOwn(dados,'gira')&&!dados.agenda){area.hidden=true;return}
    area.hidden=false;
    const g=dados.gira,a=dados.agenda,v=g?.versao||0;
    if(versao!==v){versao=v;rascunho={linhas:[],selecoes:new Map()}}
    const destaque=node('div','pp-g-top'),titulo=node('div');
    titulo.append(node('small','','MODO GIRA'),node('h3','',g?.fase==='aberta'?'Gira aberta':g?.fase==='conferencia'?'Conferência de caixa':'Nenhuma gira aberta'));
    destaque.append(titulo);
    if(a){
      const agenda=node('div','pp-g-agenda');
      agenda.append(node('b','',(demo?'Próxima rotina simulada · ':'Próxima sincronização prevista · ')+(a.pausa?'Pausada':a.executar?'Agora':when(a.proxima))),
        node('span','',a.intervalo?'Intervalo de '+a.intervalo+' min · '+a.usadas+' de '+a.limite+' ciclos hoje':'Confira os alertas da agenda.'));
      destaque.append(agenda);
    }
    area.append(destaque);
    const avisos=alertas(dados,Date.now());
    if(avisos.length){
      const box=node('details','pp-g-alert');
      box.append(node('summary','','Alertas ('+avisos.length+') · '+avisos[0]));
      for(const s of avisos.slice(1))box.append(node('p','',s));
      area.append(box);
    }
    if(!Object.hasOwn(dados,'gira'))return;
    const erro=node('p','pp-warn');erro.setAttribute('role','status');
    const invalidar=txt=>{erro.textContent=txt};
    const lote=dados.posicao?.lote||'';
    const enviar=async p=>{
      erro.textContent='Aguarde…';area.inert=true;
      try{await acao({...p,versao:v})}
      catch(e){
        invalidar(e.message==='GIRA_INVALIDA'?'Confira valores e campos. Não inclua documentos ou dados pessoais.':
          e.message==='REVISAR'?'A gira ou o extrato mudou. Reabra a tela para revisar.':
          e.message==='LIMITE'?'Limite de consultas atingido. Aguarde um minuto.':'Confira o histórico antes de repetir. Não foi possível confirmar a operação.');
      }finally{area.inert=false}
    };
    function manter(el){
      el.value=rascunho[el.name]||'';
      el.oninput=()=>{rascunho[el.name]=el.value};
      return el;
    }
    function abertura(x){
      const b=node('div','pp-g-summary');
      b.append(linha(x.evento,when(x.inicio)),linha('Abertura por',x.abertaPor),
        linha('Caixa inicial',saldo(x.caixa)),linha('Banco na abertura',saldo(x.bancoInicial)),
        linha('Data da posição',when(x.posicaoInicial)),linha('Rifas',x.rifas||'Nenhuma'),linha('Pendências',x.pendencias||'Nenhuma'));
      if(x.corte)b.append(linha('Corte',when(x.corte)),linha('Corte por',x.cortadaPor));
      if(x.fim)b.append(linha('Fechada em',when(x.fim)),linha('Fechamento por',x.fechadaPor));
      return b;
    }
    if(!g||g.fase==='fechada'){
      const novo=node('details','pp-g-start');
      const evento=manter(input('evento','Nome da atividade')),caixa=manter(input('caixa','0,00',true));
      const rifas=manter(input('rifas','Opcional')),pendencias=manter(input('pendencias','Opcional'));
      const grid=node('div','pp-g-fields');
      grid.append(campo('Evento',evento),campo('Caixa inicial em reais',caixa),campo('Rifas em andamento',rifas),campo('Pendências iniciais',pendencias));
      novo.append(node('summary','','Abrir uma gira'),grid,linha('Banco na abertura',saldo(dados.posicao?.centavos)),
        node('p','pp-note','Data, hora e responsável são registrados automaticamente.'+(demo?' Use apenas dados fictícios.':'')),
        button('Confirmar abertura',()=>{
          if(evento.value.trim().length<3||centavos(caixa.value)===null)return invalidar('Informe o evento e o caixa inicial, mesmo que seja zero.');
          enviar({acao:'abrir',evento:evento.value,caixa:centavos(caixa.value),rifas:rifas.value,pendencias:pendencias.value,lote});
        },'pp-update'));
      area.append(novo);
    }else{
      area.append(abertura(g));
      if(g.fase==='aberta'){
        area.append(node('p','pp-note',demo?'Na prévia, o corte inclui dois Pix fictícios para você avaliar.':'O corte fixa o fim do período. Confira os movimentos antes de fechar.'),
          button('Encerrar período e conferir',()=>enviar({acao:'cortar'}),'pp-update'));
      }else{
        const form=node('div','pp-g-form'),preview=node('div');
        const limpar=()=>{preview.replaceChildren();erro.textContent=''};
        form.oninput=limpar;form.onchange=limpar;
        form.append(node('h4','','1. Confira o extrato'),
          node('p','pp-note','Atualize o extrato após o corte. Selecione uma categoria ou “Fora da gira” para cada movimento. Nenhum Pix entra sozinho.'));
        const banco=janelaGira(g,dados).filter(m=>m.estado==='POSTED');
        const campos=[];
        for(const m of banco.slice(0,100)){
          const op=m.situacao==='Conciliado'?['Usar conciliação']:
            ['Parcial','Em análise','Ignorado'].includes(m.situacao)?[]:categoriasGira;
          const el=opcoes(m.id,['Sem decisão','Fora da gira',...op]);
          el.value=rascunho.selecoes.get(m.id)||'Sem decisão';
          if(el.selectedIndex<0)el.selectedIndex=0;
          if(m.distribuicao)form.append(node('p','pp-note',m.distribuicao.map(i=>i.categoria+' '+money(i.centavos)).join(' · ')));
          if(!op.length)form.append(node('p','pp-warn','Confira este movimento no extrato antes de incluí-lo na gira.'));
          el.onchange=()=>rascunho.selecoes.set(m.id,el.value);
          campos.push({m,el});
          form.append(campo(when(m.instante)+' · '+(m.sentido==='entrada'?'+ ':'− ')+money(m.centavos)+' · '+(m.descricao||m.id),el));
        }
        if(!campos.length)form.append(node('p','','Sem movimentos confirmados no período.'));
        if(banco.length>100)form.append(node('p','pp-warn','Apenas 100 decisões por fechamento. Os demais movimentos ficam sem decisão.'));
        form.append(node('h4','','2. Informe os totais físicos e de cartão'));
        const grid=node('div','pp-g-fields');
        const tipo=opcoes('fluxo',['Entrada','Saída']),forma=opcoes('formaGira',['Dinheiro','Cartão a receber']),
          categoria=opcoes('categoriaGira',categoriasGira),valor=input('valorGira','0,00',true);
        grid.append(campo('Movimento',tipo),campo('Forma',forma),campo('Categoria',categoria),campo('Valor em reais',valor));
        const lista=node('div');
        function listar(){
          limpar();lista.replaceChildren();
          rascunho.linhas.forEach((i,index)=>{
            const el=linha(i.categoria+' · '+i.forma,(i.sentido==='entrada'?'+ ':'− ')+money(i.centavos));
            el.append(button('Remover',()=>{rascunho.linhas.splice(index,1);listar()}));lista.append(el);
          });
        }
        listar();
        form.append(grid,button('Adicionar valor',()=>{
          const n=centavos(valor.value);
          if(!n||rascunho.linhas.length>=40||forma.selectedIndex&&(tipo.selectedIndex||categoria.value==='Transferência'))
            return invalidar('Confira valor e forma. Cartão a receber só aceita entradas de vendas. Limite de 40 valores.');
          rascunho.linhas.push({sentido:tipo.selectedIndex?'saida':'entrada',forma:forma.value,categoria:categoria.value,centavos:n});
          valor.value='';listar();
        }),lista);
        const contado=manter(input('contado','0,00',true));
        form.append(node('h4','','3. Conte o caixa'),campo('Dinheiro contado em reais',contado),
          button('Revisar fechamento',()=>{
            limpar();
            if(valor.value)return invalidar('Adicione ou limpe o valor ainda em edição.');
            const p={acao:'fechar',lote,revisao:dados.revisao||'',caixa:centavos(contado.value),linhas:rascunho.linhas.slice(),banco:[]};
            for(const {m,el} of campos)if(el.selectedIndex>0)
              p.banco.push({id:m.id,sentido:m.sentido,centavos:m.centavos,categoria:el.value});
            try{
              const t=totalizarGira(g,dados,p);
              preview.append(resumoGira(t),button(t.provisorio?'Confirmar provisório':'Confirmar fechamento',()=>enviar(p),'pp-update'));
            }catch{invalidar('Informe o dinheiro contado e revise os valores.')}
          },'pp-update'));
        area.append(form,preview);
      }
    }
    area.append(erro);
    for(const x of dados.fechamentos||[]){
      const bloco=node('details','pp-g-history');
      bloco.append(node('summary','',x.evento+' · '+when(x.fim)+(x.resumo.provisorio?' · Provisório':' · Conferido')),
        abertura(x),resumoGira(x.resumo));
      area.append(bloco);
    }
  };
}
