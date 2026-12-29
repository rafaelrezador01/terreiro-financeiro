# Etapa 7 · Agenda, alertas e Modo Gira

Entrega para a branch `desenvolvimento-picpay`, com banco fictício, Firebase Emulator Suite e Miniflare. Nenhum agendamento foi instalado na Cloudflare. A integração, o Modo Gira e a agenda permanecem desativados no pacote padrão. Este ensaio não usa a conta real do PicPay e não gera cobrança adicional.

## Testar uma gira na prévia offline

1. Abra **previa.html**. Em **Abrir uma gira**, informe o nome de um evento fictício, o caixa inicial de R$ 100 e, se quiser, rifas e pendências. Confirme. O horário de São Paulo e o responsável simulado aparecem junto à posição do banco.
2. Clique em **Encerrar período e conferir**. O corte fixa o fim da janela. A prévia acrescenta dois Pix fictícios, de R$ 25 e R$ 60. A posição bancária ainda é a anterior ao corte.
3. Selecione **Cantina** para o Pix de R$ 25 e **Fora da gira** para o de R$ 60. O segundo continua no extrato. Não deixe a coincidência de horários decidir por você.
4. Selecione **Entrada**, **Dinheiro** e **Cantina**. Adicione R$ 15. Informe R$ 115 em dinheiro contado. Clique em **Revisar fechamento**. O resultado será provisório enquanto a posição bancária estiver atrasada.
5. Antes de confirmar, use **Atualizar extrato** e revise o fechamento novamente. O resultado esperado é R$ 40 de receitas, R$ 115 no caixa e diferença física de R$ 0. A posição bancária recebe os dois Pix, mesmo que apenas um pertença à gira.
6. Confirme o fechamento e abra seu resumo no histórico. Para testar uma divergência, repita o ensaio com caixa contado de R$ 114. Recarregar a prévia apaga somente a demonstração em memória.

A prévia mostra a próxima rotina simulada. Ela não dispara consultas em segundo plano. O disparo agendado é exercitado no teste integrado local.

## O que fica registrado

A rota de desenvolvimento `POST /v1/gira` exige autenticação e as autorizações de conciliação e sincronização. Usuários ativos aprovados e o Supremo podem operar a gira. Cada operação identifica o usuário pela sessão. O navegador não escolhe quem assina o registro.

- A abertura guarda o evento, o responsável, o horário, o caixa, a posição do banco com sua data, as rifas e as pendências.
- O corte encerra a janela de análise. A conferência usa o extrato salvo. A seleção de um Pix é explícita e não cria lançamento, não efetua baixa e não altera uma conciliação.
- O fechamento distingue entradas e saídas por categoria e forma. O caixa esperado soma apenas os movimentos em dinheiro ao caixa inicial. O cartão a receber fica separado. Transferências alteram o saldo da forma correspondente e não entram nas receitas ou despesas.
- O fechamento é provisório se faltar posição na abertura ou atualização até o corte, houver consulta malsucedida, período incompleto, movimento pendente ou sem decisão, ou divergência no caixa. A diferença de caixa físico é independente da diferença entre saldo bancário e saldo interno. Esta última continua aguardando a data inicial e o saldo de abertura.
- O resumo é uma fotografia da conferência. Um fechamento provisório já confirmado não é promovido automaticamente nem reescrito por uma sincronização posterior. Prefira aguardar o extrato antes da confirmação. Uma revisão formal de fechamento já confirmado ainda precisa de um fluxo próprio.

O Worker recalcula os totais e verifica a versão e o lote do extrato. As regras locais exigem a gravação conjunta de `giras/atual` e `giras/historico/v_N` na conta autorizada. O histórico só aceita novas revisões. A identidade do conciliador grava a gira. O sincronizador pode ler apenas a fase da gira, sem consultar os valores de caixa. Os nós financeiros originais permanecem intocados.

A tela consulta as dez revisões mais recentes e mostra os fechamentos nelas contidos. Há espaço para 40 linhas manuais agregadas e até 100 decisões bancárias por fechamento. Movimentos adicionais ficam sem decisão e tornam o resultado provisório. O rascunho de conferência é temporário até a confirmação. Ele não é uma segunda escrituração das vendas do sistema.

## Agenda e alertas

O teste integrado chama o evento agendado do Worker de teste. A única saída bancária possível nesse evento é o serviço simulado `FAKE`. O pacote padrão não contém um gatilho cron configurado. A configuração de ensaio fica em `agenda/config` e o estado em `agenda/estado`, dentro da conta. A frequência é independente da tela aberta.

| Parâmetro | Escolha de ensaio |
| --- | --- |
| Relógio | Uma verificação a cada dez minutos, com dia e hora de São Paulo |
| Frequência normal | 60 minutos |
| Durante a gira aberta | 10 minutos |
| Conferência diária | Primeira janela disponível a partir das 5h, combinada com a rotina se coincidirem. O teste integrado usa 0h para não depender da hora de execução. |
| Teto automático escolhido | 48 ciclos diários por conta, incluindo tentativas malsucedidas |
| Atualização manual | Continua separada, sujeita aos limites de IP, de usuário e à trava compartilhada de 60 segundos |

O teto de 48 é uma proteção local de ensaio. Não representa uma franquia contratual do Banco MCP. A rotina exige um autorizador ativo configurado no emulador. Reserva o ciclo e a trava em uma atualização atômica. Disparos repetidos não duplicam a importação. A rotina reutiliza a janela de 30 dias, a paginação e os IDs estáveis da Etapa 4. Falhas adiam novas tentativas. Um limite do provedor impõe espera mínima de uma hora. Problemas de autorização, consentimento ou conta suspendem o agendamento até revisão.

Os alertas aparecem na tela quando os dados são carregados. Cobrem consulta malsucedida, posição ausente ou com mais de uma hora, período incompleto, pendências financeiras, agenda suspensa e diferença de caixa. Não há envio de e-mail, mensagem ou notificação externa.

## Cotas e evidências

| Cenário sintético de 24 horas | Verificações do relógio | Ciclos de consulta |
| --- | ---: | ---: |
| Dia comum | 144 | 24 |
| Gira das 18h às 22h | 144 | 44 |
| Gira aberta o dia inteiro | 144 | 48, com pausa no teto |

Os cenários acima foram exercitados com relógio simulado. Cada ciclo faz uma leitura de estado, contas e saldo, mais uma a cinco páginas de transações. O máximo teórico, com uma repetição por operação, é de 16 chamadas ao provedor por ciclo ou 768 no teto de 48 ciclos. Uma chamada ao provedor não equivale a uma invocação do Worker. Os totais excluem tráfego manual, autenticação e conexões com o Firebase.

- [Limites da Cloudflare](https://developers.cloudflare.com/workers/platform/limits/) indicam 100 mil requisições por dia, 50 subrequisições por invocação, cinco gatilhos cron por conta e 10 ms de CPU por execução no Free. Um [gatilho em UTC](https://developers.cloudflare.com/workers/configuration/cron-triggers/) bastaria para o cenário. Nenhum foi criado.
- O [Firebase Spark](https://firebase.google.com/pricing) inclui 100 conexões simultâneas, 1 GB armazenado e 10 GB de download mensal no Realtime Database. São cotas compartilhadas com o restante do sistema.
- A [documentação do Banco MCP](https://banco.mcp.ai/docs) descreve limite interno de duas requisições por segundo por aplicativo Pluggy. O simulador integrado usa o espaçamento do importador. Isso não comprova a frequência efetiva de atualização do PicPay nem a permissão de uso REST contínuo na assinatura.

**Resultado de capacidade** — as contagens estimadas de disparos e chamadas bancárias por execução cabem nos limites numéricos examinados. O emulador não certifica o consumo de CPU de 10 ms, o total real de subrequisições nem o volume mensal do Firebase. Não ativar a rotina real até validar esses pontos, o contrato REST e o consumo conjunto dos usuários. Se alguma cota gratuita não comportar o uso, manter a rotina desligada e revisar o desenho sem contratar um plano pago.

## Repetir o ensaio

Na raiz do repositório, com as dependências das etapas anteriores instaladas, use somente os emuladores descartáveis.

```powershell
Push-Location worker
node build.js
npm.cmd test
Pop-Location
node tests/picpay.cjs
firebase.cmd emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
node tests/previa.cjs ../previa.html
```

O teste local cria autorizadores, contas e dados sintéticos em uma instância vazia. O teste de concorrência verifica duas tentativas de abertura, o corte, a recusa de lote desatualizado e de fechamento repetido e a preservação dos registros anteriores. A rotina de teste verifica também a pausa por autorização expirada.

## Desligamento e reversão

O Worker padrão continua sem gatilhos, com as opções de ativação falsas. No ensaio local, desativar `AGENDA_ATIVA` suspende a rotina. Desativar `GIRA_ATIVA` indisponibiliza as operações de gira. Preservar registros e históricos em qualquer recuperação. A referência anterior de desenvolvimento é `8b33f78c3112475e354be6f8c77983fe2dece321`. Para retornar a ela, reverter o commit da Etapa 7 sem reescrever o histórico. A tag de “A origem” e as instruções de ROLLBACK.md permanecem válidas.

A Etapa 8 não foi iniciada. Uma futura publicação continua condicionada a autorização expressa, à integração segura com os módulos originais, à validação das cotas e a backup atualizado com restauração bem-sucedida em ambiente isolado.
