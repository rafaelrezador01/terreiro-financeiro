import {session} from '../src/firebase.js';
import {createWorker} from '../src/router.js';
if(!__LOCAL_TEST__)throw Error('Somente emuladores');
export default {fetch(req,env){
  return createWorker({session,send:(url,init)=>env.FAKE.fetch(url,init)})
    .fetch(req,env);
}};
