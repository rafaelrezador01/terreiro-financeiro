# TULUCA | Etapa 3 — Backend do PicPay

**Resultado local** — Worker implementado e testado com o Banco MCP simulado.
As duas chaves de ativação estão em false. Não há implantação, rota pública,
cron, credencial real, mudança de plano ou operação sobre dados bancários.
O site continua independente. Não existe importação de extrato nesta etapa.

## O que funciona

O código está em worker/src e o esquema de regras em database.rules.json.
As duas rotas recebem POST com JSON vazio, origem do site e ID token do Firebase
no cabeçalho Authorization. OPTIONS é reservado ao preflight sem dados.
O Worker recusa parâmetros na URL, métodos não previstos, corpos acima de
256 bytes, conteúdo inesperado e ausência das configurações necessárias.

| Rota | Resultado para usuário autorizado |
|---|---|
| /v1/permissoes | Consulta ao Firebase com a identidade humana. Informa se pode solicitar sincronização, conciliar e desfazer. |
| /v1/verificar-conexao | Consulta de estado da conexão configurada, sem puxar saldo ou transações. Responde apenas se o formato esperado foi recebido. |

O SDK FirebaseServerApp recupera a sessão pelo Auth. As regras do RTDB
decidem o acesso. O Worker cria uma instância por solicitação e fecha as
conexões. O transporte usa o SDK do Firebase por WebSocket adaptado para
o upgrade HTTP do Workers. O usuário não envia identificador de banco,
conta ou conexão. A origem do Pages é compartilhada entre caminhos, por
isso o controle real depende do token, dos marcadores e das regras.

Somente o Supremo ativo e usuários ativos aprovados para o PicPay podem
solicitar a verificação. Só o Supremo pode obter a permissão de desfazer.
O tratamento do extrato, a conciliação e a reversão ainda não são executados.

## Serviço e controle de tráfego

A conta técnica usa e-mail e senha próprios no Auth, UID fixado,
atributo personalizado picpay_sync igual a true e nenhum perfil humano.
As regras exigem serviço, conta interna e integração habilitados. O Worker
não possui chave administrativa. A reserva ultimaSonda usa o horário do
servidor, confere a autorização do solicitante e admite uma chamada por
conta a cada 60 segundos, inclusive entre instâncias. A tentativa ocupa
a janela mesmo em caso de falha. Uma negativa de reserva retorna 429
genérico, inclusive se a conta não corresponder. Persistindo após um minuto,
conferir UID, atributo, conta e configuração em vez de insistir.

O resultado técnico fica em sondas/{id}, sem leitura pública e sem
substituição pelo serviço. Inclui UID do solicitante, instante e estado.
O identificador da tentativa associa a reserva ao resultado. Uma interrupção
antes da conclusão pode deixar apenas a reserva. Não registrar tokens, corpo
do provedor, nomes, payload bancário ou mensagens internas. Definir retenção
e expurgo administrativo desses metadados antes de abrir o serviço.

Os limites locais do Workers são 30 requisições por IP e 10 por UID a cada
60 segundos por localização. Não são um contador global. Para a leitura
de estado, o Worker permite uma única repetição de erro 5xx após 650 ms.
Recusa redirecionamentos, respostas acima de 32 KiB e formatos inválidos.
Não repete automaticamente erros de autenticação, 429 ou tempo esgotado.
Tempo por tentativa externa de até 4 segundos. A resposta bruta não sai
do Worker.

## Banco MCP e confirmação necessária

**Confirmado na [especificação REST](https://api.mcp.ai/api/openfinance/_openapi)**
— POST /api/openfinance/connections/status recebe item. A API aceita
token OAuth ou chave de workspace via Bearer. O código usa apenas o item
fixo. Não chama sincronização forçada, listagem, movimentação ou pagamento.
O ID da conexão não identifica sozinho uma conta bancária. A Etapa 4 deve
vincular explicitamente o ID da conta exclusiva e validar cada retorno.

**Hipótese** — o exemplo oficial não especifica todos os campos dentro de
result. Os testes usam objetos sintéticos. As interpretações de status e
item_id são provisórias. Resposta recebida não comprova consentimento válido,
saldo atualizado ou contrato da assinatura. Verificar o formato com uma
consulta controlada e autorizada antes de habilitar qualquer uso real.
Não automatizar a partir de um token temporário da conversa.

## Configuração futura, sem ação agora

1. Confirmar que o plano Banco MCP cobre uso contínuo da API REST por
   aplicação própria do terreiro, sem custo extra. Conferir cotas e
   validade. Não comprar créditos nem contratar outro plano.
2. Conferir Workers Free e disponibilidade dos dois limitadores. Reservar
   identificadores de namespace livres. Se houver exigência de plano pago,
   interromper. Não criar recursos ou ativar domínios agora.
3. Somente em janela autorizada, preparar o usuário técnico, seu atributo,
   os identificadores internos e os marcadores descritos em ETAPA-2.md.
   Não atribuir perfil Supremo à conta técnica. A credencial do serviço
   não deve ser distribuída a operadores.
4. Usar Workers Secrets para SYNC_EMAIL, SYNC_PASSWORD, SYNC_UID,
   CONTA_INTERNA, MCP_TOKEN, MCP_ITEM_ID e a configuração FIREBASE_WEB_API_KEY.
   A última é a chave web de identificação do Firebase, não uma chave de
   serviço. Usar a credencial do Banco MCP com menor escopo disponível,
   preferencialmente restrita à conexão autorizada. Não colar valores no
   chat ou no repositório. O arquivo .dev.vars.example lista nomes vazios.
5. Para trocar credenciais, desligar a integração, substituir os segredos
   no painel, revogar os antigos e testar novamente antes da reativação.
   A implantação e toda alteração em produção exigem autorização separada.

## Custos e limites

Os testes não exigem conta na Cloudflare nem acesso ao Banco MCP.
O plano Free documenta 100.000 requisições por dia, 50 subrequisições
por invocação e 10 ms de CPU. A configuração não inclui serviços pagos.
O pacote local tem menos de 300 KiB sem compressão. O ensaio local não
mede o consumo real de CPU na borda nem o uso corrente da conta.
Medir autenticação, conexões WebSocket, CPU, tráfego Firebase e limites
da assinatura antes de liberar. Se não couber, manter desligado e revisar.
Não trocar para Blaze ou Workers Paid.

## Reproduzir em ambiente isolado

Usar Node 24, Java 25 e Firebase CLI 16.0.1. Executar em clone limpo
na raiz da branch. Não usar o emulador de outro projeto. O teste exige
base vazia e descarta as tabelas de teste ao final. Usar npm.cmd e
firebase.cmd no PowerShell quando necessário.

```sh
cd worker
npm ci --ignore-scripts --no-audit --no-fund
npm run bundle
npm test
cd ..
node tests/picpay.cjs
firebase emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
```

Passaram 13 testes HTTP e de desligamento e a regressão com 43
operações permitidas e 219 negadas. O ensaio adicional usou workerd
via Miniflare, Auth e RTDB locais. Conferiu autorização, token inválido,
revogação, identidade técnica, limitação, registro de erro, conta divergente
e desligamento. De três chamadas simultâneas, apenas uma alcançou
o provedor simulado.

## Desligamento e retorno

Manter PICPAY_ATIVO e SONDA_ATIVA como false. A primeira chave desliga
as rotas privadas e a segunda desliga apenas a consulta externa. Se
implantado futuramente, bloquear também picpay/controle/ativo no RTDB.
Não apagar o financeiro, as importações ou os registros de conciliação.
Consultar ROLLBACK.md. O retorno de código não deve restaurar a
autoativação de usuários.

## Referências

- [Banco MCP para desenvolvedores](https://mcp.ai/openfinance), [documentação](https://banco.mcp.ai/docs) e [termos](https://banco.mcp.ai/termos).
- [Sessões do Firebase no servidor](https://firebase.google.com/docs/web/ssr-apps) e [condições das regras RTDB](https://firebase.google.com/docs/database/security/rules-conditions).
- [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [limitação de requisições](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) e [limites por plano](https://developers.cloudflare.com/workers/platform/limits/).
