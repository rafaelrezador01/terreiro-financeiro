import {fail} from './errors.js';
import {session} from './firebase.js';

// Firebase valida o token. As regras publicadas avaliam cada leitura com o
// mesmo token, inclusive depois de revogações ocorridas durante a sessão.
export async function sessaoManual(env,token,executar,credencial){
  if(!token)return session(env,token,executar,credencial);
  const auth=__LOCAL_TEST__?'http://127.0.0.1:19199/identitytoolkit.googleapis.com':'https://identitytoolkit.googleapis.com';
  const resposta=await fetch(auth+'/v1/accounts:lookup?key='+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(4000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})
  });
  if(!resposta.ok)fail(resposta.status===400||resposta.status===401?401:503,'SESSAO_INVALIDA');
  const conta=(await resposta.json()).users?.[0];
  if(!conta?.localId||conta.disabled)fail(401,'SESSAO_INVALIDA');
  const base=__LOCAL_TEST__?'http://127.0.0.1:19104':'https://tuluca---financeiro-default-rtdb.firebaseio.com';
  async function permissions(acao){
    const url=new URL(base+'/picpay/autorizacoes/'+acao+'.json');
    url.searchParams.set('auth',token);
    if(__LOCAL_TEST__)url.searchParams.set('ns','demo-tuluca-default-rtdb');
    const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(3500)});
    if(r.status===401||r.status===403)return false;
    if(!r.ok)fail(503,'DEPENDENCIA_INDISPONIVEL');
    return await r.json()===true;
  }
  return executar({uid:conta.localId,permissions,comDados:fn=>session(env,token,fn)});
}
