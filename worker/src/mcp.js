import {somenteCartao} from './leitura-dev.js';
import {fail,Failure} from './errors.js';
import {limitedJSON} from './http.js';
const operations={
  balance:['accounts/balance','openfinance_get_account_balance'],
  list:['transactions/list','openfinance_list_transactions']
};

export async function readMcp(env,send,wait,op,body,timeout=4000){
  if(!Object.hasOwn(operations,op))fail(502,'MCP_ESCOPO');
  const [path,tool]=operations[op];
  const endpoint='https://api.mcp.ai/api/openfinance/'+path;
  for(let attempt=0;attempt<2;attempt++){
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort(),timeout);
    try{
      const response=await send(endpoint,{
        method:'POST',redirect:'manual',signal:abort.signal,
        headers:{Authorization:'Bearer '+env.MCP_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify(body)
      });
      if(response.status!==200){
        void response.body?.cancel().catch(()=>{});
        if([401,403].includes(response.status))fail(502,'MCP_AUTORIZACAO');
        if(response.status===429)fail(429,'MCP_LIMITE');
        if(response.status<500)fail(502,'MCP_RECUSOU');
        if(attempt)fail(502,'MCP_INDISPONIVEL');
      }else{
        const data=await limitedJSON(response,op==='list'?131072:32768,502,'MCP_FORMATO');
        if(data?.ok!==true||data.tool!==tool)fail(502,'MCP_RESPOSTA');
        const result=data.result;
        if(!result||!Array.isArray(result.results))fail(502,'MCP_FORMATO');
        let cartao=false;
        for(const part of [data,result]){
          if(part.warning||part.truncated||part.complete===false||part.error)fail(502,'MCP_AVISO');
          if(part.errors!=null&&(!Array.isArray(part.errors)||part.errors.length))fail(502,'MCP_ERROS_PARCIAIS');
          if(part.provider_incident!=null){
            if(!somenteCartao(part.provider_incident))fail(502,'MCP_AVISO');
            cartao=true;
          }
          if(['LOGIN_ERROR','OUTDATED'].includes(part.status))fail(502,'MCP_REAUTORIZAR');
          if(part.status==='UPDATING')fail(503,'MCP_ATUALIZANDO');
          if(part.item_id!=null&&env.MCP_ITEM_ID&&part.item_id!==env.MCP_ITEM_ID)fail(502,'MCP_ESCOPO');
        }
        return {...result,cartao};
      }
    }catch(e){
      if(abort.signal.aborted)fail(504,'MCP_TIMEOUT');
      if(e instanceof Failure)throw e;
      // Falhas de transporte não confirmam o destino de um redirecionamento.
      fail(502,'MCP_REDE');
    }finally{clearTimeout(timer)}
    await wait(650);
  }
}
