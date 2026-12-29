// Adaptador volátil da prévia e dos testes. Não usa rede ou armazenamento local.
export function ficticio(movimentos){
  const db={
    trabalhadores:[{id:'a',nome:'Participante A'}],
    mensalidades:[1,2,3].map(mes=>({id:'m'+mes,trabalhadorId:'a',ano:2026,mes,valor:65,status:'pendente'})),
    devedores:[{id:'d1',origem:'Cantina',nome:'Participante A',valor:15,dataDivida:'2026-01-06',status:'pendente'}],
    lancamentos:[
      {id:'rifa',tipo:'receita',categoria:'Rifa',descricao:'Rifa de exemplo',valor:20},
      {id:'manual',tipo:'receita',categoria:'Mensalidade',descricao:'Já lançada à mão',valor:65},
      {id:'saida',tipo:'despesa',categoria:'Materiais',descricao:'Mercado de exemplo',valor:127.45}
    ].map(i=>({...i,status:'confirmado'}))
  };
  const fichas={},destinos={},eventos={},pagadores={};
  const regras={ativa:true,mensalidades:true,cantina:true,rifas:true,doacoes:true,despesas:true};
  return {
    db,fichas,destinos,eventos,pagadores,regras,
    ajuda(id){
      const e=pagadores[id]?.at(-1);
      return regras.ativa?{regras,versao:e?.versao||0,trabalhadorId:e?.trabalhadorId||''}:null;
    },
    associar(e){
      const lista=pagadores[e.id]??=[];
      if(e.versao!==lista.length+1)throw Error('REVISAR');
      lista.push({...e,quando:Date.now()});
    },
    movimento:id=>movimentos.find(m=>m.id===id),
    ficha:id=>fichas[id],destino:key=>destinos[key],
    registro(tipo,id){
      const n=db[tipo].findIndex(r=>r.id===id);
      return n<0?null:{indice:String(n),reg:db[tipo][n]};
    },
    historico:(id,antes)=>(eventos[id]||[]).filter(e=>e.versao<antes).slice(0,10),
    gravar(e,changes){
      if((fichas[e.id]?.versao||0)!==e.antes.versao||
        Object.entries(changes).some(([k,v])=>(destinos[k]?.versao||0)!==v.versao-1))throw Error('REVISAR');
      (eventos[e.id]??=[]).unshift({...e,quando:Date.now()});
      fichas[e.id]=e.depois;
      Object.assign(destinos,changes);
    }
  };
}
