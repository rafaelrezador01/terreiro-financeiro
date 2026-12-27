export class Failure extends Error {
  constructor(status,code){super(code);this.status=status;this.code=code}
}
export function fail(status,code){throw new Failure(status,code)}
export async function deadline(promise,ms){
  let timer;
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Failure(504,'TEMPO_ESGOTADO')),ms);
    })]);
  }finally{clearTimeout(timer)}
}
