# Decisões de produto

- **2026-12-02 · Home sem Urgentes.** O bloco Urgentes saiu da Home. As urgências continuam no Tempo livre e nos avisos.
- **2026-12-03 · Assistente.** Bolinha fixa no canto inferior direito, sempre visível, ícone de pessoa; o raio aparece por cima dela. O botão "Sugerir" virou "Enviar" (entende e já guarda). Abre o fluxo da Nota rápida já ouvindo (falar o que quer e o app encaminha). A Nota rápida fica igual por agora; depois vai virar outra coisa.
- **Pendente · Equipe.** Saiu da barra de baixo; só acessível pelos atalhos. Decidir depois.
- **Pendente · Aviso push "Acompanhe as novidades".** Código pronto no servidor; falta secrets do Cloudflare no GitHub e o id do KV `DESENRASCA` no `wrangler.jsonc` antes de publicar.
- **2026-12-03 · Agenda pela fala, sem IA.** Compromisso dito ao assistente vai para a agenda do app e, se essa agenda estiver ligada ao Google (Ajustes → Google Agenda), o servidor envia sozinho; não se pergunta nada. O título sai por regras: tira dia/hora (inclusive por extenso, "às duas da tarde" = 14h) e o sujeito ("a gente vai no X" → "Ir no X", "vou levar Y" → "Levar Y").
- **2026-12-04 · Tempo livre mostra sempre tudo.** Os filtros (frente, quem, onde estou) já não ficam guardados: ao abrir o app ou entrar no Tempo livre pela barra/atalho, volta a "tudo". Só tocar numa Frente na Home entra já filtrado, e aparece "Mostrando X de Y… Mostrar tudo". A Home volta a mostrar as urgentes no Tempo livre agora (com a etiqueta), e o número de cada Frente conta o mesmo que o Tempo livre.
- **2026-12-04 · Tempo livre novo.** Mostra sempre todas as pendências (página e Home), sem "Mais 3" nem "Lista completa". Título "Tempo livre". No topo só os filtros Urgentes e Rotinas, e "Filtros" (onde estou, quem, frente). Cartão compacto na cor de quem faz: Mariana turquesa, Pedro vermelho, os dois/equipe laranja ("Mariana ou Pedro" escrito pequeno). Feito ocupa a largura toda, fino, no tom do cartão com texto e borda na cor da pessoa; ao lado, um relógio pequeno para adiar (amanhã, 3 dias, semana que vem); data e repetição, editar e apagar ficam no lápis do canto.
- **2026-12-04 · Rotinas pelo tempo que falta.** Rotina diária continua "Todo dia". As outras mostram quando voltam ("Hoje", "Amanhã", "Em 5 dias") e quando foram feitas ("feita há 9 dias"); a próxima conta a partir do dia em que se marcou Feito. O Tempo livre mostra todas, inclusive as que só voltam mais tarde e as adiadas (botão Adiadas saiu). Ordem: primeiro as de quem está no aparelho ("Neste aparelho sou"), depois as de qualquer um, depois as do outro; dentro de cada grupo, pela data (o que é para agora em cima, o que é para daqui a 15 dias em baixo); no mesmo dia, urgente primeiro.

## Lista e Tempo livre (v43)
- Compras: itens com "Já pedi/Pedido feito" ficam esmaecidos e descem para depois do que falta; botão "Chegou: tirar os pedidos feitos" limpa todos de uma vez, com Desfazer.
- Tempo livre (e "Tempo livre agora" da Home): só aparece o que não tem data ou é de hoje/atrasado (inclui rotinas do dia). O que tem data futura fica escondido atrás de "Ver o que tem data mais pra frente (N)".

## Tempo livre: urgentes em cima, tocar para mudar, legenda filtra (2026-12-04)
- Urgentes sempre no topo do Tempo livre (e da Home), com contorno terra e uma linha separando do resto.
- Tocar no nome do cartão troca de quem é (Mariana / Pedro / Mariana ou Pedro / Equipe); tocar na frente troca a frente; tocar em "Urgente" tira a urgência; tocar na data/rotina abre Data e repetição. Tudo com Desfazer.
- A legenda (Mariana / Pedro / Qualquer um) é o filtro de pessoa: tocar num nome mostra as dele primeiro e, no mesmo scroll, as de "Mariana ou Pedro". Tocar de novo limpa. "Quem" saiu de Filtros.
- Se o aparelho nunca escolheu quem é, o Tempo livre pergunta uma vez ("Quem usa este aparelho?"). Antes, sem escolha, assumia Mariana.
- Anotar/Assistente: a folha tem altura fixa e guarda o scroll, para não pular quando aparecem as sugestões.

## Home só com urgentes, lápis simples, Agenda pela semana (2026-12-05)
- Lápis do cartão no Tempo livre: só 3 opções, Urgente (caixinha para ticar), Editar e Apagar. Data e repetição continua tocando na etiqueta da data/rotina ou em Editar.
- "Tempo livre agora" na Home mostra só as urgentes; o resto fica na página do Tempo livre ("E mais N coisas no Tempo livre"). O cartão inteiro é um botão que abre o Tempo livre.
- Agenda: os próximos 7 dias vêm logo depois do título; filtros das agendas, "Novo compromisso/fantasminha" e "Ainda sem dia" ficam depois. Ao abrir a Agenda volta sempre para os próximos 7 dias.
