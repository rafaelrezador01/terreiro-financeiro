# Etapa 5 · Conciliação manual

Entrega de desenvolvimento na branch `desenvolvimento-picpay`. Os dados do ensaio são fictícios. A única gravação bancária simulada ocorre no emulador descartável ou na memória da prévia. Não houve deploy, chamada ao banco real, contratação de serviço ou alteração de regras publicadas.

## Experimentar em menos de dois minutos

1. Abra `previa.html` no navegador. O exemplo simula o Supremo. Recarregar a página descarta todas as operações.
2. No primeiro Pix de R$ 100, clique em **Conciliar**. Selecione **Mensalidade**, escolha janeiro e adicione R$ 65 à divisão.
3. Em **Dívida ou cantina**, escolha o registro de R$ 15 e adicione esse valor. Em **Vincular lançamento existente**, escolha a rifa e adicione R$ 20. Restarão R$ 0,00.
4. Escreva uma justificativa fictícia. Clique em **Revisar divisão** e depois em **Confirmar**. O extrato passa a mostrar **Conciliado**.
5. Abra o movimento de novo. Consulte o histórico e use **Desfazer conciliação** com outra justificativa. Confirme. Os R$ 100 ficam livres e os três vínculos são desfeitos. O histórico mantém as duas decisões.
6. Experimente distribuir apenas R$ 40,50 do mesmo Pix na mensalidade de janeiro. Restarão R$ 59,50 no Pix. Use **Ver saldo do item** para conferir os R$ 24,50 pendentes nessa competência.

Para testar R$ 130, escolha o movimento do familiar e duas competências disponíveis. Para conferir uma mensalidade já lançada, use **Vincular lançamento existente** e escolha o registro manual. Uma cobrança já paga deve ser conciliada pelo seu lançamento. **Deixar pendente** descarta o rascunho e preserva confirmações anteriores.

## Efeito financeiro

- A importação não cria receitas nem despesas. Vincular uma receita ou despesa registrada só consome o valor disponível para conciliação desse registro. Rifas são vinculadas à arrecadação já lançada pelo módulo original. O sistema atual não possui uma reserva individual de bilhetes para baixar.
- Para mensalidades, vale o valor armazenado na competência. A dívida da cantina conserva a data da venda. O momento do recebimento vem do Pix. Quitar uma dívida não registra outra venda.
- A ficha guarda as parcelas confirmadas. O saldo disponível do destino é o valor de origem menos as parcelas ainda válidas de todos os Pix. O excedente permanece sem distribuição. Valores são inteiros em centavos.
- Receita nova, despesa nova, doação com evidência, estorno bancário e transferência interna são classificações manuais distintas no registro do PicPay. Uma transferência não gera receita. Não há sugestão automática. A justificativa é obrigatória e nunca se deve digitar CPF, chave Pix, nome completo ou credencial.
- Ignorar exige justificativa e mantém o movimento nos totais bancários. O extrato aceita conciliação apenas de movimentos confirmados. Uma alteração posterior de valor, sentido, instante ou estado bancário de uma conciliação ativa exige revisão. O saldo interno e a diferença continuam aguardando data de corte e saldo de abertura.

**Limite da simulação.** Os vínculos, os novos lançamentos simulados e as baixas existem na área PicPay. A tela de mensalidades original, devedores, caixa e relatórios continuam lendo os registros antigos. O código original salva listas completas em `axe_financeiro`. Alterá-las em paralelo poderia apagar uma baixa ou um lançamento posterior. Antes de usar dinheiro real é preciso integrar essas leituras e as operações manuais antigas, incluindo isenções por período, e testar conflitos entre telas. Até lá, não usar este fluxo como quitação oficial.

## Como se evita uma dupla distribuição

O Worker lê a ficha do movimento e os saldos dos itens escolhidos. Confere os IDs e valores de origem com a sessão do usuário. Cada movimento e cada destino tem sua própria versão. O servidor calcula os totais e envia uma única atualização para `picpay/contas/{conta}/manual`.

| Caminho | Conteúdo |
| --- | --- |
| `fichas/{movimento}` | Versão, valor de referência, sentido, data, total, situação, parcelas e ID do evento |
| `destinos/{tipo}_{id}` | Valor utilizado em todos os Pix, limite e versão do registro |
| `historico/{movimento}/{evento}` | Autor autenticado, horário do servidor, ação, justificativa, revisão, antes e depois |

As regras verificam a próxima versão de cada destino e da ficha no instante da gravação. Revalidam o movimento, a autorização, o registro original e o vínculo com o evento. O Worker verifica a soma das parcelas e controla os caminhos da atualização. Só a identidade específica do conciliador grava nessa área. O navegador e o sincronizador não têm permissão de escrita direta.

Se dois operadores usam a mesma versão, só a primeira gravação válida passa. Uma regra recusada cancela o lote inteiro. Após conflito ou perda da resposta, reabrir o movimento e consultar o histórico antes de tentar novamente. O extrato lista até 500 movimentos dos últimos 30 dias. O detalhe relê a ficha individual. O histórico é paginado em blocos de 10 eventos. Cada movimento admite até 12 parcelas ativas.

Todos os usuários ativos aprovados para PicPay podem conciliar. Apenas o Supremo ativo pode desfazer. A reversão solta todas as parcelas daquele movimento, descontando-as dos totais atuais dos destinos. Conserva pagamentos posteriores, a origem e os eventos anteriores. Para corrigir uma confirmação, o Supremo desfaz e então um autorizado refaz a distribuição.

## Verificação local

Na raiz do repositório, com Node 24, Firebase CLI, Java compatível e dependências do Worker instaladas, execute em ambiente descartável.

```powershell
Push-Location worker
node build.js
npm.cmd test
Pop-Location
node tests/picpay.cjs
firebase.cmd emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
node tests/previa.cjs ../previa.html
```

Os testes usam Auth e RTDB locais, Miniflare e um provedor simulado. Não abrir o index.html do projeto como ambiente de teste. O teste isolado verifica inclusive duas gravações concorrentes, tentativa de alteração da auditoria, interrupção, repetição, reversão, divisão em três e preservação de pagamentos posteriores.

## Desligamento e retorno

A configuração de produção permanece inativa. O Worker exige compilação de teste e `CONCILIACAO_ATIVA` habilitada para aceitar a rota manual. A identidade temporária do emulador usa a marca `picpay_conciliar`, UID próprio em `picpay/controle/conciliador` e nenhum perfil humano. O arquivo de exemplo contém apenas nomes de variáveis. Nenhuma credencial real foi criada.

Para suspender apenas a conciliação no ambiente de teste, desabilitar a opção e reiniciar o Worker de teste. O extrato continua independente. Não apagar o histórico nem os destinos. Para desfazer uma decisão, usar a reversão do Supremo. Para voltar o código de desenvolvimento ao ponto anterior, usar um commit de reversão da Etapa 5, com referência anterior `97824b2fadb87186ae70dc7b1d7fab10715c23e7`. Seguir ROLLBACK.md para recuperação. “A origem” continua sendo a tag `pre-integracao-picpay`.

A publicação continua bloqueada. Ainda são necessárias a validação do contrato REST e das cotas em uso real, a integração segura das baixas com as telas antigas, nova cópia de segurança com restauração isolada e autorização expressa. A Etapa 6 depende de aprovação separada.
