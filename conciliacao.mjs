// Mesmo cálculo no Worker e na prévia offline. A autorização e a gravação
// pertencem ao servidor. Nenhum valor monetário é aceito em ponto flutuante.
import {fail} from './worker/src/errors.js';

export const tipos={
  lancamentos:'Vincular lançamento existente',mensalidades:'Mensalidade',
  devedores:'Dívida ou cantina',doacao:'Doação com evidência',
  receita:'Nova receita',despesa:'Nova despesa',
  transferencia:'Transferência interna',estorno:'Estorno bancário'
};
export const fontes=['lancamentos','mensalidades','devedores'];
const entrada=['mensalidades','devedores','doacao','receita'];
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const chave=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(s);
const simples=s=>typeof s==='string'&&s.trim().length>=3&&s.length<=140&&
  !/[\x00-\x1f\x7f\u202a-\u202e]|[\w.+-]+@[\w.-]+|\d(?:[. /-]*\d){9,}/.test(s);
const campos=(v,lista)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>lista.includes(k));
function validar(ok){if(!ok)fail(400,'DADOS_INVALIDOS')}
function conferir(ok){if(!ok)fail(409,'REVISAR')}
export function valorOriginal(reg){
  const match=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(reg?.valor));
  const n=match?Number(match[1]+(match[2]||'').padEnd(2,'0')):0;
  return natural(n)?n:0;
}
export function elegivel(tipo,reg,sentido){
  if(reg?._virtual||String(reg?.id).startsWith("pp_")||!chave(reg?.id)||!valorOriginal(reg))return false;
  if(tipo==='lancamentos')return reg.status==='confirmado'&&reg.tipo===(sentido==='entrada'?'receita':'despesa');
  return sentido==='entrada'&&reg.status==='pendente'&&!reg.lancamentoId&&!reg.lancamentoPagamentoId;
}
const categoriasIntegradas=['Mensalidade','Cantina','Rifa','Doacao','Curso','Material','Manutencao','Agua/Luz','Aluguel','Outros','Evento','Transferencia'];
function categoriaIntegrada(tipo,r){
  if(tipo==='mensalidades')return 'Mensalidade';
  if(tipo==='devedores')return r.origem==='Cantina'?'Cantina':'Outros';
  if(tipo==='doacao')return 'Doacao';
  if(tipo==='transferencia')return 'Transferencia';
  if(tipo==='estorno')return 'Estorno';
  return categoriasIntegradas.includes(r?.categoria)?r.categoria:'Outros';
}
export function visaoFinanceira(f){
  if(!f.itens)return {versao:f.versao};
  const itens=f.itens.map(({tipo,alvo,centavos,limite},idx)=>({
    tipo,centavos,categoria:f.categorias[idx],...(alvo?{alvo,limite}:{})
  })).filter(i=>!['transferencia','estorno'].includes(i.tipo));
  if(!itens.length)return {versao:f.versao};
  return {versao:f.versao,dia:new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(f.instante),
    forma:f.forma,itens};
}
export function resumo(m,f){
  if(!f)return {situacao:'Pendente',restante:m.centavos,versao:0};
  const mudou=f.instante!==m.instante||f.sentido!==m.sentido||f.valor!==m.centavos||m.estado!=='POSTED';
  const revisar=mudou&&f.situacao!=='Revertido';
  return {versao:f.versao,situacao:revisar?'Em análise':f.situacao,
    restante:revisar?null:m.centavos-f.total,
    ...(f.situacao==='Conciliado'&&!revisar&&f.categorias?{distribuicao:f.itens.map((i,n)=>({centavos:i.centavos,categoria:f.categorias[n]}))}:{})};
}

async function lerDestino(io,tipo,id,sentido){
  const [fonte,saldo]=await Promise.all([io.registro(tipo,id),io.destino(tipo+'_'+id)]);
  conferir(fonte&&elegivel(tipo,fonte.reg,sentido)&&fonte.reg.id===id);
  const limite=valorOriginal(fonte.reg);
  if(saldo?.usado)conferir(saldo.limite===limite&&saldo.sentido===sentido);
  return {saldo,limite,indice:fonte.indice,valorFonte:fonte.reg.valor,categoria:categoriaIntegrada(tipo,fonte.reg)};
}

// O adaptador lê somente o movimento selecionado, uma página do histórico
// e os destinos escolhidos. A versão de cada um é conferida novamente no RTDB.
export async function executar(io,p,autor,podeDesfazer){
  validar(campos(p,['id','acao','versao','motivo','itens','antes','tipo','alvo','valor','instante','sentido','vinculo']));
  const {id,acao,versao,motivo}=p;
  validar(typeof id==='string'&&/^t_[a-zA-Z0-9_-]{1,128}$/.test(id));
  const [m,f]=await Promise.all([io.movimento(id),io.ficha(id)]);
  conferir(m);
  const atual=resumo(m,f);
  if(acao==='abrir'){
    validar(p.antes===undefined||natural(p.antes));
    const assistido=p.antes===undefined&&io.ajuda?await io.ajuda(id):null;
    return {movimento:m,...atual,itens:f?.itens||[],podeDesfazer,assistido,
      historico:await io.historico(id,Math.min(p.antes??Infinity,atual.versao+1))};
  }
  if(acao==='saldos'||acao==='associar'){
    const ajuda=await io.ajuda?.(id);
    if(!ajuda)fail(403,'ACESSO_NEGADO');
    conferir(m.estado==='POSTED'&&['Pendente','Parcial','Revertido'].includes(atual.situacao)&&
      versao===atual.versao&&p.vinculo===ajuda.versao);
    if(acao==='saldos'){
      validar(Array.isArray(p.itens)&&p.itens.length>0&&p.itens.length<=12);
      for(const i of p.itens)validar(campos(i,['tipo','alvo'])&&fontes.includes(i.tipo)&&chave(i.alvo));
      const saldos=await Promise.all(p.itens.map(async({tipo,alvo})=>{
        const {saldo,limite}=await lerDestino(io,tipo,alvo,m.sentido);
        return {tipo,alvo,limite,disponivel:limite-(saldo?.usado||0)};
      }));
      return {saldos};
    }
    validar(m.sentido==='entrada'&&simples(motivo)&&(p.alvo===''||chave(p.alvo)));
    conferir(p.alvo!==ajuda.trabalhadorId);
    const t=p.alvo?await io.registro('trabalhadores',p.alvo):null;
    if(p.alvo)conferir(t?.reg.id===p.alvo&&t.reg.ativo!==false);
    const evento={id,autor,motivo:motivo.trim(),antes:ajuda.trabalhadorId,trabalhadorId:p.alvo,
      versao:ajuda.versao+1,ficha:versao,indice:t?.indice||''};
    await io.associar(evento);
    return {versao:evento.versao,trabalhadorId:p.alvo};
  }
  if(acao==='consultar'){
    validar(fontes.includes(p.tipo)&&chave(p.alvo));
    const {saldo,limite}=await lerDestino(io,p.tipo,p.alvo,m.sentido);
    return {limite,disponivel:limite-(saldo?.usado||0)};
  }
  validar(['confirmar','ignorar','desfazer'].includes(acao)&&natural(versao)&&simples(motivo));
  const desfazer=acao==='desfazer';
  if(desfazer&&!podeDesfazer)fail(403,'ACESSO_NEGADO');
  conferir(versao===atual.versao&&p.valor===m.centavos&&p.sentido===m.sentido&&p.instante===m.instante);
  const anteriores=f?.itens||[];
  if(desfazer)conferir(anteriores.length||f?.situacao==='Ignorado');
  else conferir(m.estado==='POSTED'&&['Pendente','Revertido','Parcial'].includes(atual.situacao));
  if(acao==='ignorar')conferir(!anteriores.length);
  validar(acao==='confirmar'?Array.isArray(p.itens)&&p.itens.length>0&&p.itens.length+anteriores.length<=12:p.itens===undefined);
  const itens=desfazer?[]:[...anteriores];
  let total=desfazer?0:f?.total||0;
  const alteracoes=new Map();
  for(const i of desfazer?anteriores:p.itens||[]){
    validar(campos(i,['tipo','centavos','alvo','detalhe','limite'])&&typeof i.tipo==='string'&&Object.hasOwn(tipos,i.tipo)&&
      natural(i.centavos)&&i.centavos>0);
    const {tipo,alvo,centavos,detalhe,limite}=i;
    if(!desfazer){
      validar(!entrada.includes(tipo)||m.sentido==='entrada');
      validar(tipo!=='despesa'||m.sentido==='saida');
      if(centavos>m.centavos-total)fail(409,'EXCEDE_PIX');
      total+=centavos;
    }
    if(fontes.includes(tipo)){
      validar(chave(alvo)&&natural(limite)&&limite>0&&detalhe===undefined);
      const key=tipo+'_'+alvo;
      const delta=alteracoes.get(key)||{tipo,alvo,limite,valor:0};
      validar(limite===delta.limite);
      delta.valor+=centavos;
      alteracoes.set(key,delta);
    }else validar(simples(detalhe)&&alvo===undefined&&limite===undefined);
    if(!desfazer)itens.push(i);
  }
  const destinos={},rotulos=new Map();
  await Promise.all([...alteracoes].map(async ([key,{tipo,alvo,limite,valor}])=>{
    // A reversão não exige que o cadastro antigo ainda exista. Subtrai
    // apenas a parte deste Pix, inclusive após outros pagamentos do item.
    const fonte=desfazer?{saldo:await io.destino(key)}:await lerDestino(io,tipo,alvo,m.sentido);
    const {saldo}=fonte;
    if(!desfazer)rotulos.set(key,fonte.categoria);
    conferir((desfazer?saldo?.limite:fonte.limite)===limite);
    const usado=saldo?.usado||0;
    if(!desfazer&&valor>limite-usado)fail(409,'EXCEDE_ITEM');
    conferir(!desfazer||valor<=usado);
    destinos[key]={versao:(saldo?.versao||0)+1,tipo,alvo,limite,
      usado:usado+(desfazer?-valor:valor),sentido:desfazer?saldo.sentido:m.sentido,
      ...(!desfazer?{indice:fonte.indice,valorFonte:fonte.valorFonte}:{})};
  }));
  const situacao=desfazer?'Revertido':acao==='ignorar'?'Ignorado':total===m.centavos?'Conciliado':'Parcial';
  const depois={versao:versao+1,valor:m.centavos,instante:m.instante,sentido:m.sentido,
    referencia:f?.referencia||crypto.randomUUID(),forma:String(m.forma).toLowerCase()==='pix'?'Pix':'Transferencia',
    situacao,total,...(itens.length?{itens,categorias:itens.map((i,n)=>f?.categorias?.[n]||
      rotulos.get(i.tipo+'_'+i.alvo)||categoriaIntegrada(i.tipo,{}))}:{})};
  const antes=f||{versao:0,situacao:'Pendente',total:0};
  const evento={id,autor,acao,motivo:motivo.trim(),antes,depois,versao:depois.versao};
  if(acao==='confirmar'&&p.vinculo!==undefined){
    validar(natural(p.vinculo));
    const ajuda=await io.ajuda?.(id);
    conferir(ajuda&&ajuda.versao===p.vinculo);
    evento.vinculo=p.vinculo;
  }
  await io.gravar(evento,destinos);
  return resumo(m,depois);
}
