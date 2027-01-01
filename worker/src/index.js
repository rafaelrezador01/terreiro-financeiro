import {session} from './firebase.js';
import {createWorker} from './router.js';
import {sessaoAgenda} from './agenda-rest.js';
export default createWorker({session,sessionAgenda:sessaoAgenda});
