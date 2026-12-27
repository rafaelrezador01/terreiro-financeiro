# TULUCA | Etapa 4.1 — Leitura do formato PicPay

**Escopo** — adaptação local a partir da estrutura observada na leitura anterior do Banco MCP. Todos os valores e identificadores dos testes são fictícios. Sem nova consulta bancária, sem implantação e sem mudança de plano. Esta nota atualiza as hipóteses de formato do documento ETAPA-4.md.

## O que mudou

| Origem | Leitura adotada |
|---|---|
| Contas | A operação accounts/list consulta a conexão configurada com filtro BANK. Exige uma correspondência única do ID, instituição PicPay, conta corrente e BRL. A lista não é usada como saldo. |
| Saldo | accounts/balance deve retornar um único item da conta esperada. Apenas results[0].balance.balance determina o saldo exibido. updateDateTime é a hora da posição fornecida pelo banco. |
| Detalhes | automaticallyInvestedBalance e blockedBalance são opcionais e informativos. Não são adicionados ou subtraídos. closingBalance não substitui o saldo corrente. Ausência de campo não equivale a zero. |
| Extrato | transactions/list fornece account, total, page, totalPages e results. A conta deve ser identificável em cada página. Identificadores adicionais em movimentos individuais, se presentes, devem concordar. |
| Movimentos | Os valores vêm como texto decimal. O sistema exige coerência entre sinal e tipo, preserva a data original e exibe no fuso de São Paulo. Os campos de apresentação usam description, operationType e category. |
| Privacidade | Dados completos de pagamento, CPF, titular, número da conta e respostas brutas não são copiados para a interface nem para o extrato persistido. Os textos passam por filtragem básica. Não inferir pagador da descrição. |

Essa versão recusa divergência de conta e moeda, erros parciais, paginação inconsistente, retorno truncado, alerta de incidente e sinais contraditórios. Na falha, o histórico técnico pode receber o motivo, sem substituir a posição ou as movimentações válidas. IDs de movimento permanecem estáveis no escopo da conta.

## O que continua provisório

A consulta anterior demonstrou débitos negativos confirmados. Créditos positivos, movimentos pendentes e estornos permanecem hipóteses testadas apenas com exemplos sintéticos. O conteúdo exato de account, as categorias e a representação de erros e incidentes ainda exigem confirmação. O nome da contraparte permanece vazio quando não há fonte validada.

A [OpenAPI pública](https://api.mcp.ai/api/openfinance/_openapi) confirma as rotas e os parâmetros, mas usa exemplos sem a estrutura detalhada de result. A confirmação pelo [conector MCP](https://banco.mcp.ai/docs) não comprova a equivalência integral da resposta REST. O Worker mantém a trava CONTRATO_PENDENTE fora do ambiente de teste. Não remover antes de validar respostas anonimizadas ou de obter autorização específica para uma leitura REST controlada, sem custos adicionais.

## Verificação e retorno

Repetir os comandos de ETAPA-3.md com os emuladores descartáveis. O simulador em worker/test/banco-ficticio.js não usa rede bancária. Os testes em worker/test/extrato.test.js cobrem a separação do saldo aplicado, inconsistências, moeda, data, sinal, duplicidade e privacidade. O ensaio integrado verifica também que uma página de outra conta é recusada sem alterar os movimentos nem o saldo.

Gerar a prévia com node tests/previa.cjs ../previa.html. A prévia funciona sem conexão externa. Não abrir index.html para ensaios contra produção. Para voltar ao estado de desenvolvimento anterior, comparar com o commit 1a50ababb e reverter somente as alterações desta etapa. A referência de produção “A origem” e as instruções de ROLLBACK.md continuam válidas.
