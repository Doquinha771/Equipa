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

## Computadores retirados
- No **Controle**, além das **Comandas**, há a visão **Por computador**: uma linha
  por computador com número, modelo, quem está com ele, onde, que horas saiu e o
  prazo, além do botão **Receber**. Os atrasados vêm primeiro, destacados em vermelho.
- Cada comanda mostra uma barra com quanto do prazo já passou.
- No **Início**, "Fora agora" mostra os números de cada retirada.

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
