import {limitedJSON} from './http.js';
import {Failure,fail} from './errors.js';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const decimal=value=>typeof value==='string'&&/^-?\d{1,13}(\.\d{1,2})?$/.test(value);
const base='https://api.mcp.ai/api/openfinance/';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function exigir(valid){
  if(!valid)fail(502,'FORMATO_OU_ESCOPO');
}

// Só o incidente identificado em 30/12/2026. Não classificar por palavras-chave.
// Uma mudança na estrutura ou no escopo exige nova revisão.
export function somenteCartao(aviso){
  const itens=aviso?.incidents;
  if(aviso?.degraded!==true||!Array.isArray(itens)||itens.length!==1||
     aviso.status_page_url!=='https://status.pluggy.ai'||
     Object.keys(aviso).some(k=>!['degraded','note','incidents','status_page_url'].includes(k)))return false;
  const i=itens[0];
  return i?.name==='PicPay - Transações de cartão de crédito não sendo retornada'&&
    i.status==='identified'&&i.impact==='minor'&&
    Object.keys(i).every(k=>['name','status','impact','shortlink'].includes(k));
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
    exigir(!data.warning&&!data.error&&!data.truncated&&!v.warning&&!v.truncated&&!v.error&&
      (data.errors==null||(Array.isArray(data.errors)&&!data.errors.length))&&
      (v.errors==null||(Array.isArray(v.errors)&&!v.errors.length)));
    const avisos=[data.provider_incident,v.provider_incident].filter(a=>a!=null);
    return {v,incidente:avisos.length>0,bloqueio:!avisos.every(somenteCartao)};
  }finally{clearTimeout(timer)}
}

// Não enviar ao painel mensagens, links, identificadores ou dados de contrapartes.
function centavos(raw){
  const [inteiro,fracao='']=raw.replace('-','').split('.');
  return (raw.startsWith('-')?-1:1)*(Number(inteiro)*100+Number(fracao.padEnd(2,'0')));
}
export function diagnostico(env,send,wait=sleep,now=Date.now()){
  return consultar(env,send,wait,now,false);
}
export async function consultarPainel(env,send,wait=sleep,now=Date.now()){
  if(env.PICPAY_PAINEL_ATIVO!=='true')return {estado:'DESLIGADO'};
  return consultar(env,send,wait,now,true);
}
async function consultar(env,send,wait,now,painel){
  const {PICPAY_DEV_TOKEN:token,PICPAY_DEV_CONTA:id}=env;
  if(typeof token!=='string'||!/^\S{20,512}$/.test(token)||!uuid.test(id))return {estado:'DESLIGADO'};
  try{
    // Dias civis atuais de São Paulo (UTC-3), inclusive.
    const dia=n=>new Date(now-10800000-n*86400000).toISOString().slice(0,10);
    const from=dia(29),to=dia(0);
    const saldo=await ler(send,token,'accounts/balance','openfinance_get_account_balance',{account_ids:[id]});
    if(painel&&saldo.bloqueio)return {estado:'ALERTA_PROVEDOR'};
    const [s]=saldo.v.results;
    exigir(saldo.v.results.length===1&&s?.account_id===id&&s.balance?.currencyCode==='BRL'&&
      decimal(s.balance.balance)&&Number.isFinite(Date.parse(s.balance.updateDateTime)));
    await wait(650);
    const extrato=await ler(send,token,'transactions/list','openfinance_list_transactions',
      {account_id:id,from,to,page:1,page_size:5,detail:'compact'});
    if(painel&&extrato.bloqueio)return {estado:'ALERTA_PROVEDOR'};
    const {account,total,page,totalPages,results}=extrato.v;
    exigir(account?.account_id===id&&account.bank==='PicPay'&&account.type==='BANK'&&
      (account.id==null||account.id===id)&&(account.currencyCode==null||account.currencyCode==='BRL')&&
      (account.subtype==null||account.subtype==='CHECKING_ACCOUNT'));
    exigir(page===1&&Number.isSafeInteger(total)&&total>=0&&results.length===Math.min(total,5)&&
      (totalPages===Math.ceil(total/5)||(total===0&&totalPages===1)));
    const inicio=Date.parse(from+'T00:00:00-03:00'),fim=inicio+30*86400000;
    for(const t of results){
      const instante=Date.parse(t?.date);
      exigir(instante>=inicio&&instante<fim&&t.currencyCode==='BRL'&&decimal(t.amount)&&
        t.creditCardMetadata==null&&(t.accountType==null||t.accountType==='BANK')&&
        (t.account_id==null||t.account_id===id)&&['PENDING','POSTED','REVERSED'].includes(t.status)&&
        ((t.type==='DEBIT'&&Number(t.amount)<0)||(t.type==='CREDIT'&&Number(t.amount)>0)));
    }
    if(!painel)return {estado:saldo.incidente||extrato.incidente?'ALERTA_PROVEDOR':'FORMATO_VALIDO'};
    const posicao=Date.parse(s.balance.updateDateTime);
    exigir(posicao>0&&posicao<=now+300000);
    return {estado:'AMOSTRA',from,to,consultado:now,posicao,saldo:centavos(s.balance.balance),
      ...(saldo.incidente||extrato.incidente?{aviso:'CARTAO_CREDITO'}:{}),
      movimentos:results.map(t=>({instante:Date.parse(t.date),valor:centavos(t.amount),estado:t.status}))};
  }catch(e){
    return {estado:e instanceof Failure?e.code:'INDISPONIVEL'};
  }
}
