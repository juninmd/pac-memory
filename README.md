<div align="center">

# PAC-MEMORY

**Sistema de conhecimento local e autônomo, com coletores, memória full-text e cockpit operacional ao vivo.**<br/>
Coleta sinais da máquina, da rede, do ambiente, do GitHub e da web, e busca tudo em SQLite com FTS5.

[![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Runtime-Node.js-339933.svg)](https://nodejs.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](package.json)

<br/>

<img src=".github/assets/screenshots/home.png" alt="Cockpit do PAC-MEMORY com lições de agentes, documentos e fatos da máquina na base, o painel Mission Control e o log ao vivo" width="860" />

</div>

> Autonomous Knowledge & Self-Evolution System. Para começar, rode `pnpm install` e depois `pnpm dev`, que inicia a coleta inicial, o cockpit e o servidor web.

## ✨ Por que PAC-MEMORY

Escopo pequeno: uma base de conhecimento pessoal que roda na sua máquina.

- **Para os seus agentes**: Claude Code, Codex e outros clientes MCP consultam a mesma base e gravam lições que o próximo encontra. [Como ligar](#-memória-para-os-seus-agentes).
- **Local**: SQLite com busca FTS5. O LLM padrão é o Ollama em `127.0.0.1`.
- **Ao vivo**: o cockpit recebe eventos por WebSocket enquanto coletores e ciclos de aprendizado rodam.
- **Explicável**: o digest informa valor, frescor, cobertura e riscos da base.

## 🖼️ Tour

<table>
<tr>
<td width="50%"><img src=".github/assets/screenshots/search.png" alt="Busca por econnreset com dois resultados: a lição de um agente, fixada, e a issue que deu origem a ela" /><br/><b>Busca</b> (<kbd>Ctrl</kbd>+<kbd>K</kbd>): o termo aparece destacado, e as entradas fixadas vêm primeiro.</td>
<td width="50%"><img src=".github/assets/screenshots/detail.png" alt="Detalhe de uma lição com o conteúdo, os relacionados e a versão anterior com o botão Restaurar" /><br/><b>Detalhe</b>: conteúdo, relacionados e versões anteriores, com botão para restaurar.</td>
</tr>
</table>

Um agente grava uma lição e outra sessão, nova, a encontra pelo erro:

<img src=".github/assets/screenshots/agents.png" alt="Terminal: uma sessão grava uma lição com record_lesson, com o token mascarado, e outra sessão a encontra com search_knowledge" width="720" />

As telas do cockpit vêm de uma base de demonstração com dados fictícios. Para abrir a mesma, sem tocar na sua:

```bash
pnpm install
pnpm exec tsx scripts/demo-cockpit.ts    # http://127.0.0.1:3000, Ctrl+C apaga os dados
```

O painel mostra `LLM OFFLINE` porque o demo não usa um modelo. Sem ele, coleta, busca, lições e histórico continuam funcionando; Q&A e resumos, não.

## 🚀 Instalação

Pré-requisitos: Node.js e pnpm. A versão do pnpm está fixada em `packageManager` no `package.json`.

```bash
pnpm install                 # Instala as dependências
cp .env.example .env         # Cria o arquivo de ambiente (edite os valores necessários)
```

Para o Q&A e a sumarização, suba um LLM local. Ferramentas externas, não verificadas nesta revisão:

```bash
ollama pull llama3.2:3b
OLLAMA_API_BASE=http://127.0.0.1:11434 litellm --model ollama/llama3.2:3b --port 4000
```

O Ollama e o LiteLLM são opcionais apenas na medida em que o sistema continua coletando, buscando por FTS5 e gerando insights determinísticos sem LLM; sumarização, Q&A e evolução dependem de um provedor acessível.

## 🧭 Uso

```bash
pnpm dev              # Inicia coleta inicial, scheduler e cockpit
pnpm dev:status       # Mostra o estado da base
pnpm dev:collect      # Coleta dados
pnpm dev:learn        # Ciclo de aprendizado
pnpm dev:evolve       # Auto-evolução
pnpm dev:insights     # Gera insights
pnpm dev:export       # Exporta o digest
pnpm dev:index        # Indexa os repositórios de INDEX_REPOS e os fatos da máquina
pnpm dev:mcp          # Servidor MCP
```

Outros comandos da CLI: `search <termo>`, `agents`, `papers` e `publish-ia-know` (via `pnpm exec tsx src/cli/index.ts <comando>` em desenvolvimento, ou `node dist/cli/index.js <comando>` após `pnpm build`). Rode com `--help` para a lista completa. Depois de `pnpm build`, use `pnpm start` para iniciar o sistema compilado.

Saída real de `pnpm dev:status` numa base recém-criada:

```text
Knowledge entries: 0

Most recent:
```

Opções de `pnpm dev` (saída real de `pnpm dev --help`):

```text
pac-memory start
Options:
      --no-web      Disable web server                [default: false]
      --no-collect  Skip initial collection           [default: false]
```

Cockpit: `http://localhost:3000` (porta padrão, configurável por `PORT`).

## 🧠 Memória para os seus agentes

Dá ao Claude Code, ao Codex e a outros clientes MCP a mesma memória. Não precisa de LLM nem do cockpit.

1. Prepare o projeto e escreva no `.env` (sem copiar os valores de exemplo do token):

   ```bash
   pnpm install && pnpm build
   ```

   ```dotenv
   GITHUB_TOKEN=            # saída de `gh auth token`; sem token o GitHub limita a 60 requisições por hora
   INDEX_REPOS=dono/repo-a,dono/repo-b
   MACHINE_PROJECT_DIRS=~/projetos
   ```

2. Indexe. Rode de novo quando quiser atualizar; as lições gravadas são mantidas.

   ```bash
   node dist/cli/index.js index
   ```

3. Conecte os agentes, de dentro da pasta do pac-memory:

   ```bash
   claude mcp add --scope user --transport stdio pac-memory -- node "$PWD/dist/cli/index.js" mcp
   codex mcp add pac-memory -- node "$PWD/dist/cli/index.js" mcp
   ```

4. Cole no `~/.claude/CLAUDE.md` e no `~/.codex/AGENTS.md`, para que eles lembrem de usar:

   ```text
   Before investigating a bug, an error message or a setup problem, call search_knowledge (pac-memory) with the symptom.
   When you find out something that the project does not document and the next agent would have to discover again, save it with record_lesson.
   ```

O que saber antes de usar:

- O conteúdo de repositórios privados é pulado. O nome, a pasta, o branch e o endereço dos clones em `MACHINE_PROJECT_DIRS` são gravados, inclusive dos privados.
- As lições passam por um filtro que mascara senhas e tokens pelo formato. Uma senha escrita em prosa ("a senha é banana") passa, então a ferramenta também pede ao agente que não grave segredos.
- Uma lição errada atrapalha o próximo agente. Para corrigir, o agente grava de novo com `replaces`; para apagar, use o cockpit, com `CONTROL_API_TOKEN` definido.
- A base é um arquivo local. Agentes em outra máquina não a enxergam.

## 🛠️ Funcionalidades

- **Base de conhecimento local**: SQLite com busca FTS5 e destaques de relevância.
- **Captura manual**: crie notas pelo botão `＋ NOVA` do cockpit ou por `POST /api/knowledge` (protegido pelo `CONTROL_API_TOKEN`); o conteúdo passa pelo filtro de segredos.
- **Entradas fixadas**: o botão `☆` na lista ou no detalhe fixa uma nota no topo (`POST`/`DELETE /api/knowledge/:id/pin`, protegidos pelo `CONTROL_API_TOKEN`). O filtro `☆ FIXADOS` usa `GET /api/knowledge?pinned=true` e a busca prioriza fixadas sem esconder as demais. O estado fica na coluna `pinned` e sobrevive a novas coletas da mesma entrada.
- **Histórico de versões**: cada edição guarda um snapshot da versão anterior na tabela `knowledge_revisions` (últimas 50 por entrada). O detalhe no cockpit lista o histórico via `GET /api/knowledge/:id/revisions` e o botão `↺ RESTAURAR` volta para uma versão anterior por `POST /api/knowledge/:id/revisions/:revisionId/restore` (protegido pelo `CONTROL_API_TOKEN`). A restauração também guarda a versão substituída, então dá para desfazer.
- **Coletores**: sistema, rede, ambiente, GitHub e monitoramento web.
- **Live WebSocket**: feed de eventos ao vivo no cockpit.
- **Ollama e LiteLLM**: sumarização, categorização, Q&A e auto-evolução.
- **Busca híbrida e semântica**: FTS5 combinado com embeddings (`nomic-embed-text` por padrão) e itens relacionados.
- **RSS learning**: ciclo de aprendizado autônomo com proteção SSRF.
- **Paper aggregator**: coleta de artigos de IA e LLM do arXiv.
- **IA Know publishing**: geração de Markdown e JSON com git commit e push automáticos.
- **Relatórios**: digest de inteligência (valor, frescor, cobertura, riscos).
- **MCP**: servidor stdio com `search_knowledge`, `record_lesson`, `semantic_search`, `get_knowledge`, `get_related`, `qa`, `list_knowledge` e `get_categories`.
- **Memória dos agentes**: PRs, issues e documentos dos seus repositórios, fatos da máquina e lições que um agente grava e outro encontra. Veja [Memória para os seus agentes](#-memória-para-os-seus-agentes).
- **CLI**: comandos para coleta, busca, aprendizado, evolução, papers e exportação.

## ⚙️ Como funciona

```mermaid
flowchart LR
  CLI["src/cli/index.ts<br/>pnpm dev"] --> AG["src/agents/*.agent.ts<br/>coletores"]
  CLI --> RSS["src/learning/rss-learning.ts<br/>RSS"]
  CLI --> PAP["src/learning/arxiv-papers.ts<br/>arXiv"]
  RSS --> SEC["src/security/url-policy.ts<br/>assertSafeFetchUrl"]
  PAP --> SEC
  AG --> KB[("src/knowledge/<br/>SQLite FTS5")]
  RSS --> KB
  PAP --> KB
  KB --> SUM["src/knowledge/summarizer.ts<br/>categorizer.ts"]
  SUM --> LLM["src/llm/client.ts<br/>Ollama, LiteLLM ou provedor configurado"]
  KB --> EMB["src/knowledge/embedder.ts<br/>embeddings"]
  EMB --> LLM
  KB --> WEB["src/web/server.ts<br/>HTTP e WebSocket"]
  WEB --> UI["Cockpit"]
```

- Toda URL buscada por RSS e arXiv passa por `assertSafeFetchUrl` e cada redirecionamento é revalidado por `fetchWithPolicy` antes da requisição.
- Sumarização e categorização chamam o LLM pela mesma função (`generateTextWithFallback` em `src/llm/client.ts`).

## 🔧 Configuração

Copie `.env.example` para `.env` na pasta do projeto; o `.env` da pasta em que o comando roda não é lido. Sem `.env`, o sistema usa os padrões abaixo.

| Variável | Propósito | Obrigatório ou padrão | Exemplo |
|---|---|---|---|
| `LLM_PROVIDER` | Provedor de LLM: `ollama`, `openai`, `anthropic`, `google`, `litellm` ou `openrouter` | padrão `ollama` | `ollama` |
| `LLM_MODEL` | Sobrescreve o modelo do provedor selecionado | opcional | `llama3.2:3b` |
| `LLM_BASE_URL` | Sobrescreve a URL base do provedor | opcional | `http://127.0.0.1:11434` |
| `LLM_API_KEY` | Sobrescreve a chave do provedor | opcional | — |
| `LLM_TIMEOUT_MS` | Timeout das chamadas ao LLM | padrão `60000` | `60000` |
| `OLLAMA_BASE_URL` | URL do servidor Ollama | padrão `http://127.0.0.1:11434` | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Modelo do Ollama | padrão `llama3.2:3b` | `llama3.2:3b` |
| `OLLAMA_EMBED_MODEL` | Modelo de embeddings do Ollama | padrão `nomic-embed-text` | `nomic-embed-text` |
| `LITELLM_BASE_URL` | URL do proxy LiteLLM | padrão `http://127.0.0.1:4000` | `http://127.0.0.1:4000` |
| `LITELLM_MODEL` | Modelo do LiteLLM | padrão `ollama/<OLLAMA_MODEL>` | `ollama/llama3.2:3b` |
| `GITHUB_TOKEN` | Token da API do GitHub (coletor GitHub) | opcional | — |
| `INDEX_REPOS` | Repositórios públicos do comando `index`, como `dono/nome`, separados por vírgula | opcional | `juninmd/mika` |
| `MACHINE_PROJECT_DIRS` | Pastas onde ficam os clones, separadas por vírgula | opcional | `~/projetos` |
| `GITHUB_USERNAME` | Usuário do GitHub (coletor GitHub) | opcional | — |
| `HOST` | Interface de escuta do servidor web | padrão `127.0.0.1` | `127.0.0.1` |
| `PORT` | Porta do cockpit | padrão `3000` | `3000` |
| `DB_PATH` | Caminho do banco SQLite. Se for relativo, parte da pasta do projeto | padrão `data/pac-memory.db` | `data/pac-memory.db` |
| `CONTROL_API_TOKEN` | Token das rotas de controle do cockpit | opcional; sem ele, um token aleatório por processo é gerado (não é logado) e as rotas de controle ficam inacessíveis | — |
| `LEARNING_RSS_SOURCES` | URLs de RSS extras, separadas por vírgula | opcional | — |
| `LEARNING_ALLOWED_DOMAINS` | Domínios extras liberados para fetch, separados por vírgula | opcional | — |
| `LEARNING_ALLOW_HTTP` | Permite URLs HTTP no aprendizado | padrão `false` | `false` |
| `IA_KNOW_REPO_URL` | Repositório git de destino do IA Know | opcional | — |
| `IA_KNOW_AUTO_PUBLISH` | Publica automaticamente após o `learn` | padrão `false` | `false` |
| `PAPER_AGGREGATOR_ENABLED` | Ativa a coleta de artigos do arXiv | padrão `true` | `true` |

Opcionalmente, `LLM_FALLBACK_CHAIN` aceita provedores separados por vírgula no formato `provedor:modelo` (chaves opcionais em `FALLBACK_0_API_KEY`, `FALLBACK_1_API_KEY`, …).

Chaves e modelos por provedor, intervalos e limites de coleta estão em [`.env.example`](.env.example).

Não coloque chaves reais em arquivos versionados. O `.env` é ignorado pelo git.

## 💻 Desenvolvimento

```bash
pnpm install          # Instala as dependências
pnpm dev              # Roda em modo de desenvolvimento (tsx)
pnpm dev:web          # Roda apenas o servidor web
pnpm test             # Roda os testes (Vitest)
pnpm test:watch       # Testes em modo watch
pnpm typecheck        # Checagem de tipos (tsc --noEmit)
pnpm lint             # ESLint em src/
pnpm build            # Compila com tsc e copia os arquivos públicos do web
pnpm start            # Roda o build (dist/cli/index.js start)
```

## 🤝 Contribuição

As regras para agentes e contribuidores estão em [`AGENTS.md`](AGENTS.md). O modelo de pull request está em [`.github/pull_request_template.md`](.github/pull_request_template.md).

## 📚 Documentação

| Documento | Conteúdo |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Camadas da arquitetura e fluxo entre módulos |
| [`docs/PROJECT_HEALTH.md`](docs/PROJECT_HEALTH.md) | Registro da revisão de saúde do repositório |
| [`docs/plans/pac-memory-autonomous-brain.md`](docs/plans/pac-memory-autonomous-brain.md) | Plano do cérebro autônomo e da implantação em Kubernetes |

Estrutura do repositório:

```
pac-memory/
├── src/
│   ├── cli/          # Comandos da CLI
│   ├── agents/       # Sistema de agentes e coletores
│   ├── knowledge/    # Base de conhecimento (SQLite e FTS5)
│   ├── llm/          # Integração com LLM (Ollama e LiteLLM)
│   ├── learning/     # Motor de aprendizado RSS e arXiv
│   ├── evolution/    # Auto-evolução
│   ├── mcp/          # Servidor MCP
│   ├── publishers/   # Publicação no IA Know
│   ├── daily/        # Rotinas diárias (digest)
│   ├── security/     # Política de URLs e utilitários de segurança
│   ├── web/          # Servidor e cockpit web
│   └── shared/       # Tipos e utilitários compartilhados
├── data/             # Banco SQLite (gerado em execução)
├── docs/             # Arquitetura e planos
├── prompts/          # Templates de prompt
├── scripts/          # Scripts de build e utilitários
├── tests/            # Testes
└── k8s/              # Manifestos Kubernetes
```

## 🔒 Segurança

- **SSRF**: o aprendizado valida cada URL com `src/security/url-policy.ts` antes de buscar, revalida cada redirecionamento e bloqueia faixas privadas, loopback, link-local, CGNAT e IPv4 mapeado em IPv6.
- **Rotas de controle e mutações**: `CONTROL_API_TOKEN` protege `/api/control/*`, criação/edição/remoção de fontes (`/api/sources`) e de conhecimento (`PATCH`/`DELETE /api/knowledge/:id`, `POST`/`DELETE /api/knowledge/:id/pin`, `POST /api/knowledge/:id/revisions/:revisionId/restore`), além dos gatilhos `POST /api/intelligence/embed` e `/api/intelligence/daily-digest/generate`. O cockpit envia o token salvo no campo de token. Sem essa variável, o token é aleatório, não aparece no log, e essas rotas ficam inacessíveis.
- **Coletores gerados**: nomes sugeridos pelo LLM são normalizados para um arquivo dentro de `generated/` e a validação TypeScript roda sem shell.
- **Segredos**: `.env`, `data/` e bancos `*.db` estão no `.gitignore`.

## ⚠️ Limitações conhecidas

- A base começa vazia. Rode `pnpm dev:collect` ou use a ação COLLECT do cockpit antes de consultar.
- Sumarização, categorização e Q&A dependem de um provedor de LLM acessível, configurado em `LLM_PROVIDER`.
- Busca semântica, itens relacionados por embedding e backfill dependem do endpoint de embeddings (`OLLAMA_EMBED_MODEL` ou `LITELLM_EMBED_MODEL`); sem ele, a busca híbrida cai para FTS5.
- O cockpit e as rotas de controle foram pensados para uso local. Exponha-os à rede somente com `CONTROL_API_TOKEN` definido.

## 📄 Licença

ISC, conforme o campo `license` do [`package.json`](package.json).
