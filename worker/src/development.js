import {WorkerEntrypoint} from 'cloudflare:workers';
import {diagnostico,consultarPainel} from './leitura-dev.js';

// Nenhuma requisição HTTP pode iniciar uma consulta, mesmo com uma rota acidental.
export default class Desenvolvimento extends WorkerEntrypoint {
  fetch(){
    return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  }
  // Apenas via service binding privado. Nenhum parâmetro do chamador.
  verificarPicPay(){
    return diagnostico(this.env,fetch);
  }
  consultarPainel(){
    return consultarPainel(this.env,fetch);
  }
}
