# TULUCA · Operação e recuperação do PicPay

**Versão de ensaio.** A preparação local não habilita operações reais. Para ver a demonstração, abra apenas `previa.html`. O arquivo `index.html` do código contém a configuração do Firebase do sistema. Não o abra como demonstração nem o aponte para produção em um teste.

## 1. Instalar uma cópia local

1. Extraia o ZIP de código em uma pasta vazia. Não coloque backups, chaves ou arquivos de configuração da conta nessa pasta. Não copie `.firebaserc`.
2. Use Node 24 com npm, Firebase CLI, Java 25 e os emuladores Auth e Realtime Database já disponíveis. Reserve as portas locais 19199 e 19104. Não é necessário criar projeto, fazer login, configurar Cloudflare ou ativar faturamento para o ensaio.
3. No PowerShell, abra a pasta extraída e execute os comandos abaixo. Use `npm.cmd ci --offline --no-audit --no-fund` se o cache local estiver completo. Em outro computador, sem cache, a instalação padrão abaixo baixa as dependências fixadas pelo arquivo de versões. Use uma cópia nova, pois a instalação recria a pasta de dependências.

```powershell
Push-Location worker
npm.cmd ci --no-audit --no-fund
Pop-Location
& ./tests/ensaio-local.ps1
```

4. Aguarde a mensagem final do ensaio. Um teste interrompido não é aprovação. O roteiro compila o Worker, testa o pacote desligado, confere o HTML, os arquivos relacionados, o exemplo vazio e as regras e executa os emuladores em `demo-tuluca`. O [projeto de demonstração do Firebase](https://firebase.google.com/docs/emulator-suite/connect_auth) usa recursos locais. Os testes exigem base descartável vazia.
5. Para gerar outra prévia, escolha um arquivo novo e execute `node tests/previa.cjs ../previa-local.html`. Para conferir a decisão de publicação nesta versão, execute `node tests/prepublicacao.mjs --exigir-publicacao`. O código de saída 2 indica bloqueio previsto. Uma divergência nas verificações gera erro. O script não publica nada nem altera os controles do servidor.
6. A entrada `worker/src/index.js` atende HTTP e eventos agendados em ambos os builds. Apenas o build de teste direciona o SDK Firebase aos emuladores. O ensaio local intercepta a saída do Worker bancário e fornece respostas fictícias. O build padrão aponta para o Firebase do sistema e deve permanecer desligado até a autorização de produção.

## 2. Arquivos e configuração

| Componente | Local | Cuidados |
| --- | --- | --- |
| Site | `index.html`, módulos JS da raiz, `picpay.css` e `worker/src/errors.js` | Manter caminhos relativos. Verificar os nove arquivos importados. Atualizar só o HTML quebra o site. |
| Regras e índices | `database.rules.json` | O arquivo foi testado no emulador. Comparar com regras publicadas em leitura autorizada antes de qualquer mudança. |
| Servidor | `worker/src`, `worker/build.js`, `worker/package*.json` e `worker/wrangler.jsonc` | O perfil padrão está sem gatilhos. O perfil opcional de operação descreve o cron. Ambos vêm com as seis opções desligadas e sem rotas públicas. |
| Modelo vazio | `worker/.dev.vars.example` | Referência de nomes. Nunca preencher e versionar esse arquivo. |
| Controles | `picpay/controle`, `picpay/autorizacoes` e `usuarios_acessos` | Manter publicação bloqueada até revisar a combinação de regras, identidade e consentimento. |

Os valores reais ficam em armazenamento privado. As variáveis do servidor se dividem nos seguintes grupos.

- `FIREBASE_WEB_API_KEY` identifica o aplicativo Firebase. A autorização depende do Auth e das regras.
- `SYNC_UID`, `SYNC_EMAIL`, `SYNC_PASSWORD` pertencem ao sincronizador com atributo `picpay_sync`. `CONC_UID`, `CONC_EMAIL`, `CONC_PASSWORD` pertencem ao conciliador com `picpay_conciliar`. São identidades distintas, sem perfil humano. Os UIDs devem coincidir com `sincronizador` e `conciliador` no controle. Atribuir [permissões personalizadas](https://firebase.google.com/docs/auth/admin/custom-claims) somente em contexto administrativo confiável. Nunca incorporar uma chave administrativa ao Worker.
- `CONTA_INTERNA` identifica a conta no RTDB. `PICPAY_VINCULO` deve coincidir com `picpay/controle/vinculo` e com a saída de `vinculo()` em `worker/src/extrato.js` para a conta exclusiva. Os segredos bancários ficam apenas no serviço privado.
- Credenciais nunca entram no HTML, no Git, em capturas de tela, no chat ou no relatório. O acesso de um conector de conversa não provisiona o servidor.

### Perfil de operação preparado na branch

O perfil `operacao` em `worker/wrangler.jsonc` declara o vínculo privado `PICPAY_IMPORTACAO` com a entrada `Importacao` de `tuluca-picpay-dev`. O nome do perfil não cria um Firebase isolado. Manter o perfil sem implantação nos ensaios. O serviço bancário usa `PICPAY_DEV_TOKEN` e `PICPAY_DEV_CONTA`. Exige `IMPORTACAO_ATIVA=true` e vínculo correto antes da leitura. A conta vem do cofre do serviço. A verificação usa só o saldo e a importação usa saldo e extrato compacto.

O modo de amostra usa `PICPAY_LEITURA` e `PICPAY_PAINEL_ATIVO`. Qualquer um desses controles na ponte impede sincronização, conciliação e gira. O painel operacional exige `picPaySomenteLeitura=false`, uma origem HTTPS autorizada e `configPicPay.ativa=true`. A configuração entregue preserva a tela desligada.

| Função | Controles adicionais ao PICPAY_ATIVO e à autorização no Firebase |
| --- | --- |
| Consulta do histórico | EXTRATO_ATIVO |
| Atualizar manualmente | EXTRATO_ATIVO, SONDA_ATIVA e vínculo de importação |
| Conciliar e desfazer | EXTRATO_ATIVO e CONCILIACAO_ATIVA. Só o Supremo desfaz. |
| Abrir, cortar ou fechar gira | Controles de conciliação e GIRA_ATIVA |
| Agenda | Controles de atualização manual, AGENDA_ATIVA e configuração ativa da conta |

O cron opcional verifica a agenda a cada dez minutos. Em `picpay/contas/<conta>/agenda/config`, os campos do ensaio são `normal=60` e `gira=10` em minutos, `hora=0` em São Paulo, `limite=48` ciclos diários, `autorUid` de responsável ativo autorizado e `ativa` booleana. São valores de teste. Confirmar cotas antes de selecionar os valores de operação. O intervalo reduzido só vale na fase aberta. Uma rotina vencida e a conferência diária compartilham uma leitura. Cada ciclo usa uma consulta de saldo e de uma a cinco páginas de 100 movimentos, com uma repetição por falha HTTP 5xx. O teto de ciclos da agenda exclui consultas manuais.

Uma reserva compartilhada protege a atualização manual e a agendada por um minuto. Um lote com páginas repetidas, retorno incompleto, cartão, conta incorreta ou incidente de escopo incerto é recusado. O alerta específico sobre cartão de crédito fica registrado na posição sem impedir a leitura da conta corrente. Verifique o histórico antes de repetir operações interrompidas. Em bloqueio de autorização, suspenda a agenda e revise credencial, vínculo e consentimento antes de liberar o estado bloqueado. Preserve o histórico, o contador diário e a última posição.

## 3. Sequência de implantação futura

**Não executar neste pacote.** O checklist de `ETAPA-8.md` exige uma nova revisão do código e uma decisão expressa. A sequência serve para planejar uma janela autorizada.

1. Validar o contrato REST, o formato das respostas e o orçamento das contas. Implementar e testar o caminho de produção correspondente em desenvolvimento, mantendo os bloqueios até a validação. Compilar sem o modo de teste. Repetir o ensaio e registrar o novo commit exato.
2. Antes da janela, obter aprovação para a cópia atualizada. Suspender coordenadamente as escritas, inclusive clientes antigos ou offline. Confirmar que não há sincronização, fila ou operação pendente. Seguir a seção 5. Se o estado ou o código mudar, repetir a validação.
3. Com uma aprovação de publicação que identifique versão e janela, manter servidor, agenda, controle do RTDB e interface desligados. Preparar contas técnicas, acessos e versão do Worker sem tráfego. Verificar origem, limites, ausência de logs de conteúdo, rota e custo. Não liberar a integração com perfis de serviço compartilhados.
4. Tratar regras, índices e site como uma mudança coordenada. Durante a pausa, aplicar apenas o conjunto revisado. Garantir que nenhum cliente antigo continue fazendo gravações integrais. Conferir a versão do site e todos os módulos. Preservar as solicitações de cadastro inativas e o controle pelo Supremo.
5. Fazer conferências de leitura autorizadas do estado, perfis, relatórios, OFX e totais anteriores. Não criar lançamentos de teste em produção. Se houver mudança de total sem explicação ou rejeição indevida, manter o bloqueio e iniciar a recuperação.
6. Só com escopo expressamente autorizado, liberar inicialmente consulta ao responsável, conferir a conta, a data da posição e os valores. Uma sincronização que persiste dados é uma operação separada. Liberar conciliação para os usuários ativos aprovados apenas após as verificações. Só o Supremo desfaz e aprova novos usuários. Liberar a agenda por último, após medir consumo real e validar a interrupção.
7. Registrar horário, versão, responsável, verificações e decisão sem valores pessoais. Encerrar a pausa de forma coordenada. Suspender imediatamente em caso de divergência, conta errada, perda de autorização, duplicidade ou risco de exceder cotas.

## 4. Rotina e troca de credenciais

- A cada uso, conferir o horário da posição e a última atualização bem-sucedida. Uma importação vazia ou incompleta não comprova saldo zero. Não somar aplicações ao saldo fornecido pelo banco.
- Vincular um registro existente antes de criar nova receita. Manter o excedente pendente. Conferir o mês, as parcelas e o saldo livre. Uma sugestão exige confirmação humana. Em conflito de gravação, reler o registro antes de tentar de novo.
- Ao fechar a gira, atualizar a posição após o corte e conferir entradas, saídas, transferências, recebíveis e dinheiro físico. Se o fechamento for provisório, registrar a pendência. A versão atual não permite reabrir esse histórico para revisão.
- Em operação futura, revisar o consumo agregado de CPU, subrequisições, invocações, armazenamento, conexões e downloads. Em caso de 429, aguardar a janela. Se o consentimento expirar, interromper a rotina e renovar pelo canal oficial. Não repetir autenticações em sequência.
- Para trocar uma credencial, suspender agenda e acesso no servidor, identificar o segredo por nome e confirmar o titular e o escopo. Se houver suspeita de vazamento, revogar imediatamente. Gerar a substituição no provedor e guardá-la no cofre. Preservar UIDs e atributos ao trocar senhas. Mudança de conta requer revisão específica.
- Em janela aprovada, preparar uma versão sem tráfego usando o fluxo de versões de [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/). O comando comum `wrangler secret put` faz implantação imediata. Não utilizá-lo como teste. Validar a versão, confirmar o vínculo em leitura autorizada, promover somente com aprovação, invalidar a credencial antiga se ainda ativa e conferir a recusa de uso. Em caso de falha, manter a integração desligada.

## 5. Backup, restauração e desligamento

O procedimento detalhado está em [ROLLBACK.md](ROLLBACK.md). Ele deve acompanhar o código e o checklist.

1. Em pasta privada cifrada e fora do Git, salvar o bundle Git, a referência de produção, a raiz completa em formato de exportação com prioridades, as regras publicadas e a configuração de autenticação. Registrar hora UTC e hashes. Se o processo automático falhar, no Firebase Console abrir Realtime Database, Dados, selecionar a raiz e usar Exportar JSON. Copiar o texto integral de Regras. Conferir separadamente as prioridades pelo formato de exportação. Sem equivalência, não aprovar a cópia.
2. Para o Auth, somente com permissão e projeto conferido, em pasta privada usar `firebase.cmd auth:export usuarios.json --format=json --project ID_CONFIRMADO` com o ID correto. No console, registrar parâmetros de hash em cofre, provedores, domínios, modelos, políticas e MFA. Conferir atributos, UIDs, estados e segredos dos provedores no cofre. A [exportação de contas](https://firebase.google.com/docs/cli/auth) tem limites, inclusive hashes de outros algoritmos. O arquivo de usuários sozinho não recupera todas as configurações.
3. Restaurar o Git em diretório novo. Em ambiente privado isolado, sem saída para serviços reais, restaurar banco, regras e identidade nos recursos suportados. Conferir contagens, vínculos, prioridades, hashes e equivalência dos registros. Separar os ensaios funcionais com dados fictícios. Não declarar recuperação integral se faltar evidência de algum componente.
4. Se for necessário voltar, desligar primeiro o servidor e as rotinas, manter o controle do RTDB inativo e retirar a interface bancária. Preservar `_edicao`, `baixasIntegradas`, fichas, destinos e auditoria. Manter o adaptador de leitura, a gravação por versão e a aprovação pelo Supremo. A tag “A origem” serve para comparação isolada.
5. Comparar cópia e estado mais recente em ambientes separados. Preservar cada inclusão, alteração e exclusão legítima posterior. Aplicar apenas correções verificadas por identificador, após revisão e autorização. Nunca substituir a raiz atual por uma cópia antiga.
