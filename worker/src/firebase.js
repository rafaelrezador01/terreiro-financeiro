import {initializeApp,initializeServerApp,deleteApp,setLogLevel} from '@firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from '@firebase/auth';
import {getDatabase,connectDatabaseEmulator,forceWebSockets,ref,get,set,update,serverTimestamp,goOffline,query,orderByChild,startAt,endBefore,limitToLast} from '@firebase/database';
import {intervalo} from './extrato.js';
import {deadline,fail} from './errors.js';

setLogLevel('silent');
forceWebSockets();
const project=__LOCAL_TEST__?'demo-tuluca':'tuluca---financeiro';
const databaseURL='https://'+project+'-default-rtdb.firebaseio.com';
function denied(err){return /permission.denied/i.test(String(err?.code)+' '+String(err?.message))}
export async function session(env,token,fn){
  const scope=crypto.randomUUID();
  const options={projectId:project,apiKey:env.FIREBASE_WEB_API_KEY,databaseURL,requestScope:scope};
  // Isolar caches e conexões de cada solicitação, mesmo com logins simultâneos.
  let app;
  if(token){
    try{app=initializeServerApp(options,{authIdToken:token,automaticDataCollectionEnabled:false})}
    catch{fail(401,'SESSAO_INVALIDA')}
  }else{
    app=initializeApp(options,{name:scope,automaticDataCollectionEnabled:false});
  }
  let db;
  try{
    const auth=initializeAuth(app,{persistence:inMemoryPersistence});
    if(__LOCAL_TEST__)connectAuthEmulator(auth,'http://127.0.0.1:19199',{disableWarnings:true});
    if(token){
      await deadline(auth.authStateReady(),4000);
      if(!auth.currentUser)fail(401,'SESSAO_INVALIDA');
    }else{
      await deadline(signInWithEmailAndPassword(auth,env.SYNC_EMAIL,env.SYNC_PASSWORD),4000);
      if(auth.currentUser?.uid!==env.SYNC_UID)fail(503,'SERVICO_INVALIDO');
    }
    db=getDatabase(app);
    if(__LOCAL_TEST__)connectDatabaseEmulator(db,'127.0.0.1',19104);
    const acct='picpay/contas/'+env.CONTA_INTERNA+'/';
    const permissions=async action=>{
      try{
        const result=await deadline(get(ref(db,'picpay/autorizacoes/'+action)),3500);
        return result.val()===true;
      }catch(err){if(denied(err))return false;throw err}
    };
    async function extrato(){
      const {inicio,fim,from,to}=intervalo();
      const root=acct+'extrato/';
      const [p,m,h]=await deadline(Promise.all([
        get(ref(db,root+'posicao')),
        get(query(ref(db,root+'movimentos'),orderByChild('instante'),startAt(inicio),endBefore(fim),limitToLast(501))),
        get(query(ref(db,root+'historico'),orderByChild('instante'),limitToLast(10)))
      ]),6000);
      const movimentos=[],historico=[];
      m.forEach(child=>{movimentos.unshift(child.val())});
      h.forEach(child=>{historico.unshift(child.val())});
      return {from,to,posicao:p.val(),movimentos:movimentos.slice(0,500),limitado:movimentos.length>500,historico};
    }
    return await fn(token?{uid:auth.currentUser.uid,permissions,extrato}:{
      async reserve(id,autorUid,vinculo){
        try{
          await deadline(set(ref(db,acct+'ultimaSonda'),{id,autorUid,instante:serverTimestamp(),...(vinculo?{vinculo}:{})}),3000);
        }catch(err){
          if(denied(err))fail(429,'SONDA_INDISPONIVEL');
          throw err;
        }
      },
      async publish(id,autorUid,batch,reason){
        const changes={};
        const evento={instante:serverTimestamp(),estado:batch?'ok':'erro',quantidade:batch?.rows.size||0};
        if(batch){
          changes['extrato/posicao']={...batch.posicao,sucesso:serverTimestamp(),lote:id};
          for(const [key,row] of batch.rows)changes['extrato/movimentos/'+key]=row;
        }else evento.motivo=reason;
        changes['extrato/historico/'+id]=evento;
        changes['sondas/'+id]={autorUid,estado:evento.estado,instante:serverTimestamp()};
        await deadline(update(ref(db,acct),changes),6000);
      },
      async finish(id,ok,autorUid){
        await deadline(set(ref(db,acct+'sondas/'+id),{autorUid,estado:ok?'ok':'erro',instante:serverTimestamp()}),3000);
      }
    });
  }finally{
    if(db)goOffline(db);
    await deleteApp(app);
  }
}
