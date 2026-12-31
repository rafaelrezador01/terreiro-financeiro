import {importar,consultarSaldo,vinculo} from './extrato.js';
import {Failure,fail} from './errors.js';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Executado apenas na conta fixa do serviço privado. A ponte envia a impressão
// da conta reservada no Firebase e nunca escolhe o destino de uma consulta.
export async function lerLote(env,hash,sonda,send,wait=esperar){
  try{
    const {PICPAY_DEV_CONTA:id,PICPAY_DEV_TOKEN:token}=env;
    if(env.IMPORTACAO_ATIVA!=='true'||!uuid.test(id)||typeof token!=='string'||
       !/^\S{20,512}$/.test(token))fail(503,'CONFIGURACAO');
    if(await vinculo(id)!==hash)fail(502,'MCP_ESCOPO');
    const conta={MCP_ACCOUNT_ID:id,MCP_TOKEN:token};
    if(sonda){
      await consultarSaldo(conta,send,wait);
      return {ok:true};
    }
    return {ok:true,lote:await importar(conta,send,wait)};
  }catch(e){
    return e instanceof Failure?{erro:e.code,status:e.status}:{erro:'MCP_INDISPONIVEL',status:502};
  }
}
