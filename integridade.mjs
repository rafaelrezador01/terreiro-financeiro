// O legado continua no formato original. Os recebimentos são uma visão
// derivada de parcelas confirmadas e nunca voltam às listas persistidas.
const colecoesFinanceiras=['trabalhadores','mensalidades','devedores','lancamentos','cantina','rifas'];
const linhasFinanceiras=x=>Object.values(x||{}).filter(Boolean);
const exigirIntegro=ok=>{if(!ok)throw Error('REVISAR')};
export const emAberto=r=>r.status==='pago'?0:(r._restante??Number(r.valor));
export const jaRecebido=r=>r.status==='pago'?Number(r.valor):(r._recebido||0);
export function projetar(base={}){
  const db=Object.fromEntries(colecoesFinanceiras.map(k=>[k,JSON.parse(JSON.stringify(linhasFinanceiras(base[k])))]));
  const mapas={};
  for(const k of colecoesFinanceiras){
    mapas[k]=new Map(db[k].map(r=>[String(r.id),r]));
  }
  const baixas=Object.entries(base.baixasIntegradas||{}).filter(([,b])=>b?.itens)
    .sort(([,a],[,b])=>a.dia.localeCompare(b.dia));
  for(const [ref,b] of baixas){
    for(const [idx,i] of b.itens.entries()){
      if(['transferencia','estorno'].includes(i.tipo))continue;
      const alvo=mapas[i.tipo]?.get(String(i.alvo));
      if(i.alvo){
        exigirIntegro(alvo&&Math.round(Number(alvo.valor)*100)===i.limite);
        alvo._integrado=true;
        if(i.tipo==='lancamentos')continue;
        const total=Math.round((alvo._recebido||0)*100)+i.centavos;
        exigirIntegro(total<=i.limite);
        alvo._recebido=total/100;
        alvo._restante=(i.limite-total)/100;
        if(total===i.limite)Object.assign(alvo,{status:'pago',dataPagamento:b.dia,formaPagamento:b.forma});
      }
      db.lancamentos.push({id:'pp_'+ref+'_'+idx,_virtual:true,_integrado:true,
        tipo:i.tipo==='despesa'?'despesa':'receita',valor:i.centavos/100,
        categoria:i.categoria,descricao:'Conciliação · '+i.categoria,formaPagamento:b.forma==='Pix'?'PIX':b.forma,
        data:b.dia,status:'confirmado',...(i.tipo==='devedores'?{devedorId:i.alvo,cantinaId:alvo.cantinaId||null}:{})});
    }
  }
  for(const r of [...db.mensalidades,...db.devedores,...db.rifas,...db.cantina]){
    if([r.lancamentoId,r.lancamentoPagamentoId,r.lancamentoArrId,r.lancamentoCusId]
      .some(id=>id&&mapas.lancamentos.get(String(id))?._integrado))r._integrado=true;
  }
  for(const d of db.devedores){
    const venda=mapas.cantina.get(String(d.cantinaId));
    if(venda&&d._integrado)venda._integrado=true;
  }
  return db;
}

// Nunca compactar índices no banco. Uma gravação vencida precisa ser
// refeita depois da leitura atualizada, inclusive em caso de exclusão.
export function planoEdicao(base,atual,autor,evento){
  const antes=projetar(base),mudancas={};
  for(const k of colecoesFinanceiras){
    const indices=new Map(Object.entries(base[k]||{}).filter(([,r])=>r).map(([idx,r])=>[String(r.id),idx]));
    let proximo=0;
    for(const idx of indices.values())if(/^\d+$/.test(idx))proximo=Math.max(proximo,Number(idx)+1);
    const novos=new Map(atual[k].map(r=>[String(r.id),r]));
    exigirIntegro(novos.size===atual[k].length&&new Set(antes[k].map(r=>String(r.id))).size===antes[k].length);
    for(const r of antes[k]){
      const id=String(r.id),n=novos.get(id);
      novos.delete(id);
      if(JSON.stringify(r)===JSON.stringify(n))continue;
      exigirIntegro(!r._integrado&&(!n||k!=='mensalidades'||n.valor===r.valor));
      mudancas['axe_financeiro/'+k+'/'+indices.get(id)]=n||null;
    }
    for(const r of novos.values()){
      exigirIntegro(r.id&&!r._integrado&&!r._virtual&&!String(r.id).startsWith('pp_'));
      mudancas['axe_financeiro/'+k+'/'+proximo++]=r;
    }
  }
  const quantidade=Object.keys(mudancas).length;
  if(!quantidade)return null;
  const versao=(base._edicao?.versao||0)+1;
  exigirIntegro(Number.isSafeInteger(versao)&&versao>0);
  mudancas['axe_financeiro/_edicao']={versao,autor,evento};
  mudancas['auditoria_financeiro/'+evento]={id:evento,entidade:'financeiro',registroId:String(versao),
    acao:'Gravação',descricao:quantidade+' registro(s) alterado(s)',ocorridoEm:{'.sv':'timestamp'},
    usuarioUid:autor,usuarioEmail:'Identificado pelo UID'};
  return mudancas;
}
