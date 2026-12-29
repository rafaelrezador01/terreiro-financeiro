# Etapa 6 · Sugestões de conciliação

Versão para desenvolvimento e ensaios com dados fictícios. O extrato, o saldo e os módulos em produção permanecem inalterados. As sugestões são calculadas no navegador, sob demanda, sem serviço de IA, consulta bancária ou agendamento.

## Experimentar a prévia

Abra **previa.html** no navegador. Não é necessário fazer login. Recarregar a página descarta as alterações locais.

1. Abra **Conciliar** no primeiro Pix, de R$ 130 do Participante B. Veja as duas competências de R$ 65, o motivo e a confiança alta.
2. Clique em **Usar no rascunho**. É possível remover parcelas, alterar a distribuição ou fechar sem salvar. A confirmação exige justificativa, revisão e um segundo clique em **Confirmar**.
3. Reabra o movimento para consultar o histórico. Na prévia, o perfil simulado é Supremo e pode desfazer. A reversão registra outra decisão e preserva pagamentos posteriores.
4. No Pix de **Familiar de exemplo**, abra **Outra pessoa fez o pagamento?**. Escolha **Participante C**, indique o motivo fictício e salve a associação. A sugestão passa a mostrar duas competências e confiança média. Selecione **Sem associação** e justifique para remover.
5. Procure **Pix sem identificação**. Mesmo com o valor exato de uma mensalidade, a tela pede revisão sem oferecer distribuição. Procure também **Oficina de exemplo** para ver a explicação de uma despesa recorrente.

## Como a decisão é formada

As regras são determinísticas. O mesmo conjunto de dados e saldos produz a mesma análise. A confiança é qualitativa e sempre vem acompanhada de um motivo.

| Evidência | Resultado |
| --- | --- |
| Pessoa única, competências abertas e soma exata | Confiança alta para uma competência ou para o conjunto completo. Não escolhe uma combinação arbitrária entre várias. |
| Pagamento parcial, excedente ou terceiro associado | Confiança média. Só o valor disponível pode entrar no rascunho. |
| Pagamento já lançado | Prioriza o vínculo com o registro confirmado da mesma pessoa e data. |
| Cantina | Exige dívida, venda vinculada e data de gira compatíveis com o dia do pagamento em São Paulo. Preserva a data da venda. |
| Rifa | Exige rifa ativa, reserva individual, pessoa, valor e lançamento compatíveis. Múltiplas reservas possíveis exigem revisão. |
| Doação | Exige identificação e intenção explícita na descrição. A categoria bancária sozinha não serve como evidência. |
| Despesa | Usa o fornecedor e até 12 registros anteriores confirmados. Só sugere categoria já existente e consistente. |
| Homônimo, dados contraditórios ou identificação ausente | Confiança baixa e revisão manual. Nenhum rascunho sugerido. |

Movimentos bancários pendentes, estornados, ignorados ou já conciliados não recebem uma nova sugestão. A tela considera as isenções e o valor da competência. A consulta verifica o saldo disponível após outros Pix. A regra de terceiros vale só para aquela movimentação e não cria uma preferência permanente por nome.

## Proteções e limites

- A lógica de `sugestoes.mjs` recebe somente uma função de consulta. A prévia usa memória volátil. A versão integrada usa a rota autenticada de conciliação da Etapa 5, restrita à compilação de teste.
- `picpay/contas/{conta}/manual/regras` controla a ativação e as famílias de regras no emulador. Sem ativação, a tela manual continua disponível. A opção de vincular lançamento existente é verificada prioritariamente.
- `manual/pagadores/{movimento}/v_{revisão}` registra associação ou remoção com autor, hora do servidor, motivo e IDs anterior e atual. Não duplica nomes nem documentos. A consulta recupera apenas a última revisão. Não inserir dados pessoais nas justificativas.
- A alteração de vínculo é uma ação explícita e independente da confirmação financeira. Somente usuários ativos autorizados ou o Supremo podem solicitar essas operações. A gravação passa pela identidade restrita do conciliador. O navegador e o sincronizador não escrevem diretamente.
- A consulta de saldos confere no máximo 12 destinos em uma solicitação. A decisão final segue as verificações de saldo, versão e gravação atômica da Etapa 5. Um vínculo alterado durante a revisão invalida a proposta anterior. A auditoria registra a versão do vínculo de uma sugestão confirmada. Só o Supremo pode desfazer a conciliação.
- O importador ainda deixa o nome vazio enquanto o campo da contraparte não for validado. A prévia simula esse campo, reservas individuais e data de gira explícita. Esses dados não são garantidos pelos módulos originais. Na falta de evidência, o operador deve conferir manualmente.
- As baixas continuam isoladas no PicPay. Os módulos de caixa, mensalidades, dívidas e relatórios originais permanecem inalterados. Não usar o ensaio como quitação oficial. O saldo interno e a diferença ainda aguardam as decisões sobre abertura.
- Não houve uso de plano pago ou recurso de produção. Os testes locais não medem o consumo real de CPU do Worker nem comprovam as cotas em produção. Permanecem as condições de publicação descritas nas etapas anteriores.

## Repetir os testes

Com as dependências da Etapa 5 instaladas, execute na raiz do repositório com os emuladores descartáveis.

```powershell
Push-Location worker
node build.js
npm.cmd test
Pop-Location
node tests/picpay.cjs
firebase.cmd emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
node tests/previa.cjs ../previa.html
```

Use somente a prévia para a demonstração offline. O arquivo index.html principal contém a configuração original do sistema.

## Retorno

Para suspender as sugestões no ensaio, desative `manual/regras/ativa` no emulador. A conciliação manual permanece disponível. Para voltar ao código da Etapa 5, use um commit de reversão da Etapa 6. A referência anterior é `9e10ec300501f85a8b8a6724bbfa6b885b6b37a7`. Preserve o histórico de decisões e os lançamentos posteriores. Consulte ROLLBACK.md antes de qualquer recuperação. “A origem” continua preservada.

A Etapa 7 e qualquer publicação dependem de aprovação separada.
