import {sessaoManual as session} from './sessao-manual.js';
import {createWorker} from './router.js';
import {sessaoAgenda} from './agenda-rest.js';
export default createWorker({session,sessionAgenda:sessaoAgenda});
