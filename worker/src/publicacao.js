export function alteracoesExtrato(id,autorUid,batch,reason,ciclo,serverTimestamp){
  const changes={};
  if(ciclo)changes['agenda/estado']=ciclo;
  const evento={instante:serverTimestamp(),estado:batch?'ok':'erro',quantidade:batch?.rows.size||0,origem:ciclo?.tipo||'manual'};
  if(batch){
    changes['extrato/posicao']={...batch.posicao,sucesso:serverTimestamp(),lote:id};
    for(const [key,row] of batch.rows)changes['extrato/movimentos/'+key]=row;
  }else evento.motivo=reason;
  changes['extrato/historico/'+id]=evento;
  changes['sondas/'+id]={autorUid,estado:evento.estado,instante:serverTimestamp()};
  return changes;
}
