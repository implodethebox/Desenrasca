# Decisões de produto

- **2026-12-02 · Home sem Urgentes.** O bloco Urgentes saiu da Home. As urgências continuam no Tempo livre e nos avisos.
- **2026-12-03 · Assistente.** Bolinha fixa no canto inferior direito, sempre visível, ícone de pessoa; o raio aparece por cima dela. O botão "Sugerir" virou "Enviar" (entende e já guarda). Abre o fluxo da Nota rápida já ouvindo (falar o que quer e o app encaminha). A Nota rápida fica igual por agora; depois vai virar outra coisa.
- **Pendente · Equipe.** Saiu da barra de baixo; só acessível pelos atalhos. Decidir depois.
- **Pendente · Aviso push "Acompanhe as novidades".** Código pronto no servidor; falta secrets do Cloudflare no GitHub e o id do KV `DESENRASCA` no `wrangler.jsonc` antes de publicar.
- **2026-12-03 · Agenda pela fala, sem IA.** Compromisso dito ao assistente vai para a agenda do app e, se essa agenda estiver ligada ao Google (Ajustes → Google Agenda), o servidor envia sozinho; não se pergunta nada. O título sai por regras: tira dia/hora (inclusive por extenso, "às duas da tarde" = 14h) e o sujeito ("a gente vai no X" → "Ir no X", "vou levar Y" → "Levar Y").
- **2026-12-04 · Tempo livre mostra sempre tudo.** Os filtros (frente, quem, onde estou) já não ficam guardados: ao abrir o app ou entrar no Tempo livre pela barra/atalho, volta a "tudo". Só tocar numa Frente na Home entra já filtrado, e aparece "Mostrando X de Y… Mostrar tudo". A Home volta a mostrar as urgentes no Tempo livre agora (com a etiqueta), e o número de cada Frente conta o mesmo que o Tempo livre.
