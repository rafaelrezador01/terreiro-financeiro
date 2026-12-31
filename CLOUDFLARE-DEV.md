# PicPay no Cloudflare Workers Free

## Painel de consulta preparado na branch

Em 30/12/2026, a resposta de extrato da conta corrente informou degradação. A [página da Pluggy](https://status.pluggy.ai/) também listava o incidente de transações de cartão de crédito do PicPay ausentes. O provedor indicava impacto menor e causa identificada. A mensagem não comprova perda de movimentos da conta corrente. Também não garante que o saldo e o extrato estejam completos. Reconectar a conta não resolve o incidente informado.

O teste anterior usou a prévia autenticada do editor da Cloudflare. Um adaptador temporário instanciou a classe do Worker e chamou `verificarPicPay()`. A resposta foi HTTP 200 com `ALERTA_PROVEDOR`. O adaptador foi descartado. Essa execução testou a leitura real, sem testar uma ligação remota entre dois Workers.

A preparação do painel permanece **desligada e sem implantação**. O código na branch é posterior ao módulo hospedado. O novo método privado `consultarPainel()` exige `PICPAY_PAINEL_ATIVO=true` no Worker bancário. O método de diagnóstico continua devolvendo só o estado.

1. A tela usa `picPaySomenteLeitura` e depende de `configPicPay.ativa`, desativado por padrão. A abertura da tela não consulta o banco. Um clique solicita `POST /v1/painel-picpay` com corpo vazio em JSON e token da sessão. A origem deve ser a da ponte autenticada. Nunca inclua a chave bancária no site.
2. A ponte precisa dos limites por IP e usuário, autenticação e autorização Firebase, `PICPAY_ATIVO`, `EXTRATO_ATIVO` e `PICPAY_PAINEL_ATIVO` ativos e um vínculo de serviço privado `PICPAY_LEITURA` com o Worker bancário. A ponte não recebe os segredos bancários. Nesse modo o roteador recusa as demais rotas. A autorização de sincronização é verificada antes e depois da consulta.
3. A resposta aceita traz o saldo, os horários e até cinco movimentos de 30 dias com data, valor e situação. Não há totalização, descrição, documento, ID bancário, histórico salvo ou conciliação. A tela limpa a amostra ao iniciar nova consulta ou ao sair.
4. Para manter a consulta desligada, preserve as configurações atuais. Uma futura ativação exige uma origem isolada autorizada, autenticação e regras validadas, nova revisão de custos e autorização de publicação. Não aponte o desenvolvimento para o Firebase de produção.

### Incidente de cartão de crédito

Só o painel de leitura trata como informativo o incidente específico do PicPay de transações de cartão de crédito ausentes. A exceção exige um único incidente correspondente ao título observado na [Pluggy](https://status.pluggy.ai/), com estado `identified`, impacto `minor` e estrutura reconhecida. Vale para o saldo e o extrato, no envelope e no resultado. Um incidente adicional, desconhecido ou de maior impacto bloqueia os valores. Se o bloqueio vier no saldo, o extrato não é solicitado. O diagnóstico e a importação continuam conservadores.

O aviso `CARTAO_CREDITO` acompanha a amostra validada da conta corrente. A direção bancária `CREDIT` pode indicar Pix recebido. Ela não identifica cartão de crédito. A validação confere conta, moeda, paginação, datas, situação e sinal de cada valor. O painel não infere a forma de pagamento pelo sinal. A validação não garante que todos os lançamentos foram fornecidos. Conferir no aplicativo antes de confiar nos dados.

O ensaio de `tests/ensaio-local.ps1` cobre os dois Workers com Auth e RTDB emulados e provedor fictício. O teste `node tests/painel-consulta.cjs` usa jsdom disponível no ambiente de testes. Verifica consulta manual, duplo clique, aviso informativo, bloqueio após uma amostra e cancelamento. Nenhum teste automatizado usa a chave real.

## Estado da versão hospedada em 30/12/2026

A branch `desenvolvimento-picpay` usa o Worker independente `tuluca-picpay-dev`. O painel chama a implantação principal desse recurso de “Production”. Ele não está vinculado ao site, ao Firebase ou ao Worker principal. A configuração fica em `worker/wrangler.development.jsonc`. O arquivo `worker/wrangler.jsonc` continua desligado.

O painel criou um exemplo temporário “Hello World”. O endereço padrão foi desativado antes de inserir o código e os segredos. A API confirmou que workers.dev e URLs de prévia estão desligados, sem cron, sem Logpush e sem vínculos além dos dois segredos. A versão conferida começa com `b2f27128`. O editor informou falha durante o envio. A leitura posterior pela API confirmou o conteúdo do módulo e a versão ativa.

## Limites de acesso

- O único método RPC de diagnóstico é `verificarPicPay()`. Requer um vínculo privado de serviço. Nenhum chamador remoto foi configurado. HTTP sempre retorna 404, inclusive se alguém habilitar uma rota por engano.
- `PICPAY_DEV_CONTA` contém o identificador da conta corrente PicPay verificada. `PICPAY_DEV_TOKEN` contém a chave exclusiva. Ambos são segredos criptografados nesse Worker. Nunca use esses nomes ou valores para habilitar o adaptador geral, que também consulta status e contas.
- A chave emitida pelo Banco MCP alcança todas as conexões bancárias e permite operações de alteração. O limite é imposto pelo código. Quem puder editar esse Worker poderá modificar o uso da chave. Restringir esse acesso e revisar o pacote antes de cada implantação.
- Cada invocação faz no máximo duas consultas ao host fixo `api.mcp.ai`. Apenas `accounts/balance` e `transactions/list`, janela de 30 dias em São Paulo, até cinco movimentos, sem repetição ou redirecionamento. O chamador não define conta, caminho, datas ou volume.
- A resposta privada contém só um estado. `FORMATO_VALIDO` indica validação estrutural da amostra. `ALERTA_PROVEDOR` exige investigação antes de confiar nos dados. Nenhum estado autoriza importar, conciliar, marcar uma sincronização como concluída ou assumir que o saldo está atualizado.

## Verificação

1. Em `worker`, execute `npm ci` se precisar instalar as dependências e `npm test`. Os testes do diagnóstico usam dados fictícios e interceptam o tráfego no Miniflare. O chamador de teste nunca deve ser publicado.
2. No painel do Worker de desenvolvimento, confira Domains, Settings e Triggers. Mantenha URLs, rotas, logs, rastreamento e gatilhos desativados. Verifique que os dois nomes em Variables and secrets aparecem como Secret e Value encrypted. Não revele os valores.
3. Para comparar o pacote, compile `src/development.js` com esbuild em ESM, com bundle e `cloudflare:workers` externo, como em `test/development.test.js`. Compare o módulo com o conteúdo ativo, sem incluir o envelope multipart.
4. Para comparar a versão hospedada descrita acima, use a revisão `add218b`. A preparação posterior do painel não deve coincidir com essa versão. Não abrir URL pública, conectar a produção ou criar agenda.

## Desligamento e recuperação

1. Se houver suspeita de exposição, revogue a chave exclusiva no Banco MCP imediatamente. Para uma pausa planejada, retire o vínculo de serviço caso exista e remova `PICPAY_DEV_TOKEN` apenas de `tuluca-picpay-dev`. A ausência de qualquer segredo bloqueia as consultas.
2. Para desativação definitiva, remova também o segredo de conta e exclua somente o Worker de desenvolvimento depois de verificar o nome. Revogue a chave dedicada se ainda estiver ativa. Não reverta dados do Firebase.
3. Para corrigir o código, prefira reimplantar uma revisão auditada dessa entrada com rotas desativadas. Não restaure indiscriminadamente versões que possam reativar segredos antigos. Confirme a versão, os dois tipos de segredo, a ausência de rotas e os testes novamente.

Este ensaio complementa [a lista de publicação](ETAPA-8.md). Os requisitos de backup, restauração e autorização de produção de [ROLLBACK.md](ROLLBACK.md) continuam valendo.
