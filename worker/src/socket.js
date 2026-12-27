// Adapta o transporte WebSocket do SDK oficial ao upgrade HTTP do Workers.
// A autenticação do RTDB é feita pelo SDK dentro do canal, sem token na URL.
export class WebSocket {
  constructor(address){
    this.closed=false;
    this.open(address).catch(()=>this.finish());
  }
  async open(address){
    const url=new URL(address);
    if(__LOCAL_TEST__){
      if(url.host!=='127.0.0.1:19104'||url.protocol!=='ws:')throw Error();
      url.protocol='http:';
    }else{
      if(url.protocol!=='wss:'||!url.hostname.endsWith('.firebaseio.com')||url.port)throw Error();
      url.protocol='https:';
    }
    if(url.username||url.password||url.pathname!=='/.ws')throw Error();
    const res=await fetch(url,{headers:{Upgrade:'websocket'},redirect:'manual'});
    const ws=res.webSocket;
    if(!ws)throw Error();
    this.ws=ws;
    ws.addEventListener('message',e=>{if(!this.closed)this.onmessage?.(e)});
    ws.addEventListener('close',()=>this.finish());
    ws.addEventListener('error',()=>this.finish());
    ws.accept();
    if(this.closed){ws.close();return}
    this.onopen?.();
  }
  send(value){this.ws.send(value)}
  finish(){
    if(this.closed)return;
    this.closed=true;
    try{this.ws?.close()}catch{}
    this.onclose?.();
  }
  close(){this.finish()}
}
