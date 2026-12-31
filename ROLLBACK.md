# Reversão da integração PicPay

## A origem — referência de produção

O deployment GitHub Pages 8457713625 terminou com sucesso em main no commit
`bbd8dadf48825ab3c104c58ef07976d7f74353b6`. O HTML servido teve o mesmo
objeto Git `22e1f9465157c65238670d9ff82a04708d8e6dcd` do index.html original.
A tag `pre-integracao-picpay` fixa esse ponto. Não mover nem substituir a tag.
Desenvolver em `desenvolvimento-picpay`. Não publicar sem autorização expressa.

## Desligamento

1. Nas regras da Etapa 2, a ausência de `picpay/controle/ativo` ou qualquer
   valor diferente de true impede o acesso ao novo módulo. Em recuperação
   autorizada, desativar primeiro no servidor, colocar esse controle em false
   e validar a recusa de leituras e de sincronização. Manter o controle
   de aprovação do Supremo. Não restaurar as regras antigas de autoativação.
   A configuração `configPicPay.ativa` em index.html começa em false. Somente
   o booleano true habilita o controle. Há cliente, Worker e agendador em
   desenvolvimento. Confirmar PICPAY_ATIVO, SONDA_ATIVA, EXTRATO_ATIVO,
   CONCILIACAO_ATIVA, GIRA_ATIVA e AGENDA_ATIVA em "false" no Worker.
   No serviço bancário, colocar IMPORTACAO_ATIVA e PICPAY_PAINEL_ATIVO em
   "false". Suspender o cron do perfil de operação e confirmar o encerramento
   dos ciclos em andamento. Conferir se não há disparos ou filas ativos. Manter OFX/CSV independente.
2. Toda futura chamada externa deve passar por `picPay.executar(signal => ...)`,
   encaminhar o sinal ao cliente e verificar o estado antes de gravar.
   `picPay.desativar()` no módulo cancela operações cooperativas nesta sessão.
   Não desfaz requisições aceitas. Para desligar em todas as sessões, bloquear
   primeiro no servidor e suspender filas, agendamentos e webhooks. Exigir esse
   bloqueio antes de habilitar qualquer integração real. Publicar a configuração
   false somente com autorização e recarregar os clientes.
3. Não migrar, renomear ou limpar caminhos originais. Manter metadados da
   integração separados e deduplicar por identificador externo estável.
   Nunca inserir tokens no HTML ou em arquivos versionados.

## Compatibilidade após a Etapa 7.1

- Preferir o desligamento acima. Manter a leitura financeira local em
  `integridade.mjs`, mesmo sem acesso ao banco externo. As listas originais
  não incorporam as parcelas conciliadas. O reflexo está em
  `axe_financeiro/baixasIntegradas`. Removê-lo ocultaria pagamentos legítimos.
- A tela antiga grava listas inteiras, ignora índices esparsos e não envia
  `_edicao`. As regras novas recusam esse formato. Não liberar a gravação
  antiga e não colocar o HTML da tag para operar nessas condições.
- Para recuperar a interface anterior, manter o adaptador de leitura e a
  gravação por registro com versão, auditoria e proteção de vínculos, além da
  aprovação pelo Supremo. Testar em cópia isolada a abertura, gravação e
  releitura de A e B por dois clientes. Conferir a mesma soma em centavos
  por competência, dívida e forma, incluindo parciais, estornos, vínculos
  manuais e lançamentos posteriores ao backup. Comparar o caixa e o OFX.
- Havendo divergência, manter a integração desligada e bloquear a troca.
  Preservar fichas, histórico, saldos por destino, revisões, regras, cadastros
  e baixas em conjunto. Não zerar a versão nem trocar a conta ativa.
  Antes de uma eventual migração de dados, exigir plano separado, ensaio,
  autorização e validação de integridade.

## Antes de cada publicação

- Suspender o lançamento se faltar autorização, backup novo ou validação.
  Registrar SHA, hora UTC, instância, ETag e hashes em armazenamento privado.
  Fazer nova cópia Git com `git bundle create anterior.bundle --all` após
  atualizar as referências em clone privado. Guardar fora da árvore de trabalho.
- Usar o pacote local de recuperação. Exportar a raiz em format=export,
  regras, configuração de Authentication e provedores. Repetir se houver
  alteração durante a captura. Não registrar corpos de respostas em logs.
  Sem automação, no console Firebase, Realtime Database → Dados, selecionar
  a raiz e Exportar JSON. Conferir prioridades com uma leitura administrativa
  GET de /.json?format=export. Em Regras, copiar o texto publicado completo.
  Em Authentication, registrar métodos, domínios, políticas, modelos e MFA.
  Segredos mascarados devem vir do cofre do responsável.
- Restaurar o bundle em diretório novo, executar git fsck --full e comparar SHA.
  Em emuladores descartáveis de loopback, aplicar regras e importar a raiz,
  reler em format=export e comparar recursivamente dados e regras. Usar
  somente dados fictícios para testes funcionais. Exigir login sintético,
  recusa de escrita anônima e preservação de lançamentos posteriores.
  Executar `node tests/picpay.cjs` na branch de desenvolvimento.
- Repetir o teste da matriz de acesso conforme ETAPA-2.md usando exclusivamente
  emuladores descartáveis. Não criar outro projeto Firebase. Verificar no
  Auth Emulator os campos suportados e documentar diferenças por leitura da
  configuração. Não substituir usuários reais. Sem equivalência documentada,
  bloquear a publicação.
  Se houver intervalo até a implantação, repetir a captura e a validação.

## Voltar o código sem retroceder os dados

1. Desligar a integração e preservar o estado atual, inclusive filas e auditoria.
   Registrar a janela afetada. Fazer outro backup verificado antes de recuperar.
2. Em clone limpo, conferir a referência e preparar uma branch de revisão.

```sh
git fetch origin --tags
git rev-parse pre-integracao-picpay^{commit}
git switch -c revisao-rollback origin/main
git diff --stat pre-integracao-picpay HEAD
git restore --source=pre-integracao-picpay -- index.html
git diff -- index.html
```

3. A versão original tenta autoativar perfis no primeiro acesso. Nunca liberar
   essa operação ao recuperar o código. Preservar a validação de acesso e a
   tela de aprovação da Etapa 2 se já estiverem implantadas. Uma restauração
   literal de index.html serve para comparação isolada, não para publicar
   automaticamente. Se houver correções independentes posteriores, reverter apenas os commits da
   integração em ordem inversa com git revert e preservar as correções.
   Nunca retirar o adaptador da Etapa 7.1 de um banco que já usa esse formato.
   Revisar arquivos adicionais, dependências e serviços. Não usar force push.
   Testar login, consultas, relatórios e OFX/CSV em homologação com dados
   sintéticos. Nunca abrir o HTML antigo para testes apontando para produção.
4. Solicitar revisão e autorização específica antes de mesclar na main, pois
   isso pode publicar no Pages. Conferir deployment, hash servido e erros.
   Não restaurar regras ou Auth se não mudaram.

## Se houver corrupção de dados

- Nunca importar um snapshot antigo sobre produção. O rollback normal só
  troca código. Preservar integralmente o banco mais recente e a auditoria.
- Congelar escritas de forma coordenada, inclusive clientes offline e filas.
  Restaurar cópia anterior e atual em ambientes separados. Comparar caminho,
  ID, valor, data, origem, alterações e exclusões autorizadas. Usar comprovantes
  e auditoria para distinguir exclusões legítimas de perdas. Ausência não prova erro.
- Partir da versão atual. Preservar inclusões, edições e exclusões legítimas
  posteriores. Propor somente correções comprovadas por ID, nunca substituir
  listas ou nós inteiros. Separar conflitos para decisão humana. Sem evidência
  suficiente, parar e conservar ambas as versões.
- Ensaiar o plano em cópia isolada. Conferir diferenças, contagens, totais por
  período, vínculos, duplicatas e cada lançamento posterior. Exigir revisão e
  autorização. Revalidar ETag ou usar transação condicional por registro.
  Se mudou, interromper e reconciliar novamente. Registrar antes e depois.
- Conferir resultados por leitura, reabrir escritas gradualmente e reconciliar
  filas pendentes. Backups, relatórios financeiros e credenciais ficam fora do Git.
