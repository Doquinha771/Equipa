# Patch Notes 1.4.0

## QR Code e etiquetas
- **Prefixo e número embaixo do QR.** A própria imagem do QR agora traz o número
  do equipamento embaixo, com o prefixo menor e o número grande (ex.: `CB-` **12**).
  Vale para a etiqueta impressa, o PDF, a janela "QR" da ficha e o novo botão
  **PNG**, que baixa a imagem pronta.
- **Leitura mais rápida.** O QR ganhou margem branca em volta, que os leitores
  precisam para achar o código. A etiqueta continua legível mesmo pequena.
- **Selecionar vários com o cursor na hora de imprimir.** No gerador de etiquetas:
  - arrastar o cursor marca vários (a lista agora rola junto quando o cursor chega na borda);
  - **Shift + clique** marca o intervalo entre dois números;
  - **Ctrl + A** marca todos os visíveis e **Esc** limpa;
  - o campo **Marcar por intervalo** aceita `1-30, 45, CB-1-CB-12`;
  - os equipamentos aparecem separados por modelo, com **Marcar grupo** em cada um.

## Câmera: identificar e retirar mais rápido
- QR já conhecido abre a ficha na hora, sem duas consultas ao servidor.
- A câmera procura o código com mais frequência e alterna entre o quadro inteiro
  e o quadro-guia em resolução maior, então QR pequeno ou longe é achado antes.
- Um bipe curto confirma cada leitura (além da vibração no celular).

## Início
- Mais limpo e alinhado: resumo do dia com as ações ao lado, quatro indicadores com
  a fatia do inventário, "Fora agora" em tabela (responsável, números, prazo) ao lado
  do anel do inventário, e "Disponibilidade por modelo" em tabela ao lado dos carrinhos.

## Computadores retirados
- No **Controle**, além das **Comandas**, há a visão **Por computador**: uma linha
  por computador com número, modelo, quem está com ele, onde, que horas saiu e o
  prazo, além do botão **Receber**. Os atrasados vêm primeiro, destacados em vermelho.
- Cada comanda mostra uma barra com quanto do prazo já passou.
- No **Início**, "Fora agora" mostra os números de cada retirada.
- Testado com 70 comandas e 319 computadores fora (uma comanda com 60): nada vaza
  da tela, nomes longos são cortados com reticências, e a lista "Por computador"
  mostra 150 por vez com "Mostrar mais".

## Notas fiscais e garantia (novo, em Gestão)
- **Aba Notas fiscais:** lista com número, série, emitente, CNPJ, emissão, valor,
  situação da garantia e quantos equipamentos e carrinhos estão ligados a cada nota.
  Indicadores de garantia vencendo (90 dias) e vencida.
- **Scanner da nota fiscal:** lê o código de barras da DANFE ou o QR da NFC-e (a
  chave de 44 dígitos), confere o dígito verificador e já preenche número, série,
  CNPJ e mês. Ao ler, vai direto para a aba Notas fiscais com a nota aberta. Sem
  leitura automática, dá para fotografar os números da chave ou digitar. Também
  aparece como modo **Nota fiscal** na câmera (administração).
- **Cadastrar nota em etapas** (igual aos outros cadastros): 1. Ler a nota
  (escanear, digitar a chave ou preencher à mão) → 2. Dados (o nome do emitente vem
  sozinho pelo CNPJ já usado; atalhos de garantia de 1, 2 ou 3 anos) → 3. O que veio
  (marcar equipamentos com clique, arrasto, Shift ou intervalo, e os carrinhos) →
  4. Conferir e salvar. No fim, "Cadastrar outra nota" para seguir no lote.
- **Várias notas de uma vez:** junte as notas escaneando em sequência (a câmera
  fica aberta e cada leitura entra na lista), soltando os arquivos **XML** das notas
  (já vem emitente, CNPJ, data, valor e produtos) ou colando as chaves. Tudo aparece
  numa tabela editável; "Aplicar a todas" coloca garantia de 1/2/3 anos ou o emitente.
  **De qual PC é cada nota:** clique nos computadores na ordem das notas (cada clique
  vai para a próxima nota) ou digite `1-30` e distribua um PC por nota. Um clique
  salva todas; notas já cadastradas são puladas.
- **Armário por PC** (subaba em Notas fiscais): cada computador como uma gaveta, com
  a nota guardada e a situação da garantia; filtros com nota, sem nota, vencendo e
  vencida. Clicar abre a nota (ou a ficha do PC, se ainda não tiver nota).
- **Equipamentos:** campos de nota fiscal e vencimento da garantia (o nº de série já
  existia), na ficha, na edição e na edição em grupo (uma nota vale para o lote todo).
- **Carrinhos (plataformas):** nota fiscal, nº de série e vencimento da garantia.
- Na nota, os equipamentos são vinculados por intervalo (`1-30, PD-01-PD-12`), e a
  garantia da nota pode ser aplicada a todos de uma vez.

## Pendências e "N/A"
- Ao cadastrar ou editar um **PC**, **carrinho** ou **nota fiscal**, se faltar
  informação o site **avisa e deixa salvar**. O item fica marcado em **laranja**
  ("Pendente: série, nota fiscal…") até alguém completar.
- O que conta como pendência:
  - **PC:** local, tipo, plataforma, nº de série, patrimônio, nota fiscal e garantia;
  - **Carrinho:** local, vagas, nº de série, nota fiscal e garantia;
  - **Nota fiscal:** emitente, CNPJ, emissão, valor, garantia e chave de acesso.
- **N/A (não se aplica):** botão ao lado dos campos que podem não existir de verdade
  (ex.: PC doado sem nota, tablet sem patrimônio). Marcado, deixa de ser pendência.
- Onde aparece: bolinha laranja nos cartões de Equipamentos e filtro **Pendentes**
  (mais "Sem patrimônio", "Sem nota fiscal", "Sem garantia"); aviso com o botão
  **Completar** na ficha do PC; selo nos carrinhos e na página do carrinho; selo e
  filtro **Pendentes** em Notas fiscais; aviso no fim do cadastro de PCs e de notas.
- Só a administração vê as pendências (é dado de cadastro).

## Cores e tema
- O **claro** voltou a ser o padrão; o escuro continua no botão de tema (fica salvo).
- As duas paletas foram medidas: todos os textos passam do mínimo de leitura (4,5:1;
  o texto principal passa de 7:1) e as bordas de cartões e campos ficaram visíveis.

## Permissões
- Cadastrar, editar dados de cadastro e apagar equipamentos e carrinhos é **só da
  administração**, conferido também no banco. Professores e alunos continuam
  retirando, devolvendo e consultando normalmente.

## Organização visual
- Uma grade única para o site todo: mesmos espaços entre blocos, mesma altura em
  botões, buscas, seletores e chips, e o mesmo recuo em cartões e listas.
- As listas usam colunas fixas: ícone, nome, situação e seta ficam alinhados de
  cima a baixo.

## Acesso de muitas pessoas ao mesmo tempo
- **Fila automática.** Quando o servidor responde que há acessos demais (limite
  de requisições ou de conexões), o site espera e tenta de novo sozinho. Uma faixa
  avisa "Você está na fila — tentando de novo em X s. Não precisa recarregar."
- Cada navegador faz no máximo 6 pedidos ao mesmo tempo, o que alivia o servidor
  quando uma sala inteira entra junto.
- **Sem e-mail de confirmação.** A conta é criada na hora e fica aguardando a
  aprovação da administração, como antes. Isso acaba com o limite de e-mails do
  Supabase, que travava cadastros. A recuperação de senha por e-mail continua.

## Excluir de verdade
- **Excluir** agora apaga o equipamento **junto com o histórico dele**: retiradas
  encerradas, manutenções concluídas e reservas. Emprestados e com manutenção aberta
  continuam protegidos. Para só esconder um equipamento, edite e desmarque
  "Ativo no catálogo".

## Armazenamento (novo, em Gestão)
Funciona como no Presença+:
- uso do banco em MB e % do limite, com a marca do gatilho de limpeza;
- **alocação:** quanto ocupam retiradas, auditoria, equipamentos, contas e o sistema;
- **estimativa:** em quanto tempo o banco chega ao gatilho e enche, no ritmo real dos
  últimos 30 dias e em três cenários (20, 100 e 250 retiradas por dia);
- prévia do que pode ser liberado e **Liberar espaço agora** (pede que se digite `LIBERAR`);
- regras: limite do plano, gatilho, dias de auditoria, dias de retiradas
  devolvidas (0 = guardar sempre) e liga/desliga da limpeza automática;
- histórico das últimas limpezas.

## Banco de dados
- Migration `supabase/migrations/20261201000000_equipa_1_4_0_patch_notes.sql`.
- Limpeza automática diária e `VACUUM` semanal, no lugar do antigo agendamento que
  só cuidava da auditoria.
- Índices para retiradas em aberto, itens por equipamento, devoluções e manutenção,
  criados só se o banco ainda não tiver um equivalente.

Os passos de instalação estão em `supabase/README.md`, na seção **1.4.0**.
