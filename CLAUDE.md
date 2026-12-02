# Desenrasca

App da rotina da casa, do bebê, dos pets e da chácara, **sem culpa**. Usado no
dia a dia pela Mariana e pelo Pedro, instalado no iPhone a partir do link
(PWA na Tela de Início).

## Onde está o quê

```
index.html          o app inteiro: HTML, CSS e JS num ficheiro só. Sem build, sem dependências.
sw.js               service worker: cache offline e atualização.
manifest.json       manifesto do PWA.  icons/  ícones.
servidor/           Cloudflare Worker de avisos push e compartilhamento entre aparelhos.
                    Publicação manual (workflow "Publicar servidor"). Não mexer sem pedido.
pwa/                cópia antiga do app (com vercel.json). Desatualizada — não editar.
```

Publicado no GitHub Pages a partir de `main` (raiz):
https://implodethebox.github.io/Desenrasca/

## Regras que não se quebram

1. **Os dados dos dois vivem no aparelho** (localStorage `feiticeira.v1.eu`,
   IndexedDB `feiticeira`, cache `desenrasca-cfg`). Nunca renomear essas
   chaves nem mudar o formato sem migração — perder a rotina deles é o pior
   erro possível.
2. **Sem build e sem framework.** Continua um ficheiro só. Nada de npm, bundler
   ou biblioteca nova sem pedido explícito.
3. **`main` é produção** — é o app que está no telemóvel deles agora. Testar
   antes de publicar.
4. **A cada publicação, subir `VERSAO` em `sw.js`** (`desenrasca-vNN`). Sem isso
   o iPhone pode continuar com a versão velha.

## Tom e interface

- Língua do app: **português do Brasil**. Textos curtos, calmos, sem culpa nem
  urgência artificial ("Nada urgente agora. Bom sinal.").
- Paleta já definida em variáveis CSS (`--bg`, `--sage`, `--mist`, `--terra`…)
  e fontes Fraunces + Plus Jakarta Sans. Usar o que existe, não inventar cores.
- Pensado para iPhone em modo standalone: alvos de toque grandes, inputs com
  `font-size:16px` (evita zoom do iOS), safe areas.

## Como trabalhar

1. Mudança num ramo, preview local, só depois para `main`.
2. **Preview local:** `.claude/launch.json` (fora do git) sobe
   `python3 -m http.server 5173`; ver no painel do navegador em tamanho mobile
   (375×812). Testar sempre pela URL, nunca abrindo o ficheiro.
3. Commits pequenos, em português, dizendo o que muda para quem usa
   (ex.: "Compromissos que já passaram ficam apagados na Home").
4. Publicar = merge/push em `main` + `VERSAO` nova no `sw.js`. No iPhone, a
   versão nova chega ao reabrir o app com internet.

Decisões de produto tomadas na conversa: escrevê-las aqui (ou num `docs/`)
antes de fechar a tarefa. O que não está escrito perde-se.
