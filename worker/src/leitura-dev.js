import {limitedJSON} from './http.js';
import {Failure,fail} from './errors.js';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const decimal=value=>typeof value==='string'&&/^-?\d{1,13}(\.\d{1,2})?$/.test(value);
const base='https://api.mcp.ai/api/openfinance/';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function exigir(valid){
  if(!valid)fail(502,'FORMATO_OU_ESCOPO');
}

async function ler(send,token,path,tool,body){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const r=await send(base+path,{
      method:'POST',redirect:'manual',signal:controller.signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Cache-Control':'no-store'},
      body:JSON.stringify(body)
    });
    if(r.status!==200){
      void r.body?.cancel().catch(()=>{});
      fail(502,r.status===429?'LIMITE':([401,403].includes(r.status)?'AUTORIZACAO':'INDISPONIVEL'));
    }
    const data=await limitedJSON(r,65536,502,'RESPOSTA_INVALIDA');
    const v=data?.result;
    exigir(data?.ok===true&&data.tool===tool&&v&&Array.isArray(v.results));
    exigir(!data.warning&&!data.error&&!v.warning&&!v.truncated&&!v.error&&
      (v.errors==null||(Array.isArray(v.errors)&&!v.errors.length)));
    return {v,incidente:Boolean(data.provider_incident||v.provider_incident)};
  }finally{clearTimeout(timer)}
}

// Valida a amostra em memória. Não disponibiliza dados para conciliação ou gravação.
export async function diagnostico(env,send,wait=sleep,now=Date.now()){
  const {PICPAY_DEV_TOKEN:token,PICPAY_DEV_CONTA:id}=env;
  if(typeof token!=='string'||!/^\S{20,512}$/.test(token)||!uuid.test(id))return {estado:'DESLIGADO'};
  try{
    // Dias civis atuais de São Paulo (UTC-3), inclusive.
    const dia=n=>new Date(now-10800000-n*86400000).toISOString().slice(0,10);
    const from=dia(29),to=dia(0);
    const saldo=await ler(send,token,'accounts/balance','openfinance_get_account_balance',{account_ids:[id]});
    const [s]=saldo.v.results;
    exigir(saldo.v.results.length===1&&s?.account_id===id&&s.balance?.currencyCode==='BRL'&&
      decimal(s.balance.balance)&&Number.isFinite(Date.parse(s.balance.updateDateTime)));
    await wait(650);
    const extrato=await ler(send,token,'transactions/list','openfinance_list_transactions',
      {account_id:id,from,to,page:1,page_size:5,detail:'compact'});
    const {account,total,page,totalPages,results}=extrato.v;
    exigir(account?.account_id===id&&account.bank==='PicPay'&&account.type==='BANK'&&
      (account.id==null||account.id===id)&&(!account.currencyCode||account.currencyCode==='BRL'));
    exigir(page===1&&Number.isSafeInteger(total)&&total>=0&&results.length===Math.min(total,5)&&
      (totalPages===Math.ceil(total/5)||(total===0&&totalPages===1)));
    const inicio=Date.parse(from+'T00:00:00-03:00'),fim=inicio+30*86400000;
    for(const t of results){
      const instante=Date.parse(t?.date);
      exigir(instante>=inicio&&instante<fim&&t.currencyCode==='BRL'&&decimal(t.amount)&&
        (t.account_id==null||t.account_id===id)&&['PENDING','POSTED','REVERSED'].includes(t.status)&&
        ((t.type==='DEBIT'&&Number(t.amount)<0)||(t.type==='CREDIT'&&Number(t.amount)>0)));
    }
    return {estado:saldo.incidente||extrato.incidente?'ALERTA_PROVEDOR':'FORMATO_VALIDO'};
  }catch(e){
    return {estado:e instanceof Failure?e.code:'INDISPONIVEL'};
  }
}
