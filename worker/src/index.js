import {session} from './firebase.js';
import {createWorker} from './router.js';
export default createWorker({session});
