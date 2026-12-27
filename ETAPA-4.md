# TULUCA | Etapa 4 • Extrato PicPay

**Implementação local com dados fictícios. A validação com o PicPay real está pendente.**
A integração continua desligada. Não houve implantação, alteração de regras em produção, acesso a contas bancárias, criação de credenciais, movimentação financeira ou contratação de serviços.

## O que foi preparado

- A página Banco PicPay aparece somente quando o recurso está habilitado para um usuário ativo aprovado ou para o Supremo ativo. O módulo original de importação OFX/CSV continua separado.
- POST /v1/extrato lê a posição salva, as movimentações da janela e as últimas dez consultas registradas. Exige autenticação, autorização e corpo vazio em JSON. O navegador não escolhe a conta.
- POST /v1/atualizar-extrato solicita uma consulta manual. Está bloqueado fora da compilação de testes até a confirmação do formato real. Não força atualização da instituição nem inicia Pix.
- Janela de 30 dias civis incluindo hoje em São Paulo. Os limites consideram UTC−3 para a janela atual. Os movimentos guardam instante e data original com fuso. Valores em centavos inteiros. Somente movimentos confirmados entram nos totais exibidos. Saldo bancário não é saldo interno.
- Os filtros refinam a lista, sem alterar os cartões do período. Pesquisa por nome, descrição e valor, datas, sentido, forma, categoria e situação bancária. Exibição de 20 movimentos por página. Última consulta registrada, última atualização do provedor, último movimento e último sucesso ficam separados. Não há agendamento.
- Não gerar receita ou despesa pela importação. Não há conciliação nesta etapa. O saldo de abertura e o corte ainda não foram definidos. Diferença e saldo interno PicPay não são calculados.
- A prévia HTML usa a mesma tela, com um simulador no lugar do Worker. Ela proíbe conexões externas e não grava dados. Abrir a prévia, nunca o index.html original para teste.

## Limites e proteção

O novo caminho picpay/contas/{conta}/extrato contém posicao, movimentos e historico.
A conta interna deve identificar exclusivamente a conta PicPay confirmada. O serviço compara o identificador configurado em MCP_ACCOUNT_ID com o vínculo privado em picpay/controle/vinculo na reserva. O vínculo é o resumo SHA-256 de PicPay: seguido do UUID da conta em minúsculas. Não reutilizar a conta interna para outra conta física. Se uma reconexão trocar o ID, interromper e revisar a correspondência antes de reativar.

O ID estável no escopo da conta forma a chave de gravação. O mesmo ID substitui os campos bancários do mesmo registro. Duas transações de mesmo valor com IDs diferentes permanecem distintas. Atualizações de pendente para confirmada são aceitas. A regressão de confirmada para pendente é recusada pelas regras. Nada do financeiro original é escrito pelo sincronizador.

A reserva compartilhada com a verificação de conexão limita tentativas a uma por minuto. A atualização de posição, transações e histórico usa uma única operação atômica. A regra exige a reserva correspondente, conta permitida, solicitante ainda aprovado e janela de gravação válida. Erros de acesso anteriores à reserva não geram histórico financeiro. Se a reserva perder validade, o erro também pode não ser registrado.

Lotes vazios, incompletos, divergentes ou com ID ausente ou conflitante não substituem a última posição válida. Não excluir por ausência em uma resposta. Deve-se revisar lançamentos omitidos na origem e identidades sem ID estável antes de habilitar o uso real. Não há painel de revisão manual nesta entrega.

São no máximo cinco páginas de cem movimentos por tentativa, com recusa de lote maior. Uma atualização completa consome de quatro a oito consultas externas sem retentativas. O Worker lê até 501 movimentos no Firebase para detectar excesso e limita a resposta a 500. Se necessário, exibe aviso e omite totais parciais. A tela não baixa o histórico bancário inteiro. A chave técnica, os IDs de conta e os tokens não ficam no frontend.

## O que ainda precisa de confirmação

**Confirmado na [OpenAPI do Banco MCP](https://api.mcp.ai/api/openfinance/_openapi)** — os caminhos connections/status, accounts/detail, accounts/balance e transactions/list e os parâmetros de conta, datas, página e tamanho da página. Ver também [Banco MCP para desenvolvedores](https://mcp.ai/openfinance).

**Hipótese** — a estrutura interna de result. A especificação pública usa exemplos vazios para esses retornos. Os nomes, tipos, sinais, status, campos opcionais e convenções de paginação usados pelo simulador não estão confirmados para dados reais. A tela demonstra comportamento local. O código não deve ser ativado trocando apenas as flags.

1. Antes de qualquer leitura real, obter autorização específica para a conta exclusiva, confirmar uso sem cobrança adicional e verificar escopo do conector. Limitar a primeira leitura ao formato do status, conta, saldo e menor amostra possível de movimentos. Não solicitar tokens pelo chat. Não registrar valores, nomes ou respostas brutas.
2. Se o conector MCP oferecer uma estrutura diferente da REST, manter a trava até confirmar o contrato REST por canal autorizado. Validar ID estável, conta, moeda, sinal, status, fuso, total de páginas e campos sensíveis. Atualizar testes com exemplos anonimizados.
3. Só após autorização própria para configuração, usar Workers Secrets para MCP_ACCOUNT_ID e demais variáveis da Etapa 3. Manter EXTRATO_ATIVO, PICPAY_ATIVO, SONDA_ATIVA e o controle no Firebase desligados. Não configurar a origem HTTPS do Worker no HTML antes da aprovação. Não criar projetos ou contratar planos.
4. Verificar consumo real de CPU, limites do Banco MCP e tráfego do Firebase. Os testes locais não comprovam que a carga cabe na conta gratuita. Não migrar de plano. Exigir novo backup validado e autorização antes de publicar.

## Repetir os testes

Em clone limpo da branch de desenvolvimento, seguir os comandos da seção de testes em ETAPA-3.md. Node 24, Java 25, Firebase CLI 16.0.1, emuladores isolados com banco vazio. O comando de teste integrado também executa os cenários do extrato.

Para gerar apenas uma prévia offline, executar na raiz do repositório:

```sh
node tests/previa.cjs ../previa-extrato.html
```

Testados localmente: duplicidade na paginação, reimportação, Pix distintos de mesmo valor, pendente que é confirmado, falha de gravação sem alteração parcial, resposta vazia, recusa de conta divergente, janela de São Paulo, teto de volume, proteção de acesso e preservação dos nós axe_financeiro e app_banco. A interface foi exercitada em DOM simulado, incluindo filtros, paginação, recarga, exibição segura de texto e descarte da tela.

Para desligamento e recuperação, consultar ROLLBACK.md. Não restaurar a raiz de produção com uma cópia antiga. Nenhuma mudança na data de abertura, no saldo interno ou nos lançamentos históricos está autorizada por esta etapa.
