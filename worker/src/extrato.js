import {fail} from './errors.js';
import {readMcp} from './mcp.js';

const dia=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export function intervalo(now=Date.now()){
  const to=dia.format(now);
  const from=new Date(Date.parse(to+'T00:00:00Z')-29*86400000).toISOString().slice(0,10);
  // Janela atual de São Paulo (UTC−3). Não usar para converter históricos de horário de verão.
  return {from,to,inicio:Date.parse(from+'T00:00:00-03:00'),fim:Date.parse(to+'T00:00:00-03:00')+86400000};
}
function requireValue(ok,code='MCP_FORMATO'){if(!ok)fail(502,code)}
function cents(raw){
  requireValue(typeof raw==='string'&&/^-?\d{1,13}(\.\d{1,2})?$/.test(raw));
  const [inteiro,fracao='']=raw.replace('-','').split('.');
  return (raw.startsWith('-')?-1:1)*(Number(inteiro)*100+Number(fracao.padEnd(2,'0')));
}
function timestamp(iso){
  requireValue(typeof iso==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(iso));
  const t=Date.parse(iso);
  requireValue(Number.isFinite(t)&&t>0&&new Date(iso.slice(0,10)+'T00:00:00Z').toISOString().startsWith(iso.slice(0,10)));
  return t;
}
function label(raw){
  if(raw==null)return '';
  requireValue(typeof raw==='string');
  return raw.replace(/[\x00-\x1f\u202a-\u202e]/g,' ')
    .replace(/[\w.+-]+@[\w.-]+/g,'…').replace(/\d(?:[. /-]*\d){9,}/g,'…').trim().slice(0,120);
}
export async function vinculo(account){
  const bytes=new TextEncoder().encode('PicPay:'+account.toLowerCase());
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}

function checkAccount(account,id,item){
  requireValue(account?.account_id===id&&account.bank==='PicPay'&&account.type==='BANK','MCP_ESCOPO');
  if(account.id!=null)requireValue(account.id===id,'MCP_ESCOPO');
  if(account.subtype!=null)requireValue(account.subtype==='CHECKING_ACCOUNT','MCP_ESCOPO');
  if(account.item_id!=null&&item)requireValue(account.item_id===item,'MCP_ESCOPO');
  if(account.currencyCode!=null)requireValue(account.currencyCode==='BRL','MCP_ESCOPO');
}
function position(response,conta,from,to){
  const results=response.results;
  requireValue(Array.isArray(results)&&results.length===1&&results[0]?.account_id===conta,'MCP_ESCOPO');
  requireValue(!results[0].warning&&results[0].realtime!==false&&!results[0].error,'MCP_AVISO');
  const balance=results[0].balance;
  requireValue(balance?.currencyCode==='BRL','MCP_ESCOPO');
  const instante=timestamp(balance.updateDateTime);
  // A posição é o próprio balance. Os componentes não entram na soma.
  const result={centavos:cents(balance.balance),instante,provedor:instante,from,to};
  if(balance.blockedBalance!=null)result.bloqueadoCentavos=cents(balance.blockedBalance);
  if(balance.automaticallyInvestedBalance!=null)result.aplicadoCentavos=cents(balance.automaticallyInvestedBalance);
  return result;
}

export async function consultarSaldo(env,send,wait,now=Date.now()){
  const {from,to}=intervalo(now);
  const conta=env.MCP_ACCOUNT_ID;
  const saldo=await readMcp(env,send,wait,'balance',{account_ids:[conta]});
  const posicao=position(saldo,conta,from,to);
  requireValue(posicao.provedor<=now+300000,'MCP_FORMATO');
  if(saldo.cartao)posicao.aviso='CARTAO_CREDITO';
  return posicao;
}

export async function importar(env,send,wait,now=Date.now()){
  const {from,to,inicio,fim}=intervalo(now);
  const conta=env.MCP_ACCOUNT_ID;
  let item=env.MCP_ITEM_ID;
  const posicao=await consultarSaldo(env,send,wait,now);
  const rows=new Map();
  let total;
  for(let page=1;page<=5;page++){
    await wait(650);
    const res=await readMcp(env,send,wait,'list',{account_id:conta,from,to,page,page_size:100,detail:'compact'});
    checkAccount(res.account,conta,item);
    item??=res.account.item_id;
    if(res.cartao)posicao.aviso='CARTAO_CREDITO';
    if(page===1)total=res.total;
    requireValue(Number.isSafeInteger(total)&&total>=0&&total<=500,'VOLUME_INVALIDO');
    requireValue(total>0,'EXTRATO_VAZIO');
    requireValue(res.total===total&&res.page===page&&res.totalPages===Math.ceil(total/100)&&Array.isArray(res.results)&&
      res.results.length===Math.min(100,total-(page-1)*100),'PAGINA_INCOMPLETA');
    for(const t of res.results){
      requireValue(t&&typeof t==='object');
      requireValue(!t.scheduled&&!t.warning&&!t.error&&t.creditCardMetadata==null&&
        (t.accountType==null||t.accountType==='BANK'),'MCP_ESCOPO');
      if(t.account_id!=null)requireValue(t.account_id===conta,'MCP_ESCOPO');
      if(t.item_id!=null)requireValue(t.item_id===item,'MCP_ESCOPO');
      requireValue(typeof t.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(t.id),'ID_A_REVISAR');
      requireValue(t.currencyCode==='BRL'&&['PENDING','POSTED','REVERSED'].includes(t.status));
      const instante=timestamp(t.date);
      requireValue(instante>=inicio&&instante<fim,'FORA_DA_JANELA');
      const amount=cents(t.amount);
      requireValue((t.type==='DEBIT'&&amount<0)||(t.type==='CREDIT'&&amount>0),'SENTIDO_INVALIDO');
      // paymentData pode conter documentos. Não inferir contraparte nem copiar o objeto.
      const row={instante,original:t.date,centavos:Math.abs(amount),sentido:amount>0?'entrada':'saida',
        estado:t.status,nome:'',descricao:label(t.description),
        forma:label(t.operationType),categoria:label(t.category)};
      const key='t_'+t.id;
      if(rows.has(key))requireValue(JSON.stringify(rows.get(key))===JSON.stringify(row),'ID_CONFLITANTE');
      rows.set(key,row);
    }
    if(page*100>=total)break;
  }
  requireValue(rows.size===total,'PAGINA_INCOMPLETA');
  return {posicao,rows};
}
