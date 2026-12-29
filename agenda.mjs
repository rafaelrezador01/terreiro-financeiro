// Relógio de São Paulo. Cada disparo reúne conferência e atualização vencidas.
const minuto=60000;
const calendario=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'});
const horaLocal=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'});
const entre=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
export function planejar(config,estado,fase,agora){
  if(config?.ativa!==true)return {pausa:'Desativada'};
  const {normal,gira,hora,limite}=config;
  if(!entre(normal,60,1440)||!entre(gira,10,normal)||!entre(hora,0,23)||!entre(limite,1,144))
    return {pausa:'Configuração inválida'};
  const dia=calendario.format(agora);
  const e=estado||{},usadas=e.dia===dia?e.usadas:0;
  if(e.bloqueio)return {pausa:'Revisar autorização bancária',usadas};
  if(usadas>=limite)return {pausa:'Limite diário atingido',usadas};
  const intervalo=fase==='aberta'?gira:normal;
  const diaria=Number(horaLocal.format(agora))>=hora&&e.conferencia!==dia;
  const rotina=(e.ultima||0)+intervalo*minuto;
  const alvo=Date.parse(dia+'T'+String(hora).padStart(2,'0')+':00:00-03:00');
  const proxima=Math.max(e.aguardar||0,Math.min(rotina,diaria?agora:e.conferencia===dia?alvo+86400000:alvo));
  return {dia,usadas,intervalo,diaria,proxima:Math.max(agora,proxima),executar:agora>=proxima};
}

export function reservarCiclo(plano,anterior,agora,id){
  return {id,dia:plano.dia,usadas:plano.usadas+1,ultima:agora,
    conferencia:anterior?.conferencia||'',tipo:plano.diaria?'conferencia':'rotina',
    falhas:anterior?.falhas||0,aguardar:agora+10*minuto,resultado:'executando'};
}

export function concluirCiclo(reserva,erro,agora){
  if(!erro)return {...reserva,resultado:'ok',falhas:0,aguardar:0,
    conferencia:reserva.tipo==='conferencia'?reserva.dia:reserva.conferencia};
  const falhas=Math.min(5,reserva.falhas+1);
  const bloqueio=['MCP_AUTORIZACAO','MCP_REAUTORIZAR','MCP_ESCOPO'].includes(erro);
  const espera=Math.max(erro==='MCP_LIMITE'?60:10,10*2**(falhas-1));
  return {...reserva,resultado:'erro',erro,bloqueio,falhas,aguardar:agora+espera*minuto};
}

export function alertas(dados,agora){
  const avisos=[],p=dados.posicao,h=dados.historico?.[0];
  if(!p)avisos.push('Sem posição bancária. O fechamento ficará provisório.');
  else if(agora-p.provedor>60*minuto)avisos.push('Posição do provedor com mais de uma hora. Confira a atualização.');
  if(dados.limitado)avisos.push('Extrato incompleto. Confira os movimentos fora da lista.');
  if(h?.estado==='erro')avisos.push('A última consulta falhou. A posição anterior foi preservada.');
  if(dados.agenda?.pausa)avisos.push('Agenda · '+dados.agenda.pausa);
  else if(dados.agenda?.erro)avisos.push('Falha na rotina. A próxima tentativa respeitará o intervalo de espera.');
  const revisar=dados.movimentos.filter(m=>m.situacao==='Em análise'||m.situacao==='Parcial').length;
  const pendentes=dados.movimentos.filter(m=>m.estado==='POSTED'&&['Pendente','Revertido'].includes(m.situacao)).length;
  if(revisar)avisos.push('Parciais ou em análise · '+revisar);
  if(pendentes)avisos.push('Movimentos confirmados aguardando classificação · '+pendentes);
  return avisos;
}
