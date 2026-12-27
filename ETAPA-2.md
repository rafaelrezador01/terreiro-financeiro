# TULUCA | Preparação para o PicPay

Desenvolvimento em `desenvolvimento-picpay`. Referência original em
`pre-integracao-picpay`. As configurações abaixo são para teste local.
Nada nesta etapa cria uma conexão bancária, sincroniza dados ou liquida pagamentos.

## Decisões de acesso

- A primeira entrada com Firebase Authentication só pode criar uma solicitação
  inativa em usuarios_acessos. Uma conta no Auth não equivale a acesso ao sistema.
  O Supremo confere a identidade por canal independente, revisa as permissões
  e ativa o usuário em Configurações. Essa aprovação inclui o PicPay.
  O bloqueio remove a aprovação bancária. A reativação exige nova confirmação.
- Contas antigas mantêm as funções originais. Como o sistema permitia
  autoativação, não há prova de aprovação anterior apenas pelo campo ativo.
  Para cada usuário antigo reconhecido, o Supremo seleciona “Autorizar acesso
  ao PicPay”. A retirada dessa autorização preserva o acesso aos módulos antigos.
  Supremo ativo tem autorização implícita. Não há migração automática.
- Os atalhos de permissões existentes não concedem acesso ao novo módulo.
  As permissões app_banco_* continuam valendo para importações locais OFX/CSV.
  O risco de permissões amplas no financeiro original foi aceito para pessoas
  conhecidas. Antes de implantação, revisar a lista de contas ativas antigas.
  Não assumir que toda conta antiga é confiável.
- Consultar saldo e extrato, conciliar e solicitar sincronização ficam disponíveis
  a todos os ativos aprovados para o PicPay. Só o Supremo ativo pode desfazer
  conciliações. Nem mesmo o Supremo escreve diretamente no saldo ou extrato.
  O tratamento de excedente será manter a diferença pendente de classificação.
  Não usar saldo de abertura nem data de corte até a definição dos dois.

## Contrato de autorização para as etapas seguintes

O caminho picpay é separado dos quatro nós existentes. Em produção não foi
provisionado. O teste inicializa apenas valores fictícios no emulador.

| Caminho relativo a picpay | Uso |
|---|---|
| controle/ativo | Chave de servidor. Só true permite operações. |
| controle/conta | Identificador interno opaco da única conta autorizada. |
| controle/sincronizador | UID de serviço com atributo personalizado picpay_sync igual a true e sem perfil humano. |
| autorizacoes/conciliar, autorizacoes/sincronizar | Marcadores booleanos de permissão para ativos aprovados. |
| autorizacoes/desfazer | Marcador restrito ao Supremo ativo. |
| contas/{conta}/saldo | Valor em centavos e instante numérico. |
| contas/{conta}/transacoes | Índice por instante. Consulta ordenada com até 100 itens finais ou por ID. |
| contas/{conta}/sincronizacoes | Resumo por ID, somente inclusão pelo serviço. |
| contas/{conta}/conciliacoes | Leitura por ID. Escrita fechada nesta etapa. |

Os marcadores autorizam a consulta da permissão, não executam comandos.
Nenhum cliente pode criá-los ou alterar o controle. Na Etapa 3, o servidor
deverá verificar a identidade e revalidar a ação no contexto do usuário
a cada solicitação. Exigir valor true e recusar se houver erro ou ausência.
Nunca confiar em estado vindo do navegador ou usar o acesso administrativo
do emulador em produção. O sincronizador não tem acesso ao financeiro original,
a perfis, a conciliações nem à auditoria. O formato de dados dos testes é
mínimo e interno. Confirmar o contrato do provedor antes da ingestão real.

## Teste reproduzível

Usar Node.js 24, Java 25 e Firebase CLI 16.0.1. Executar na raiz do clone
de desenvolvimento em ambiente local com portas 19199 e 19104 livres.
Não trocar o ID demo por um ID de produção. Não abrir o HTML contra os
serviços reais. Os testes usam apenas funções extraídas do HTML com adaptadores
locais e identidades fictícias. Não usar emulador compartilhado.

```sh
node tests/picpay.cjs
firebase emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs"
```

No PowerShell, pode-se chamar firebase.cmd. O teste verifica as regras em memória,
exige uma base inicialmente vazia e limpa a raiz do namespace descartável ao terminar.
Usa o Auth Emulator para gerar identidades locais. A configuração administrativa
é usada apenas para preparar o cenário, desligar e limpar.

O teste deve confirmar o bloqueio a anônimos, pendentes, antigos sem autorização,
usuários inativos e serviço indevido. Também cobre aprovação e revogação pelo Supremo,
restrição de reversão, isolamento do serviço, escopo de conta, paginação,
negação de escrita direta, preservação das importações e de lançamento posterior
ao desligamento. Ver ROLLBACK.md para recuperação do código e dos dados.

## Limites e condição de saída

- Nenhum Worker, segredo, chamada ao Banco MCP ou tarefa agendada foi criado.
  As operações de sincronização e conciliação serão implementadas separadamente.
  Antes de fazê-lo, confirmar limites do plano e permissão para uso contínuo.
- A autenticação do Firebase ainda pode criar identidades. As novas regras
  controlam o acesso ao aplicativo. Uma mudança no cadastro do Auth em produção
  dependerá de aprovação distinta. Não publicar regras ou HTML nesta etapa.
- A auditoria no legado é feita pelo aplicativo e não é obrigatória em toda
  gravação pelas regras. A implantação futura precisa tratar concorrência e
  auditoria das novas operações no servidor. A recusa de um update parcial
  não basta para impedir duas conciliações simultâneas.
- Não foram testadas telas no navegador contra dados reais. Os testes do Auth
  cobrem a parte suportada pelo emulador e não validam recuperação integral de
  usuários ou credenciais. Exigir novo backup e teste antes da publicação.
