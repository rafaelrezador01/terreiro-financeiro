import {initializeApp,initializeServerApp,deleteApp,setLogLevel} from '@firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from '@firebase/auth';
import {getDatabase,connectDatabaseEmulator,forceWebSockets,ref,get,set,update,serverTimestamp,goOffline,query,orderByChild,startAt,endBefore,limitToLast} from '@firebase/database';
import {equalTo,limitToFirst} from '@firebase/database';
import {resumo,visaoFinanceira} from '../../conciliacao.mjs';
import {planejar} from '../../agenda.mjs';
import {intervalo} from './extrato.js';
import {deadline,fail} from './errors.js';

setLogLevel('silent');
forceWebSockets();
const project=__LOCAL_TEST__?'demo-tuluca':'tuluca---financeiro';
const databaseURL='https://'+project+'-default-rtdb.firebaseio.com';
function denied(err){return /permission.denied/i.test(String(err?.code)+' '+String(err?.message))}
export async function session(env,token,fn,conciliador){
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
      const cred=conciliador||{email:env.SYNC_EMAIL,password:env.SYNC_PASSWORD,uid:env.SYNC_UID};
      await deadline(signInWithEmailAndPassword(auth,cred.email,cred.password),4000);
      if(auth.currentUser?.uid!==cred.uid)fail(503,'SERVICO_INVALIDO');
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
    const manual=acct+'manual/';
    const ler=async path=>(await deadline(get(ref(db,acct+path)),3500)).val();
    async function agenda(){
      const [config,estado,fase]=await Promise.all(['agenda/config','agenda/estado','giras/atual/fase'].map(ler));
      return {config,estado,fase};
    }
    const atual=()=>ler('giras/atual');
    const livro={
      movimento:id=>ler('extrato/movimentos/'+id),
      ficha:id=>ler('manual/fichas/'+id),
      destino:key=>ler('manual/destinos/'+key),
      async ajuda(id){
        const regras=await ler('manual/regras');
        if(regras?.ativa!==true)return null;
        const pagador=await deadline(get(query(ref(db,manual+'pagadores/'+id),
          orderByChild('versao'),limitToLast(1))),3500);
        let versao=0,trabalhadorId='';
        pagador.forEach(c=>{({versao,trabalhadorId}=c.val())});
        return {regras,versao,trabalhadorId};
      },
      async registro(tipo,id){
        const snap=await deadline(get(query(ref(db,'axe_financeiro/'+tipo),
          orderByChild('id'),equalTo(id),limitToFirst(2))),3500);
        if(snap.size!==1)return null;
        let result;
        snap.forEach(c=>{result={reg:c.val(),indice:c.key}});
        return result;
      },
      async historico(id,antes){
        const snap=await deadline(get(query(ref(db,manual+'historico/'+id),
          orderByChild('versao'),endBefore(antes),limitToLast(10))),3500);
        const eventos=[];
        snap.forEach(c=>{eventos.unshift(c.val())});
        return eventos;
      }
    };
    if(conciliador)return await fn({
      async salvarGira(registro){
        const key='historico/v_'+registro.versao;
        try{await deadline(update(ref(db,acct+'giras'),{atual:registro,[key]:registro}),6000)}
        catch(err){if(denied(err))fail(409,'REVISAR');throw err}
      },
      async associar(evento){
        const path=manual+'pagadores/'+evento.id+'/v_'+evento.versao;
        try{await deadline(set(ref(db,path),{...evento,quando:serverTimestamp()}),3500)}
        catch(err){if(denied(err))fail(409,'REVISAR');throw err}
      },
      async gravar(evento,destinos){
        const ev=crypto.randomUUID(),{id,depois}=evento;
        const changes={
          ['fichas/'+id]:{...depois,evento:ev},
          ['historico/'+id+'/'+ev]:{...evento,quando:serverTimestamp()}
        };
        for(const [key,saldo] of Object.entries(destinos))changes['destinos/'+key]={...saldo,id,evento:ev};
        const patch=Object.fromEntries(Object.entries(changes).map(([k,v])=>[manual+k,v]));
        patch[manual+'revisao']=ev;
        patch['axe_financeiro/baixasIntegradas/'+depois.referencia]={...visaoFinanceira(depois),evento:ev};
        try{await deadline(update(ref(db),patch),6000)}
        catch(err){if(denied(err))fail(409,'REVISAR');throw err}
      }
    });
    async function extrato(conciliar){
      const {inicio,fim,from,to}=intervalo();
      const root=acct+'extrato/';
      const revisao=conciliar?await ler('manual/revisao'):null;
      const [p,m,h,fichas]=await deadline(Promise.all([
        get(ref(db,root+'posicao')),
        get(query(ref(db,root+'movimentos'),orderByChild('instante'),startAt(inicio),endBefore(fim),limitToLast(501))),
        get(query(ref(db,root+'historico'),orderByChild('instante'),limitToLast(10))),
        conciliar?get(query(ref(db,manual+'fichas'),orderByChild('instante'),startAt(inicio),endBefore(fim),limitToLast(501))):null
      ]),6000);
      const movimentos=[],historico=[];
      m.forEach(child=>{
        const row=child.val(),id=child.key;
        movimentos.unshift({...row,id,...(conciliar?resumo(row,fichas.child(id).val()):{})});
      });
      h.forEach(child=>{historico.unshift(child.val())});
      const extra=conciliar?{revisao:revisao||''}:{};
      if(conciliar&&fichas.size>500)fail(409,'REVISAR');
      if(__LOCAL_TEST__&&conciliar&&env.GIRA_ATIVA==='true'){
        extra.gira=await atual();
        extra.fechamentos=[];
        const ultimas=await deadline(get(query(ref(db,acct+'giras/historico'),
          orderByChild('versao'),limitToLast(10))),3500);
        ultimas.forEach(c=>{if(c.val().fase==='fechada')extra.fechamentos.unshift(c.val())});
      }
      if(__LOCAL_TEST__&&env.AGENDA_ATIVA==='true'){
        const {config,estado,fase}=await agenda();
        extra.agenda={...planejar(config,estado,fase,Date.now()),limite:config?.limite,erro:estado?.erro};
      }
      return {from,to,posicao:p.val(),movimentos:movimentos.slice(0,500),limitado:movimentos.length>500,historico,...extra};
    }
    return await fn(token?{uid:auth.currentUser.uid,permissions,extrato,livro,atual}:{
      agenda,
      async reserve(id,autorUid,vinculo,reserva){
        try{
          const ultimaSonda={id,autorUid,instante:serverTimestamp(),...(vinculo?{vinculo}:{})};
          if(reserva)await deadline(update(ref(db,acct),{ultimaSonda,'agenda/estado':reserva}),3000);
          else await deadline(set(ref(db,acct+'ultimaSonda'),ultimaSonda),3000);
        }catch(err){
          if(denied(err))fail(429,'SONDA_INDISPONIVEL');
          throw err;
        }
      },
      async publish(id,autorUid,batch,reason,ciclo){
        const changes={};
        if(ciclo)changes['agenda/estado']=ciclo;
        const evento={instante:serverTimestamp(),estado:batch?'ok':'erro',quantidade:batch?.rows.size||0,origem:ciclo?.tipo||'manual'};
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
