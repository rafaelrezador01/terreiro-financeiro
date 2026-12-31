// Estrutura observada pelo conector, valores sintéticos. Somente saldo e extrato.
import assert from 'node:assert/strict';
export function simular(item,account,now=Date.now()){
  const date=new Date(now-60000).toISOString();
  const one={id:'pix01',date,currencyCode:'BRL',amount:'65.00',type:'CREDIT',operationType:'PIX',status:'POSTED',
    description:'Contribuição',category:'Categoria fictícia',categoryId:'teste',paymentData:{document:'NÃO EXPORTAR'}};
  const state={
    rows:[one,{...one,id:'pix02'},{...one,id:'saida',type:'DEBIT',amount:'-12.35',status:'PENDING'}],
    pages:[],balance:'217.45',status:'UPDATED',
    pageAccount:{account_id:account,item_id:item,bank:'PicPay',type:'BANK',subtype:'CHECKING_ACCOUNT',currencyCode:'BRL'},balanceAccount:account,errors:[],
    snapshot:{blockedBalance:'0.00',automaticallyInvestedBalance:'217.45',
      closingBalance:'215.30',currencyCode:'BRL',updateDateTime:date}
  };
  state.fetch=async req=>{
    const url=new URL(req.url);
    assert.equal(url.origin,'https://api.mcp.ai');
    assert.equal(req.method,'POST');
    const body=await req.json();
    const reply=(tool,fields)=>Response.json({ok:true,tool:'openfinance_'+tool,result:fields});
    switch(url.pathname){
      case '/api/openfinance/accounts/balance':
        assert.deepEqual(body,{account_ids:[account]});
        return reply('get_account_balance',{status:state.status,results:[{account_id:state.balanceAccount,
          balance:{...state.snapshot,balance:state.balance}}],errors:state.errors});
      case '/api/openfinance/transactions/list':{
        assert.equal(body.account_id,account);
        assert.equal(body.page_size,100);
        assert.equal(body.detail,'compact');
        assert.equal(Date.parse(body.to)-Date.parse(body.from),29*86400000);
        state.pages.push(body.page);
        const results=state.rows.slice((body.page-1)*100,body.page*100);
        const total=state.total??state.rows.length;
        return reply('list_transactions',{account:state.pageAccount,results,page:body.page,total,
          totalPages:state.totalPages??Math.ceil(total/body.page_size),provider_incident:state.incident});
      }
      default:throw Error('Operação não prevista');
    }
  };
  return state;
}
