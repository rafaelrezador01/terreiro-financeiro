import {fail,Failure} from './errors.js';
import {limitedJSON} from './http.js';
const endpoint='https://api.mcp.ai/api/openfinance/connections/status';

// Apenas consulta de estado por item fixo. Nunca chama sync nem devolve o corpo.
export async function checkConnection(env,send,wait,timeout=4000){
  for(let attempt=0;attempt<2;attempt++){
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort(),timeout);
    try{
      const response=await send(endpoint,{
        method:'POST',redirect:'manual',signal:abort.signal,
        headers:{Authorization:'Bearer '+env.MCP_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify({item:env.MCP_ITEM_ID})
      });
      if(response.status!==200){
        void response.body?.cancel().catch(()=>{});
        if([401,403].includes(response.status))fail(502,'MCP_AUTORIZACAO');
        if(response.status===429)fail(429,'MCP_LIMITE');
        if(response.status<500)fail(502,'MCP_RECUSOU');
        if(attempt)fail(502,'MCP_INDISPONIVEL');
      }else{
        const data=await limitedJSON(response,32768,502,'MCP_FORMATO');
        if(data?.ok!==true||data.tool!=='openfinance_get_item_status')fail(502,'MCP_RESPOSTA');
        // A especificação pública não define os campos internos de result.
        // Um envelope reconhecido não comprova consentimento nem saldo atualizado.
        if(!data.result||typeof data.result!=='object'||Array.isArray(data.result)||
          !Object.keys(data.result).length)fail(502,'MCP_FORMATO');
        if(data.warning||data.result.warning)fail(502,'MCP_AVISO');
        // Hipótese de formato até confirmação controlada do payload REST.
        if(['LOGIN_ERROR','OUTDATED'].includes(data.result.status))fail(502,'MCP_REAUTORIZAR');
        if(data.result.status==='UPDATING')fail(503,'MCP_ATUALIZANDO');
        if('error' in data.result)fail(502,'MCP_RESPOSTA');
        if('item_id' in data.result&&data.result.item_id!==env.MCP_ITEM_ID)fail(502,'MCP_ESCOPO');
        return;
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
