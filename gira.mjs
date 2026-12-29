import {fail} from './worker/src/errors.js';
export const categoriasGira=['Mensalidade','Cantina','Rifa','Doação','Evento','Material','Manutenção','Outros','Transferência'];
const dinheiro=v=>Number.isSafeInteger(v)&&v>=0&&v<=999999999999;
const conferirGira=ok=>{if(!ok)fail(400,'GIRA_INVALIDA')};
const simplesGira=v=>typeof v==='string'&&v.length<=100&&!/[\x00-\x1f\u202a-\u202e]|@|\d(?:[. /-]*\d){9,}/.test(v);
const camposGira=(obj,chaves)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>chaves.includes(k));
const loteGira=d=>d.posicao?.lote||'';
export function janelaGira(g,dados){
  return dados.movimentos.filter(m=>m.instante>=g.inicio&&m.instante<=g.corte);
}
export function totalizarGira(g,dados,p){
  conferirGira(g.fase==='conferencia'&&dinheiro(p.caixa)&&Array.isArray(p.linhas)&&p.linhas.length<=40&&
    Array.isArray(p.banco)&&p.banco.length<=100);
  const caixa={esperado:g.caixa,contado:p.caixa};
  const categorias={},formas={},naoIdentificados={quantidade:0,entrada:0,saida:0};
  const t={receitas:0,despesas:0,recebiveis:0,transferencias:0,estornos:0,caixa,categorias,formas,naoIdentificados};
  function somar(grupo,campo,n){
    const total=(grupo[campo]||0)+n;
    conferirGira(Number.isSafeInteger(total));
    grupo[campo]=total;
  }
  function incluir(categoria,forma,sentido,n){
    conferirGira((categoriasGira.includes(categoria)||categoria==='Estorno'&&['Pix','Banco'].includes(forma))&&['entrada','saida'].includes(sentido)&&dinheiro(n)&&n>0);
    const sinal=sentido==='entrada'?1:-1;
    const coluna=forma==='Cartão a receber'?'recebiveis':sentido;
    for(const [grupo,chave] of [[categorias,categoria],[formas,forma]]){
      const parcial=grupo[chave]??={entrada:0,saida:0,recebiveis:0};
      somar(parcial,coluna,n);
    }
    if(forma==='Dinheiro')somar(caixa,'esperado',sinal*n);
    if(forma==='Cartão a receber')somar(t,'recebiveis',n);
    else if(categoria==='Estorno')somar(t,'estornos',sinal*n);
    else if(categoria==='Transferência')somar(t,'transferencias',sinal*n);
    else somar(t,sinal===1?'receitas':'despesas',n);
  }
  for(const i of p.linhas){
    conferirGira(camposGira(i,['forma','sentido','centavos','categoria'])&&
      (i.forma==='Dinheiro'||(i.forma==='Cartão a receber'&&i.sentido==='entrada'&&i.categoria!=='Transferência')));
    incluir(i.categoria,i.forma,i.sentido,i.centavos);
  }
  const selecionados=new Map();
  for(const i of p.banco){
    conferirGira(camposGira(i,['id','categoria','sentido','centavos'])&&typeof i.id==='string'&&
      typeof i.categoria==='string'&&!selecionados.has(i.id));
    selecionados.set(i.id,i);
  }
  let pendentes=0;
  const linhasBanco=[];
  for(const m of janelaGira(g,dados)){
    if(m.estado==='PENDING')pendentes++;
    if(m.estado!=='POSTED')continue;
    const escolha=selecionados.get(m.id);
    if(!escolha){
      naoIdentificados.quantidade++;
      somar(naoIdentificados,m.sentido,m.centavos);
      continue;
    }
    if(escolha.sentido!==m.sentido||escolha.centavos!==m.centavos)fail(409,'REVISAR');
    selecionados.delete(m.id);
    const forma=String(m.forma).toLowerCase()==='pix'?'Pix':'Banco';
    if(escolha.categoria!=='Fora da gira'){
      if(m.situacao==='Conciliado'){
        if(escolha.categoria!=='Usar conciliação'||!m.distribuicao||
          m.distribuicao.reduce((s,i)=>s+i.centavos,0)!==m.centavos)fail(409,'REVISAR');
        for(const i of m.distribuicao){
          const c=({Transferencia:'Transferência',Doacao:'Doação',Manutencao:'Manutenção'})[i.categoria]||i.categoria;
          incluir(categoriasGira.includes(c)||c==='Estorno'?c:'Outros',forma,m.sentido,i.centavos);
        }
      }else{
        if(m.situacao&&!['Pendente','Revertido'].includes(m.situacao))fail(409,'REVISAR');
        if(!categoriasGira.includes(escolha.categoria))fail(409,'REVISAR');
        incluir(escolha.categoria,forma,m.sentido,m.centavos);
      }
    }
    linhasBanco.push({...escolha,forma});
  }
  if(selecionados.size)fail(409,'REVISAR');
  caixa.diferenca=caixa.contado-caixa.esperado;
  const banco=dados.posicao;
  const motivos=[];
  if(!banco||!Number.isSafeInteger(banco.provedor)||banco.provedor<g.corte||!banco.sucesso||banco.sucesso<g.corte)
    motivos.push('Extrato sem posição atualizada até o corte');
  if(!Number.isSafeInteger(g.bancoInicial))motivos.push('Sem posição bancária na abertura');
  if(dados.limitado||!dados.from||g.inicio<Date.parse(dados.from+'T00:00:00-03:00'))motivos.push('Período incompleto');
  if(dados.historico?.[0]?.estado!=='ok')motivos.push('Última consulta sem sucesso');
  if(pendentes)motivos.push('Movimentos pendentes no banco');
  if(naoIdentificados.quantidade)motivos.push('Movimentos sem decisão');
  if(caixa.diferenca!==0)motivos.push('Diferença no caixa físico');
  return {...t,revisao:dados.revisao||'',bancoFinal:banco?.centavos??null,provedor:banco?.provedor??null,lote:loteGira(dados),
    linhasBanco,linhas:p.linhas,pendentes,provisorio:motivos.length>0,motivos};
}

export async function operarGira(io,p,autor,agora=Date.now()){
  conferirGira(camposGira(p,['acao','versao','evento','rifas','pendencias','caixa','linhas','banco','lote','revisao'])&&
    ['abrir','cortar','fechar'].includes(p.acao));
  const anterior=await io.atual();
  const versao=anterior?.versao||0;
  if(versao!==p.versao)fail(409,'REVISAR');
  let nova;
  if(p.acao==='abrir'){
    if(anterior&&anterior.fase!=='fechada')fail(409,'REVISAR');
    conferirGira(dinheiro(p.caixa)&&simplesGira(p.evento)&&p.evento.trim().length>=3&&
      simplesGira(p.rifas)&&simplesGira(p.pendencias));
    const d=await io.extrato();
    if(p.lote!==loteGira(d))fail(409,'REVISAR');
    nova={fase:'aberta',inicio:agora,abertaPor:autor,evento:p.evento.trim(),rifas:p.rifas.trim(),
      pendencias:p.pendencias.trim(),caixa:p.caixa,bancoInicial:d.posicao?.centavos??null,
      posicaoInicial:d.posicao?.provedor??null,loteInicial:loteGira(d)};
  }else if(p.acao==='cortar'){
    if(anterior?.fase!=='aberta'||agora<anterior.inicio)fail(409,'REVISAR');
    nova={...anterior,fase:'conferencia',corte:agora,cortadaPor:autor};
  }else{
    if(anterior?.fase!=='conferencia'||agora<anterior.corte)fail(409,'REVISAR');
    const d=await io.extrato();
    if(p.lote!==loteGira(d))fail(409,'REVISAR');
    if((p.revisao||'')!==(d.revisao||''))fail(409,'REVISAR');
    nova={...anterior,fase:'fechada',fim:agora,fechadaPor:autor,resumo:totalizarGira(anterior,d,p)};
  }
  const registro={...nova,versao:versao+1,autor,quando:agora};
  await io.salvarGira(registro);
  return registro;
}
