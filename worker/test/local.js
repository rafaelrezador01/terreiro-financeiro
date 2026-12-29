import {session} from '../src/firebase.js';
import {agendador} from './agendador.js';
import {createWorker} from '../src/router.js';
if(!__LOCAL_TEST__)throw Error('Somente emuladores');
export default {scheduled:agendador,fetch(req,env){
  return createWorker({session,send:(url,init)=>env.FAKE.fetch(url,init),wait:async()=>{}})
    .fetch(req,env);
}};
