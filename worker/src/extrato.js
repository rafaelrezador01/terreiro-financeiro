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

// HIPÓTESE: campos internos de result apenas para dados sintéticos.
// Os caminhos, nomes das operações e parâmetros vêm da OpenAPI pública.
export async function importar(env,send,wait,now=Date.now()){
  const {from,to,inicio,fim}=intervalo(now);
  const conta=env.MCP_ACCOUNT_ID;
  const item=env.MCP_ITEM_ID;
  const same=r=>requireValue(r?.account_id===conta&&r?.item_id===item,'MCP_ESCOPO');
  async function call(op,body){
    if(op!=='status')await wait(600);
    return readMcp(env,send,wait,op,body);
  }
  const state=await call('status',{item});
  requireValue(state.item_id===item&&state.status==='UPDATED','CONEXAO_INDISPONIVEL');
  const filtro={account_ids:[conta]};
  const detail=await call('detail',filtro);
  same(detail);
  requireValue(detail.institution==='PicPay'&&detail.currency==='BRL','MCP_ESCOPO');
  const saldo=await call('balance',filtro);
  same(saldo);
  requireValue(saldo.currency==='BRL');
  const posicao={centavos:cents(saldo.balance),instante:timestamp(saldo.asOf),
    provedor:timestamp(state.updatedAt),from,to};
  const rows=new Map();
  let total;
  for(let page=1;page<=5;page++){
    const res=await call('list',{account_id:conta,from,to,page,page_size:100,detail:'compact'});
    same(res);
    if(page===1)total=res.total;
    requireValue(Number.isSafeInteger(total)&&total>=0&&total<=500,'VOLUME_INVALIDO');
    requireValue(total>0,'EXTRATO_VAZIO');
    requireValue(res.total===total&&res.page===page&&Array.isArray(res.results)&&
      res.results.length===Math.min(100,total-(page-1)*100),'PAGINA_INCOMPLETA');
    for(const t of res.results){
      same(t);
      requireValue(typeof t.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(t.id),'ID_A_REVISAR');
      requireValue(t.currency==='BRL'&&['PENDING','POSTED','REVERSED'].includes(t.status));
      const instante=timestamp(t.date);
      requireValue(instante>=inicio&&instante<fim,'FORA_DA_JANELA');
      const amount=cents(t.amount);
      requireValue(amount!==0);
      const row={instante,original:t.date,centavos:Math.abs(amount),sentido:amount>0?'entrada':'saida',
        estado:t.status,nome:label(t.counterparty),descricao:label(t.description),
        forma:label(t.method),categoria:label(t.category)};
      const key='t_'+t.id;
      if(rows.has(key))requireValue(JSON.stringify(rows.get(key))===JSON.stringify(row),'ID_CONFLITANTE');
      rows.set(key,row);
    }
    if(page*100>=total)break;
  }
  return {posicao,rows};
}
