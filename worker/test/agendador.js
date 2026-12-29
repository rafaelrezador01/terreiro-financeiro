// Importado exclusivamente pelo Worker local. Não existe caminho para o Banco MCP real.
import {session} from '../src/firebase.js';
import {importar,vinculo} from '../src/extrato.js';
import {Failure} from '../src/errors.js';
import {planejar,reservarCiclo,concluirCiclo} from '../../agenda.mjs';

export async function agendador(event,env){
  if(!__LOCAL_TEST__||!env.FAKE||env.AGENDA_ATIVA!=='true'||env.PICPAY_ATIVO!=='true'||
    env.EXTRATO_ATIVO!=='true'||env.SONDA_ATIVA!=='true'||!/^[a-zA-Z0-9_-]{1,64}$/.test(env.CONTA_INTERNA))return;
  const agora=Date.now();
  if(!Number.isSafeInteger(event.scheduledTime)||Math.abs(agora-event.scheduledTime)>300000)return;
  return session(env,null,async servico=>{
    const {config,estado,fase}=await servico.agenda();
    const plano=planejar(config,estado,fase,agora);
    if(!plano.executar||!config.autorUid)return;
    const id=crypto.randomUUID(),reserva=reservarCiclo(plano,estado,agora,id);
    try{
      await servico.reserve(id,config.autorUid,await vinculo(env.MCP_ACCOUNT_ID),reserva);
    }catch(e){
      if(e.code==='SONDA_INDISPONIVEL')return;
      throw e;
    }
    let batch,erro;
    try{
      batch=await importar(env,(url,init)=>env.FAKE.fetch(url,init),
        ms=>new Promise(resolve=>setTimeout(resolve,ms)),agora);
    }catch(e){erro=e instanceof Failure?e.code:'FALHA_LOCAL'}
    await servico.publish(id,config.autorUid,batch,erro,concluirCiclo(reserva,erro,Date.now()));
  });
}
