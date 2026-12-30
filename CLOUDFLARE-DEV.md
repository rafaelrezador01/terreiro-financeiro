# PicPay no Cloudflare Workers Free

## Escopo em 30/12/2026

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
4. A consulta REST direta anterior validou a chave separadamente. O conector indicou incidente referente a cartões. O teste ponta a ponta a partir da Cloudflare ainda requer um chamador privado de desenvolvimento. Para esse teste, limitar a uma execução de `verificarPicPay()` e observar só o estado. Não abrir URL pública, conectar a produção ou criar agenda.

## Desligamento e recuperação

1. Se houver suspeita de exposição, revogue a chave exclusiva no Banco MCP imediatamente. Para uma pausa planejada, retire o vínculo de serviço caso exista e remova `PICPAY_DEV_TOKEN` apenas de `tuluca-picpay-dev`. A ausência de qualquer segredo bloqueia as consultas.
2. Para desativação definitiva, remova também o segredo de conta e exclua somente o Worker de desenvolvimento depois de verificar o nome. Revogue a chave dedicada se ainda estiver ativa. Não reverta dados do Firebase.
3. Para corrigir o código, prefira reimplantar uma revisão auditada dessa entrada com rotas desativadas. Não restaure indiscriminadamente versões que possam reativar segredos antigos. Confirme a versão, os dois tipos de segredo, a ausência de rotas e os testes novamente.

Este ensaio complementa [a lista de publicação](ETAPA-8.md). Os requisitos de backup, restauração e autorização de produção de [ROLLBACK.md](ROLLBACK.md) continuam valendo.
