// HIPÓTESE de resposta. Exclusivo para testes, sem chamadas ao provedor.
import assert from 'node:assert/strict';
export function simular(item,account,now=Date.now()){
  const identity={account_id:account,item_id:item};
  const date=new Date(now-60000).toISOString();
  const one={...identity,id:'pix01',date,currency:'BRL',amount:'65.00',method:'Pix',status:'POSTED',
    description:'Contribuição',counterparty:'Pessoa de teste'};
  const state={
    rows:[one,{...one,id:'pix02'},{...one,id:'saida',amount:'-12.35',status:'PENDING'}],
    pages:[],balance:'217.45',status:'UPDATED',institution:'PicPay'
  };
  state.fetch=async req=>{
    const url=new URL(req.url);
    assert.equal(url.origin,'https://api.mcp.ai');
    assert.equal(req.method,'POST');
    const body=await req.json();
    const reply=(tool,fields)=>Response.json({ok:true,tool:'openfinance_'+tool,result:fields});
    switch(url.pathname){
      case '/api/openfinance/connections/status':
        assert.deepEqual(body,{item});
        return reply('get_item_status',{item_id:item,status:state.status,updatedAt:date});
      case '/api/openfinance/accounts/detail':
        assert.deepEqual(body,{account_ids:[account]});
        return reply('get_accounts_detail',{...identity,institution:state.institution,currency:'BRL'});
      case '/api/openfinance/accounts/balance':
        assert.deepEqual(body,{account_ids:[account]});
        return reply('get_account_balance',{...identity,currency:'BRL',asOf:date,balance:state.balance});
      case '/api/openfinance/transactions/list':{
        assert.equal(body.account_id,account);
        assert.equal(body.page_size,100);
        assert.equal(body.detail,'compact');
        assert.equal(Date.parse(body.to)-Date.parse(body.from),29*86400000);
        state.pages.push(body.page);
        const results=state.rows.slice((body.page-1)*100,body.page*100);
        return reply('list_transactions',{...identity,results,page:body.page,total:state.total??state.rows.length});
      }
      default:throw Error('Operação não prevista');
    }
  };
  return state;
}
