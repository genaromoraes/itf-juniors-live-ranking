# Desempenho do Live Ranking em 12/12/2026

## Dados e método

Usei a cópia local de 29/06 a 05/07/2026, com 2.000 jogadores públicos, o ledger de pontos de 39,46 MB e o ledger combinado de 38,51 MB. A referência foi o diretório de trabalho antes das mudanças de desempenho, incluindo as edições locais existentes. Os dados dessa semana servem para testes históricos. Não houve coleta ITF, publicação nem alteração de rotinas.

Windows, Node 24.24.0 e Chrome instalado. Cada valor abaixo é a mediana de três execuções. Os tempos variam com a carga da máquina. Não são medições do servidor em produção.

## Cálculo e geração

Executei os scripts 08 e 09 em processos separados, alternando a ordem das versões entre rodadas, numa cópia dos CSVs com o manifesto de base ativa. Medi o tempo de cada processo até a saída com performance.now(), a soma de userCPUTime e systemCPUTime e o maior maxRSS dos dois processos, via process.resourceUsage(). Os totais são medianas dos pares por rodada.

| Medida | Antes | Depois |
|---|---:|---:|
| Cálculo | 6.810 ms | 3.140 ms |
| Geração | 5.943 ms | 1.871 ms |
| Tempo do par | 12.753 ms | 5.483 ms |
| CPU do par | 15.139 ms | 6.498 ms |
| Pico de memória residente | 888.624 KiB | 534.828 KiB |

Os pares de tempos foram 8.697, 12.753 e 13.592 ms antes e 5.483, 5.594 e 3.969 ms depois. A CPU pode superar o tempo decorrido por incluir várias threads. Os CSVs coincidiram após normalizar os horários de execução. Os dados públicos e os perfis dos 2.000 jogadores coincidiram após a reconstrução dos pacotes, excluindo o índice de distribuição dos arquivos.

A leitura descarta campos sem uso no HTML e mantém o parser anterior como alternativa para formatos incomuns. O cálculo agrupa as quedas por jogador, reaproveita datas de vencimento e grava em lotes. O gerador lê o JSON de cada partida relevante uma vez. Um teste com um gravador de CSV próprio não mostrou ganho consistente e elevou a memória. Mantive csv-stringify.

## Navegação

Chrome com perfil novo por rodada, CPU limitada em 4×, 1.600 Kbit/s, latência de 150 ms e servidor local com gzip. Recursos de terceiros foram excluídos. A primeira tela passou de 100 para 50 linhas. O carregamento progressivo acrescenta até 100 por vez. A comparação de expansão termina em 1.000 nas duas versões.

| Medida | Antes | Depois |
|---|---:|---:|
| Tabela pronta | 2.643 ms | 2.172 ms |
| Primeira pintura com conteúdo | 824 ms | 956 ms |
| Maior tarefa longa | 896 ms | 631 ms |
| Abrir o primeiro perfil | 642 ms | 502 ms |
| Expandir até 1.000 linhas | 11.830 ms | 1.964 ms |
| Alternar detalhes de pontos com 1.000 linhas | 1.987 ms | 124 ms |
| HTML sem compressão | 1.354.156 B | 776.929 B |
| HTML com gzip | 138.874 B | 125.146 B |
| Primeiro pacote de perfis com gzip | 24.549 B | 1.361 B |
| Transferência local até o primeiro perfil, incluindo HTML e ícone | 421.475 B | 384.559 B |
| Diretório exportado em disco, bytes lógicos | 6.599.696 B | 4.747.863 B |

A primeira pintura oscilou e sua mediana piorou. A redução no pacote de perfis vale para a primeira abertura. Pacotes menores podem exigir mais requisições ao consultar muitos jogadores diferentes. Os arquivos de detalhes passaram de 20 para 200. Uma geração idêntica preservou os 200 nomes e horários de modificação. O tamanho total exclui o repositório, os CSVs e a alocação em blocos do sistema de arquivos.

Em outra medição, sem limitação de CPU e com HTML local, o filtro de virada de geração passou de 258,4 para 0,5 ms. O código anterior reconstruía os anos de nascimento para cada linha. As duas versões selecionaram os mesmos 537 IDs. A troca de modo com renderização passou de 207 para 22,1 ms, incluindo a mudança no tamanho inicial da tabela. A medição isolada do filtro tem resolução limitada. Também comparei as primeiras 50 linhas nos filtros por geração, feminino, ordenação oficial e busca.

## Como repetir

Com os CSVs existentes, em um diretório de saída exclusivo para a prévia, execute os comandos abaixo. Para usar o Chromium do Playwright, remova --channel=chrome. Compare versões sobre o mesmo conjunto de dados. Para medir uma exportação antiga, use --generate-runs=0 e remova --check-reuse.

~~~powershell
node --test tests/*.test.mjs
node scripts/benchmark_performance.mjs --channel=chrome --runs=3 --generate-runs=3 --export-dir=.tmp/perf-preview --output=.tmp/perf-report.json --check-reuse
~~~

O benchmark registra CPU e memória do gerador. Para incluir o cálculo no teste de processos, trabalhe em uma cópia isolada com data/clean, data/config e assets, pois o script 08 grava nos CSVs. O teste de reutilização verifica a identidade da primeira linha após paginação e abertura dos detalhes. O benchmark também detecta IDs duplicados e abertura ou fechamento incorreto dos detalhes. Os testes de unidade cobrem a leitura de CSV, os formatos de entrega, o ranking arquivado e parceiros e adversários fora da lista pública.
