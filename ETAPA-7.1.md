# TULUCA · Etapa 7.1 · Integridade financeira

**Veredito em desenvolvimento** — Os cinco defeitos prioritários da revisão de `f80111a` têm correção e teste de regressão. O resultado vale para dados fictícios e emuladores. A Etapa 8 continua suspensa. A produção permaneceu intacta.

## O que muda para quem usa o sistema

| Caso | Comportamento verificado |
| --- | --- |
| Duas pessoas salvam a partir da mesma versão | A primeira alteração é preservada. A segunda é recusada e exige releitura e nova tentativa. Após repetir, os lançamentos A e B permanecem. |
| Uma mensalidade de R$ 65 já foi conciliada | A tela anterior atualizada bloqueia outra baixa. Uma tela desatualizada não consegue gravar a alteração da mensalidade e a receita duplicada juntas. |
| R$ 20 pagos de R$ 65, seguidos de reajuste | Restam R$ 45. Reajustes individuais e em massa só afetam novas cobranças. O padrão de novos cadastros é R$ 65 e continua configurável. |
| Pix de R$ 100 distribuído | Uma mensalidade de R$ 65 e uma dívida de R$ 15 geram R$ 80 adicionais. Os R$ 20 vinculados à rifa já lançada não geram nova receita. |
| A descrição menciona fevereiro, mas só janeiro está em aberto | Não há sugestão de janeiro. O motor confere meses por extenso, abreviações usuais, mês/ano e ano-mês. Dúvidas exigem conferência humana. |
| Uma transferência foi conciliada | O fechamento recusa reclassificação como rifa. A opção “Usar conciliação” respeita as parcelas e separa as transferências e os estornos do resultado. |
| Cartão no painel original | O detalhamento separa cartão dos meios bancários. O total histórico segue contábil. Não inferir saldo disponível ou liquidação do cartão a partir dele. |

## Como os dados são preservados

- `integridade.mjs` e `index.html` mantêm os índices persistidos e enviam apenas os registros alterados. Cada gravação exige uma versão nova e um evento de auditoria do usuário. A regra exige o evento de lote. O detalhe de cada alteração continua dependendo do cliente.
- `conciliacao.mjs`, `worker/src/firebase.js` e `database.rules.json` gravam juntos a ficha, o histórico, a revisão, os destinos usados e o reflexo financeiro. A tela usa esse reflexo para mostrar quitações, parcelas e lançamentos. Vincular um lançamento prévio não cria outro. As telas de conciliação usam os dados de origem e consultam o saldo do destino.
- Os perfis com acesso ao financeiro veem os valores e baixas que compõem o caixa. A projeção não carrega nomes do banco, identificadores do extrato, justificativas, descrições livres ou o saldo bancário. Transferências internas e estornos não geram receitas ou despesas automáticas.
- As permissões originais amplas permanecem como risco aceito. Não foi ampliada a autorização bancária. Reversão pelo Supremo libera somente a contribuição do Pix desfeito. Uma cobrança parcialmente conciliada não aceita complemento manual pela tela antiga. Conciliar o restante no banco ou solicitar revisão ao Supremo.
- `gira.mjs` e `painel-gira.mjs` exigem decisão explícita. Uma alteração da revisão das conciliações antes de salvar invalida o fechamento em preparação. Movimentos parciais ou em análise precisam ser revisados antes da inclusão. Um fechamento já gravado é um registro histórico.

## Evidências locais

- 60 testes automatizados passaram, incluindo nove novos em `worker/test/integridade.test.js`. Passaram a verificação de sintaxe do módulo HTML, o build do Worker, o teste da integração desligada e dois roteiros de interface em DOM simulado.
- O projeto descartável `demo-tuluca` usou o Auth em 127.0.0.1 na porta 19199 e o Realtime Database na porta 19104. A matriz em `tests/permissoes.cjs` registrou 53 operações permitidas e 418 negativas esperadas. Os ensaios adicionais de `worker/test/emulator.js` usaram Miniflare e banco fictício.
- A restauração isolada de uma cópia sintética por comparação integral passou. As regras carregadas foram comparadas com as do repositório. O lançamento B, posterior à cópia, continuou intacto. Não se validou um novo backup real nem o restabelecimento integral do Firebase Authentication.

Para repetir com as dependências locais e os emuladores instalados, usar a raiz do projeto com Node 24 e Java compatível.

```powershell
Push-Location worker
node build.js
npm.cmd test
Pop-Location
node tests/picpay.cjs
firebase.cmd emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
```

## Limites e recuperação

O desligamento deve manter o adaptador financeiro, a aprovação pelo Supremo e as regras de versionamento. A versão literal “A origem” serve para comparação isolada. Ela ignora as baixas derivadas e o formato novo de gravação. Seguir [ROLLBACK.md](ROLLBACK.md) e preservar os lançamentos posteriores.

Continuam pendentes a cobertura de nomes e reservas reais, a janela de 30 dias e o limite de 500 movimentos, a revisão de fechamentos provisórios já gravados e o tratamento humano de estornos do provedor. Não há classificação automática do excedente. Faltam a data inicial válida e o saldo de abertura. Não houve consulta a dados reais, validação de cotas externas nem ativação de serviços.

Antes de qualquer publicação, exigir autorização específica, nova cópia privada, restauração isolada bem-sucedida, validação de Auth e conferência do formato dos registros existentes. Não misturar versões de tela e regras nem substituir a raiz do banco por um backup anterior.
