import {deadline,fail,Failure} from './errors.js';
import {planejar,reservarCiclo,concluirCiclo} from '../../agenda.mjs';

export const somenteLeitura=env=>!!env.PICPAY_LEITURA||env.PICPAY_PAINEL_ATIVO==='true';

export function validarSincronizacao(env){
  if(env.SONDA_ATIVA!=='true')fail(503,'SONDA_DESLIGADA');
  if(!env.SYNC_UID||env.SYNC_UID===env.CONC_UID||!env.SYNC_EMAIL||!env.SYNC_PASSWORD||
     !env.FIREBASE_WEB_API_KEY||!env.PICPAY_IMPORTACAO||
     !/^[A-Za-z0-9_-]{1,64}$/.test(env.CONTA_INTERNA||'')||
     !/^[a-f0-9]{64}$/.test(env.PICPAY_VINCULO||''))fail(503,'CONFIGURACAO');
}

async function consultar(env,sonda){
  const resposta=await deadline(env.PICPAY_IMPORTACAO.consultar(env.PICPAY_VINCULO,sonda),40000);
  if(resposta?.ok!==true){
    if([429,502,503,504].includes(resposta?.status)&&/^[A-Z_]{1,60}$/.test(resposta.erro))
      fail(resposta.status,resposta.erro);
    fail(502,'MCP_RESPOSTA');
  }
  if(sonda)return;
  const lote=resposta.lote;
  if(!(lote?.rows instanceof Map)||!lote.rows.size||lote.rows.size>500||
    !Number.isSafeInteger(lote.posicao?.centavos))fail(502,'MCP_FORMATO');
  for(const chave of lote.rows.keys()){
    if(typeof chave!=='string'||!/^t_[A-Za-z0-9_-]{1,128}$/.test(chave))fail(502,'MCP_FORMATO');
  }
  return lote;
}

export async function verificar(env,servico,autor){
  const id=crypto.randomUUID();
  await servico.reserve(id,autor,env.PICPAY_VINCULO);
  let ok=false;
  try{
    await consultar(env,true);
    ok=true;
    return {respostaRecebida:true};
  }finally{
    await servico.finish(id,ok,autor);
  }
}

export async function sincronizar(env,servico,autor,reserva){
  const id=reserva?.id??crypto.randomUUID();
  await servico.reserve(id,autor,env.PICPAY_VINCULO,reserva);
  const ciclo=erro=>reserva?concluirCiclo(reserva,erro,Date.now()):undefined;
  try{
    const lote=await consultar(env,false);
    await servico.publish(id,autor,lote,undefined,ciclo());
    return {consultadas:lote.rows.size};
  }catch(e){
    const motivo=e instanceof Failure?e.code:'GRAVACAO_RECUSADA';
    await servico.publish(id,autor,null,motivo,ciclo(motivo));
    if(!reserva)throw e;
  }
}

export async function agendar(event,env,session){
  if(env.PICPAY_ATIVO!=='true'||env.EXTRATO_ATIVO!=='true'||env.AGENDA_ATIVA!=='true'||
     env.SONDA_ATIVA!=='true'||somenteLeitura(env))return;
  // O relógio do disparo evita pular um ciclo por diferença de alguns milissegundos
  // entre execuções. A reserva do RTDB exige horário recente.
  const agora=event.scheduledTime;
  const atraso=Date.now()-agora;
  if(!Number.isSafeInteger(agora)||atraso < -10000||atraso>45000)return;
  validarSincronizacao(env);
  await session(env,null,async servico=>{
    const {config,estado,fase}=await servico.agenda();
    const plano=planejar(config,estado,env.GIRA_ATIVA==='true'?fase:null,agora);
    if(!plano.executar||!config.autorUid)return;
    const reserva=reservarCiclo(plano,estado,agora,crypto.randomUUID());
    try{
      await sincronizar(env,servico,config.autorUid,reserva);
    }catch(e){
      if(e.code!=='SONDA_INDISPONIVEL')throw e;
    }
  });
}
