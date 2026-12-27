import {initializeApp,initializeServerApp,deleteApp,setLogLevel} from '@firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from '@firebase/auth';
import {getDatabase,connectDatabaseEmulator,forceWebSockets,ref,get,set,serverTimestamp,goOffline} from '@firebase/database';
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
    return await fn(token?{uid:auth.currentUser.uid,permissions}:{
      async reserve(id,autorUid){
        try{
          await deadline(set(ref(db,acct+'ultimaSonda'),{id,autorUid,instante:serverTimestamp()}),3000);
        }catch(err){
          if(denied(err))fail(429,'SONDA_INDISPONIVEL');
          throw err;
        }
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
