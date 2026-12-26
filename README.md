# ORBE

Plataforma pessoal de organização, escrita e conhecimento — espaços, categorias e canais, com acesso por senha única e importação de servidores do Discord. Roda no seu computador, com os dados guardados nele.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Postgres (ou arquivos em disco).
Dependências de runtime: `next`, `react`, `react-dom`, `postgres`, `server-only` (e `@supabase/supabase-js`, opcional/legado).

## O que vem na primeira abertura

Um ORBE recém-instalado abre com o espaço **Organização pessoal**, todo em branco, e o **LOG**, que registra o que for alterado ou excluído.

| Página | Para quê |
|---|---|
| Painel | rotina do dia, urgentes, consulta rápida, diário, inventário, repertório, metas e projetos |
| Biblioteca | estantes para textos, links e arquivos |
| Saúde | treino, alimentação com lista de alimentos comuns, sono, anotações e um guia geral |
| Profissional | currículo com as seções a preencher, exportado em PDF |
| Gerenciador | galeria com linha do tempo, músicas com contagem e retrospectiva, e documentos da pasta `backup-pessoal` |

Tudo pode ser renomeado, editado ou excluído: nome, ícone e cores do espaço, os canais, os textos das páginas e o próprio HTML delas.
O espaço é criado uma única vez, só quando o ORBE não tem nenhum; se você o excluir, ele não volta.
Os modelos ficam em `modelos/`; o que você escreve fica no seu banco, nunca nesses arquivos.

### A pasta `backup-pessoal`

O Gerenciador mostra os arquivos da pasta `backup-pessoal`, criada vazia dentro da pasta do ORBE (fica fora do git). Coloque ali fotos, vídeos, músicas e documentos; as subpastas viram álbuns.
Para usar outra pasta, defina `ORBE_CARTAO` no `.env.local`. O ORBE só lê essa pasta: não grava, move nem apaga nada nela. Miniaturas ficam em `orbe-data/cache`.
Outra página só vê esses arquivos se você permitir. Em um ORBE hospedado na Vercel, a pasta não existe e a página avisa isso.
Quem já usava o ORBE precisa rodar `npm run db:setup` uma vez, para criar a tabela das músicas ouvidas.

## Arquitetura

```
Navegador ──(cookie HttpOnly)──► Endpoints Next.js (/api/*) ──► Store (Postgres | local em disco | Supabase)
                                   │ valida sessão no servidor
                                   │ valida origem (CSRF) e entrada
```

- O navegador **nunca** fala direto com o banco e não recebe nenhuma chave.
- No Postgres, só o servidor conhece o endereço do banco (`DATABASE_URL`); não há API pública.
- No Supabase (opcional), todas as tabelas têm RLS ativo **sem políticas** e privilégios de `anon`/`authenticated` revogados:
  a API pública não devolve nada, mesmo que alguém conheça a URL do projeto.
- A senha fica apenas como hash **scrypt** em variável de ambiente. Sessões: token aleatório de 256 bits
  no cookie (`HttpOnly`, `SameSite=Lax`, `Secure` em produção); no banco só o SHA-256 do token.
- Limitação de tentativas persistida: 5 falhas por IP / 15 min e 30 falhas globais / 15 min.
- Arquivos (anexos, avatares, ícones) só são entregues por `/api/files/...` após validar a sessão.

```
src/
  app/            páginas (/, /login) e endpoints (/api/...)
  components/     interface (SpaceRail, ChannelSidebar, MainPanel, MessageList, DiscordImportDialog, ui/…)
  lib/server/     código exclusivo do servidor (store Postgres/local/Supabase, sessão, senha, Discord)
  lib/client/     chamadas à API e estado do espaço de trabalho
  lib/markdown.ts renderizador Markdown (dialeto Discord) seguro
  styles/         tokens de tema e layout
modelos/        páginas em branco do primeiro uso
db/schema.sql          esquema Postgres — aplicado por npm run db:setup
supabase/migrations/   esquema para Supabase (opcional)
```

## Armazenamento

| Modo | Onde ficam os dados | Uso |
|---|---|---|
| `local` | pasta `orbe-data/` (JSON + arquivos), fora do git | seu computador; serve de **backup** portátil |
| `postgres` | Postgres, no seu computador ou hospedado; anexos na tabela `files` | uso diário (**recomendado**) |
| `supabase` | Postgres + Storage (bucket privado `orbe-files`) | alternativa |

Defina `ORBE_STORAGE` no `.env.local`. O modo local funciona com `npm run dev`; com `npm run build` e `npm start`, use o Postgres.

## Configuração rápida (modo local)

1. `npm install`
2. Copie `.env.example` para `.env.local` e preencha `ORBE_PASSWORD_HASH` (gere com `npm run hash-password`) e `ORBE_SESSION_SECRET`.
3. `npm run dev` → http://localhost:3000

## Postgres (uso diário)

1. Instale o PostgreSQL e crie um banco vazio, por exemplo `orbe`. Um Postgres hospedado também serve.
2. No `.env.local`: `DATABASE_URL=postgresql://usuario:senha@localhost:5432/orbe` e `ORBE_STORAGE=postgres`.
3. `npm run db:setup` — cria as tabelas (pode repetir sem risco).
4. `npm run db:import-local` — copia o backup `orbe-data/` (servidores importados, identidades, anexos) para o Postgres. Pode repetir: nunca duplica.
5. `npm run build` e `npm start`. Para entrar por http, sem https, coloque `ORBE_REDE_LOCAL=1` no `.env.local`.

## Importar do Discord

Usa um **bot oficial** — nunca o token da sua conta (isso viola os termos do Discord e pode banir a conta).

1. https://discord.com/developers/applications → **New Application**.
2. Menu **Bot** → ative **Message Content Intent** → **Reset Token** e copie o token.
3. No `.env.local`: `DISCORD_BOT_TOKEN=...` e reinicie o `npm run dev`.
4. No ORBE, botão do Discord na barra de espaços → **Adicionar bot a um servidor** → escolha o servidor → **Importar servidor**.

**O que é importado:** servidor → espaço (com ícone), categorias, canais de texto/anúncio/voz, tópicos e posts de
fórum, mensagens com data original, formatação, respostas, fixadas, embeds e anexos (até 50 MB cada). Cada autor
vira uma **identidade** (nome e avatar); personagens de webhook (Tupperbox/PluralKit) viram identidades separadas;
as mensagens do dono do servidor podem aparecer como “Eu”.

A importação roda em etapas curtas, pode ser pausada/retomada e **nunca duplica**: reimportar traz apenas o que é novo.
Mensagens de sistema (entradas de membros, etc.) são ignoradas. Canais sem permissão de leitura são listados como aviso.

## Fases

| Fase | Conteúdo | Status |
|---|---|---|
| 1 | Fundação: projeto, banco, acesso por senha, layout, espaços/categorias/canais | ✅ |
| — | Visual noturno · importação do Discord · leitura de mensagens · modo local | ✅ |
| 2 | Escrever/editar/duplicar/excluir mensagens, identidades (avatar, cor, mesclar), editor com formatação, datas editáveis | ✅ |
| — | Banco Postgres + migração do backup local | ✅ |
| 3 | Arrastar e soltar (mensagens, canais entre categorias, categorias, espaços — com toque), ordem manual/cronológica, mover mensagens entre canais, respostas, fixadas, link interno | ✅ |
| 4 | Anexos: enviar (botão, arrastar, colar; até 25 MB, em partes), visualizador de imagens, download individual e .zip do canal, adicionar/remover em mensagens existentes, cópia ao duplicar | ✅ |
| 5 | Exportação: seleção de mensagens (clique, Shift+clique, todas), canal, vários canais, categoria e espaço; HTML único (imagens embutidas) ou ZIP com anexos e caminhos relativos; tema claro/escuro automático, pronto para impressão | ✅ |
| — | Abrir arquivos no ORBE (HTML isolado, PDF, texto, Markdown, mídia) e canais do tipo página HTML (enviar, editar código, criar a partir de anexo) | ✅ |
| — | Espaço inicial “Organização pessoal” com páginas em branco | ✅ |
| — | Sincronização entre computador, celular e pendrive, sem internet | em construção |
| 6 | Personalização visual (temas, cores, fontes, densidade) | — |
| 7 | Busca, filtros, tags, backup e restauração | — |
| 8 | PWA, tempo real, responsividade final, revisão de segurança | — |
