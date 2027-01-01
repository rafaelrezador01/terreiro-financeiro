import {fail} from './errors.js';
import {alteracoesExtrato} from './publicacao.js';

const projeto=__LOCAL_TEST__?'demo-tuluca':'tuluca---financeiro';
const banco=__LOCAL_TEST__?'http://127.0.0.1:19104':'https://'+projeto+'-default-rtdb.firebaseio.com';
const identidade=(__LOCAL_TEST__?'http://127.0.0.1:19199/identitytoolkit.googleapis.com':'https://identitytoolkit.googleapis.com')+'/v1/accounts:signInWithPassword';

export async function sessaoAgenda(env,token,executar){
  const login=await fetch(identidade+'?key='+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(4000),
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:env.SYNC_EMAIL,password:env.SYNC_PASSWORD,returnSecureToken:true})
  });
  if(!login.ok)fail(503,'SERVICO_INVALIDO');
  const {localId,idToken}=await login.json();
  if(localId!==env.SYNC_UID||!idToken)fail(503,'SERVICO_INVALIDO');
  async function acessar(path,changes){
    const url=new URL(banco+'/picpay/contas/'+env.CONTA_INTERNA+(path?'/'+path:'')+'.json');
    url.searchParams.set('auth',idToken);
    if(__LOCAL_TEST__)url.searchParams.set('ns',projeto+'-default-rtdb');
    if(changes)url.searchParams.set('print','silent');
    const r=await fetch(url,{method:changes?'PATCH':'GET',redirect:'manual',
      signal:AbortSignal.timeout(changes?6000:3500),headers:{'Content-Type':'application/json'},
      body:changes?JSON.stringify(changes):undefined});
    if(!r.ok)fail(r.status===401||r.status===403?403:502,'GRAVACAO_RECUSADA');
    if(!changes)return r.json();
  }
  const tempo=()=>({'.sv':'timestamp'});
  return executar({
    async agenda(){
      const [config,estado,fase]=await Promise.all([acessar('agenda/config'),acessar('agenda/estado'),
        env.GIRA_ATIVA==='true'?acessar('giras/atual/fase'):null]);
      return {config,estado,fase};
    },
    async reserve(id,autorUid,vinculo,reserva){
      try{await acessar('',{ultimaSonda:{id,autorUid,vinculo,instante:tempo()},'agenda/estado':reserva})}
      catch(e){if(e.status===403)fail(429,'SONDA_INDISPONIVEL');throw e}
    },
    publish(id,autorUid,batch,reason,ciclo){
      return acessar('',alteracoesExtrato(id,autorUid,batch,reason,ciclo,tempo));
    }
  });
}
