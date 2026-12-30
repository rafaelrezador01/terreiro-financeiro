import {fail} from './errors.js';

export async function limitedJSON(input,max,status,code){
  if(!/^application\/json(?:\s*;|$)/i.test(input.headers.get('Content-Type')||'')||
    Number(input.headers.get('Content-Length'))>max||!input.body)fail(status,code);
  const reader=input.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
  let size=0,body='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>max){void reader.cancel().catch(()=>{});fail(status,code)}
      body+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  }catch{fail(status,code)}
  finally{reader.releaseLock()}
}
