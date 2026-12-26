# ORBE

Plataforma pessoal de organização, escrita e conhecimento, com espaços, categorias, canais e páginas, e um gerenciador para fotos, vídeos, músicas e documentos.
Tudo mora numa pasta só, no seu computador, no celular ou num pendrive. Sem servidor, sem conta, sem internet.

## Baixar e usar (Windows)

1. Instale o [Node 24](https://nodejs.org) ou mais novo. Só é preciso para montar.
2. Baixe este repositório (**Code → Download ZIP**) e extraia.
3. Abra `Montar ORBE.cmd`. Ele baixa as bibliotecas e cria a pasta `ORBE`, vazia.
4. Leve a pasta `ORBE` para onde quiser e abra `Abrir ORBE.cmd`. O resto do download pode ser apagado.

Pelo terminal: `npm ci` e `npm run orbe` (ou `npm run orbe -- C:/outra/pasta`). Repetir o comando numa pasta que já existe troca só o programa: os dados não são tocados.

```
ORBE/
  Abrir ORBE.cmd    Fechar ORBE.cmd    LEIA-ME.txt
  programa/         o ORBE, com o Node junto
  dados/            o que você escreve, as páginas e os anexos
  backup-pessoal/   fotos, vídeos, músicas e documentos
  copias/           uma cópia dos dados por dia, guardada por 30 dias
```

- **Outro computador:** feche o ORBE e copie a pasta inteira.
- **Pendrive ou HD:** com uma cópia em `X:\ORBE`, na raiz do disco, os dois ficam iguais sempre que ele é ligado.
- **Android:** o aplicativo guarda tudo numa pasta `ORBE` igual, no cartão. Veja [celular/README.md](celular/README.md).
- **Sincronizar pelo cabo:** monte com `ORBE_ADB` apontando para o `platform-tools` do Android. Detalhes em [computador/README.md](computador/README.md).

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

O Gerenciador mostra os arquivos dessa pasta; as subpastas viram álbuns. Por ele dá para compartilhar, editar fotos e textos, ver propriedades, renomear, mover e excluir.
Nada muda sem você mandar, e o que é excluído fica 30 dias na lixeira. Outra página só vê esses arquivos se você permitir.

## Hospedar como site (opcional)

O mesmo código também roda como site, com senha e Postgres. O restante deste arquivo é sobre esse modo; para a pasta única, nada disso é necessário.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Postgres (ou arquivos em disco).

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
  components/     interface (SpaceRail, ChannelSidebar, MainPanel, MessageList, ui/…)
  lib/server/     código exclusivo do servidor (store Postgres/local/Supabase, sessão, senha)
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

## Fases

| Fase | Conteúdo | Status |
|---|---|---|
| 1 | Fundação: projeto, banco, acesso por senha, layout, espaços/categorias/canais | ✅ |
| — | Visual noturno · leitura de mensagens · modo local | ✅ |
| 2 | Escrever/editar/duplicar/excluir mensagens, identidades (avatar, cor, mesclar), editor com formatação, datas editáveis | ✅ |
| — | Banco Postgres + migração do backup local | ✅ |
| 3 | Arrastar e soltar (mensagens, canais entre categorias, categorias, espaços — com toque), ordem manual/cronológica, mover mensagens entre canais, respostas, fixadas, link interno | ✅ |
| 4 | Anexos: enviar (botão, arrastar, colar; até 25 MB, em partes), visualizador de imagens, download individual e .zip do canal, adicionar/remover em mensagens existentes, cópia ao duplicar | ✅ |
| 5 | Exportação: seleção de mensagens (clique, Shift+clique, todas), canal, vários canais, categoria e espaço; HTML único (imagens embutidas) ou ZIP com anexos e caminhos relativos; tema claro/escuro automático, pronto para impressão | ✅ |
| — | Abrir arquivos no ORBE (HTML isolado, PDF, texto, Markdown, mídia) e canais do tipo página HTML (enviar, editar código, criar a partir de anexo) | ✅ |
| — | Espaço inicial “Organização pessoal” com páginas em branco | ✅ |
| — | Sincronização entre computador, celular e pendrive, sem internet | ✅ |
| 6 | Personalização visual (temas, cores, fontes, densidade) | — |
| 7 | Busca, filtros, tags, backup e restauração | — |
| 8 | PWA, tempo real, responsividade final, revisão de segurança | — |
