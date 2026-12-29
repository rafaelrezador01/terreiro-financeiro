import {deadline,Failure,fail} from './errors.js';
import {limitedJSON} from './http.js';
import {checkConnection} from './mcp.js';
import {importar,vinculo} from './extrato.js';
import {executar} from '../../conciliacao.mjs';
import {operarGira} from '../../gira.mjs';
const manual=env=>__LOCAL_TEST__&&env.CONCILIACAO_ATIVA==='true';

const origin='https://rafaelrezador01.github.io';
const paths=['/v1/permissoes','/v1/verificar-conexao','/v1/extrato','/v1/atualizar-extrato'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function reply(status,data){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    'Access-Control-Allow-Origin':origin,'Vary':'Origin',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'};
  if(status===429)headers['Retry-After']='60';
  return status===204?new Response(null,{status,headers}):Response.json(data,{status,headers});
}
async function limit(binding,key){
  if(!binding)fail(503,'LIMITADOR_AUSENTE');
  if(!(await binding.limit({key})).success)fail(429,'LIMITE');
}
export function createWorker({session,send,wait=sleep}){
  return {async fetch(req,env){
    try{
      const url=new URL(req.url);
      const gira=url.pathname==='/v1/gira';
      const conciliar=gira||url.pathname==='/v1/conciliacao';
      if((!conciliar&&!paths.includes(url.pathname))||url.search)fail(404,'ROTA_INVALIDA');
      if(req.headers.get('Origin')!==origin)fail(403,'ORIGEM_INVALIDA');
      if(req.method==='OPTIONS')return reply(204);
      if(req.method!=='POST')fail(405,'METODO_INVALIDO');
      if(env.PICPAY_ATIVO!=='true')fail(503,'DESLIGADO');
      await limit(env.POR_IP,req.headers.get('CF-Connecting-IP')||'sem-ip');
      const token=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/.exec(req.headers.get('Authorization')||'')?.[1];
      if(!token||token.length>8192)fail(401,'SESSAO_INVALIDA');
      if(!env.FIREBASE_WEB_API_KEY)fail(503,'CONFIGURACAO');
      const max=gira?32768:conciliar?8192:256;
      if(Number(req.headers.get('Content-Length'))>max)fail(413,'TAMANHO');
      const body=await deadline(limitedJSON(req,max,400,'CORPO_INVALIDO'),2000);
      if(!body||Array.isArray(body)||typeof body!=='object'||(!conciliar&&Object.keys(body).length))fail(400,'CORPO_INVALIDO');
      return await session(env,token,async user=>{
        await limit(env.POR_USUARIO,user.uid);
        if(!await user.permissions('sincronizar'))fail(403,'ACESSO_NEGADO');
        if(url.pathname===paths[0]){
          const [conciliar,desfazer]=await Promise.all(['conciliar','desfazer'].map(user.permissions));
          return reply(200,{sincronizar:true,conciliar,desfazer});
        }
        const atualizar=url.pathname===paths[3];
        if(conciliar||atualizar||url.pathname===paths[2]){
          if(env.EXTRATO_ATIVO!=='true')fail(503,'EXTRATO_DESLIGADO');
          if(!/^[A-Za-z0-9_-]{1,64}$/.test(env.CONTA_INTERNA||''))fail(503,'CONFIGURACAO');
          if(conciliar){
            if(!manual(env))fail(503,'CONCILIACAO_DESLIGADA');
            if(!await user.permissions('conciliar'))fail(403,'ACESSO_NEGADO');
            const escrever=async fn=>{
              const {CONC_UID:uid,CONC_EMAIL:email,CONC_PASSWORD:password}=env;
              if(!uid||uid===env.SYNC_UID||!email||!password)fail(503,'CONFIGURACAO');
              return session(env,null,fn,{uid,email,password});
            };
            if(gira){
              if(!__LOCAL_TEST__||env.GIRA_ATIVA!=='true')fail(503,'GIRA_DESLIGADA');
              const salvarGira=g=>escrever(service=>service.salvarGira(g));
              return reply(200,await operarGira({atual:user.atual,extrato:()=>user.extrato(false),salvarGira},body,user.uid));
            }
            const gravar=(evento,destinos)=>escrever(service=>service.gravar(evento,destinos));
            const associar=evento=>escrever(service=>service.associar(evento));
            const podeDesfazer=await user.permissions('desfazer');
            return reply(200,await executar({...user.livro,gravar,associar},body,user.uid,podeDesfazer));
          }
          if(!atualizar)return reply(200,await user.extrato(manual(env)&&await user.permissions('conciliar')));
          // Remover a trava só depois de confirmar o formato real, com autorização.
          if(!__LOCAL_TEST__)fail(503,'CONTRATO_PENDENTE');
          if(!uuid.test(env.MCP_ACCOUNT_ID))fail(503,'CONFIGURACAO');
        }
        if(env.SONDA_ATIVA!=='true')fail(503,'SONDA_DESLIGADA');
        if(!env.SYNC_UID||!env.SYNC_EMAIL||!env.SYNC_PASSWORD||
          !/^[A-Za-z0-9_-]{1,64}$/.test(env.CONTA_INTERNA||'')||
          !uuid.test(env.MCP_ITEM_ID)||!env.MCP_TOKEN?.trim())fail(503,'CONFIGURACAO');
        return session(env,null,async service=>{
          const id=crypto.randomUUID();
          await service.reserve(id,user.uid,atualizar?await vinculo(env.MCP_ACCOUNT_ID):undefined);
          if(atualizar){
            try{
              const batch=await importar(env,send,wait);
              await service.publish(id,user.uid,batch);
              return reply(200,{consultadas:batch.rows.size});
            }catch(err){
              const code=err instanceof Failure?err.code:'GRAVACAO_RECUSADA';
              await service.publish(id,user.uid,null,code);
              throw err;
            }
          }
          let ok=false;
          try{
            await checkConnection(env,send,wait);
            ok=true;
          }finally{
            await service.finish(id,ok,user.uid);
          }
          return reply(200,{respostaRecebida:true});
        });
      });
    }catch(err){
      return err instanceof Failure?reply(err.status,{erro:err.code}):reply(503,{erro:'DEPENDENCIA_INDISPONIVEL'});
    }
  }};
}
