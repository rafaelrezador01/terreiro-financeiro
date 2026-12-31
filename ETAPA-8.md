# TULUCA · Etapa 8 · Checklist de publicação

**Decisão atual — manter a produção como está.** A instalação e os testes isolados passaram. A integração real continua bloqueada. Não houve implantação no GitHub Pages, Cloudflare ou Firebase. Não houve consulta bancária, uso de backup privado ou contratação de serviço nesta etapa.

A preparação usa a branch `desenvolvimento-picpay`. A base funcional ensaiada foi [76f4101](https://github.com/rafaelrezador01/terreiro-financeiro/commit/76f410108cebb5bf8b629c51b478505d1dc8f8a9). A referência [A origem](https://github.com/rafaelrezador01/terreiro-financeiro/tree/pre-integracao-picpay) continua em `bbd8dadf48825ab3c104c58ef07976d7f74353b6`. Os únicos acréscimos desta preparação são roteiros de verificação e documentação.

### Atualização posterior na branch de desenvolvimento

O registro abaixo descreve o ensaio inicial. A versão posterior incluiu conciliação, Modo Gira e agenda na entrada padrão do Worker. O serviço privado aceita apenas saldo e extrato e valida a conta antes da consulta. A prévia real anterior cobriu cinco movimentos, com sessão simulada. O ensaio de gravação e de agenda usa dados sintéticos e emuladores. A configuração operacional está em [Operação](OPERACAO.md). Publicação e ativação continuam pendentes.

## 1. Resultado das verificações

| Item | Situação | Evidência |
| --- | --- | --- |
| Instalação isolada | Confirmada | Cópia do Git, Node 24, Java 25 e 44 dependências instaladas pelo arquivo de versões com cache local. |
| Build e página | Confirmada localmente | Compilação limpa, sintaxe do módulo HTML e nove dependências web. Worker de 285.007 bytes antes de compressão e 79.789 bytes em gzip local. |
| Integração desligada | Confirmada localmente | As seis rotas do pacote padrão recusaram o teste sem nenhuma saída de rede. As seis opções estão desligadas, sem cron nem rota configurada no arquivo. |
| Testes automatizados | Confirmados | 60 aprovados, nenhuma falha, nenhum caso ignorado. Os dois roteiros adicionais de interface passaram em DOM simulado. |
| Acesso e auditoria | Confirmados no emulador | 53 operações permitidas e 418 recusas esperadas. Aprovação pelo Supremo, isolamento das contas técnicas e reversão restrita. |
| Integridade | Confirmada no emulador | Recusa de gravação vencida e de baixa dupla. Reajuste preserva competência emitida. Transferência não vira receita de rifa. A cópia fictícia foi restaurada em subárvore separada e o lançamento posterior foi preservado. |
| Publicação | Bloqueada | O verificador local com `--exigir-publicacao` devolveu 2. É uma verificação do pacote atual, sem ação automática no GitHub ou nos provedores. |

## 2. O que impede a liberação

- [ ] **Contrato do Banco MCP.** Os [termos públicos](https://banco.mcp.ai/termos) proíbem abuso de API e compartilhamento indevido. Não comprovam que a assinatura do terreiro inclui a frequência pretendida ou a integração REST contínua sem custo extra. Obter a confirmação do plano, limites e escopo. Acesso pelo assistente não comprova acesso pela aplicação.
- [ ] **Resposta REST.** Conferir a [especificação pública](https://api.mcp.ai/api/openfinance/_openapi) com exemplos anonimizados ou leitura específica autorizada. Verificar instituição, conta, créditos, débitos, paginação, pendências, estornos e incidentes. Não deduzir nomes de documentos. A consulta anterior pelo conector não valida integralmente o contrato do Worker.
- [ ] **Validação operacional.** Conferir a autenticação, o serviço privado de importação, as permissões e a execução agendada em ambiente autorizado. O código de operação entrou na branch e continua desligado.
- [ ] **Limites funcionais.** Definir a rotina de revisão de fechamentos provisórios, estornos e extratos acima de 500 movimentos ou fora da janela de 30 dias. Validar a disponibilidade de nomes e reservas antes de confiar em sugestões. Sem data inicial válida e saldo de abertura, manter a diferença de saldo sem cálculo.
- [ ] **Capacidade sem custo adicional.** Confirmar plano, consumo agregado e margem na conta real. Medir CPU e subrequisições incluindo Auth e RTDB com carga sintética em ambiente autorizado. Manter desligado se houver risco de cobrança. Não migrar de plano.
- [ ] **Firebase e usuários.** Conferir as regras vigentes e os perfis antigos mediante leitura autorizada. Conferir correspondência dos índices, IDs, versões e vínculos. Testar a troca coordenada de tela e regras. Preservar o acesso dos usuários existentes e a aprovação de novos pelo Supremo. O risco das permissões financeiras amplas permanece aceito.
- [ ] **Recuperação.** Antes da publicação, obter autorização e atualizar a cópia privada do Git, dados, regras e Auth. Testar a restauração isolada e documentar diferenças dos provedores e credenciais. O ensaio sintético não valida o backup real. Preservar o estado posterior em qualquer retorno.
- [ ] **Aprovação final.** Só após as verificações anteriores, registrar versão exata, janela, responsável e autorização expressa. O início desta etapa não autoriza publicação, alteração de regras, leitura de dados reais adicional nem criação de serviços.

## 3. Estimativa de cotas

**Referências públicas.** O [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) informa 100 mil requisições por dia, 10 ms de CPU, 50 subrequisições por invocação e cinco gatilhos cron por conta. O [Realtime Database no Spark](https://firebase.google.com/pricing) informa 100 conexões simultâneas, 1 GB armazenado e 10 GB de download mensal. Esses números não indicam a margem disponível nas contas do terreiro.

**Cenários simulados.** Um disparo a cada dez minutos representa 144 verificações diárias. O teste de agenda executou 24 ciclos em dia comum, 44 com uma gira de quatro horas e até 48 com gira prolongada. Com cinco páginas, há seis chamadas ao provedor por ciclo. Uma repetição de cada chamada daria até 12 por ciclo ou 576 em 48 ciclos. Não inclui solicitações manuais, Auth e banco de dados. Não é uma franquia contratada.

| Movimentos fictícios em 30 dias | Chamadas simuladas sem repetição | JSON só dos movimentos | Hipótese de 3.000 leituras completas por mês |
| --- | ---: | ---: | ---: |
| 30 | 2 | 6.651 bytes | 20,0 MB |
| 100 | 2 | 22.191 bytes | 66,6 MB |
| 500 | 6 | 111.391 bytes | 334,2 MB |

A última coluna multiplica o JSON obtido por 3.000, com MB decimal. É um cenário ilustrativo. Não inclui tráfego do sistema atual, fichas, saldo, histórico, protocolos, reabertura de conexões ou atualizações dos ouvintes. O tempo dos testes locais não mede a CPU faturável na Cloudflare.

## 4. Próxima decisão

1. Confirmar se o plano do Banco MCP cobre uso da API REST em aplicação própria, limites e custo. Informar apenas o nome do plano ou um trecho sem dados pessoais e sem segredos.
2. Para validar o formato, preferir exemplos anonimizados. Se indisponíveis, combinar uma leitura REST mínima e separada, sem persistência, sem movimentação e sem custo, após confirmar um meio seguro de acesso.
3. Informar data de corte e saldo de abertura quando disponíveis, em canal adequado. O excedente continua pendente de classificação.
4. Resolver os itens técnicos em desenvolvimento antes de considerar a janela de publicação.

Ver [instalação, manutenção e troca de credenciais](OPERACAO.md) e [backup, desligamento e recuperação](ROLLBACK.md). A prévia é descartável. Recarregar a página remove as alterações da demonstração.
