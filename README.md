# U.N.B.R.I.S. — v0.1

**Unlimited Neural Brain Repository & Information System**

O UNBRIS é um sistema local de gerenciamento de conhecimento: um "cérebro externo" para guardar, conectar,
organizar e consultar as suas próprias informações. Inspirado em ferramentas de notas conectadas como o Obsidian,
ele funciona 100% no seu dispositivo, sem internet, sem serviços em nuvem e sem inteligência artificial integrada.

## Proposta e objetivos

- **Independência:** seus dados ficam em um banco de dados local, sob seu controle, sem depender de servidores externos.
- **Conhecimento conectado:** cada ideia vira um nó de uma rede, ligado a outras ideias, que pode ser explorada visualmente.
- **Recuperação rápida:** encontrar qualquer informação pelo título que você mesmo definiu ou pelo conteúdo interno.
- **Portabilidade:** exportar e importar conteúdos manualmente para levá-los a outros dispositivos ou trazer
  materiais externos, como resumos gerados por outras ferramentas.
- **Nomenclatura consciente:** o sistema nunca gera títulos automaticamente. Você dá nome a cada ideia com as
  palavras que usará depois para encontrá-la.

## Conceitos

| Termo | Significado |
|---|---|
| **Neurônio** | Unidade principal de conhecimento. Tem um título único, definido manualmente, e reúne as informações sobre um tema. |
| **Sub-dado** | Bloco interno de um Neurônio (tópico + conteúdo), usado para organizar partes, anotações e desdobramentos do tema. |
| **Sinapse** | Ligação entre dois Neurônios. |
| **Interface cerebral** | Visualização em grafo interativo dos Neurônios e das Sinapses. |

## Funcionalidades da v0.1

- **Neurônios e Sub-dados:** criar, ler, editar e excluir, com tudo gravado no banco DuckDB local.
- **Títulos manuais e únicos:** o título é obrigatório e não pode se repetir. Maiúsculas, minúsculas e espaços
  extras não diferenciam títulos.
- **Sinapses:** criadas e removidas na página do Neurônio, buscando o Neurônio que se quer conectar.
- **Exclusão segura:** ao excluir um Neurônio, seus Sub-dados e Sinapses são removidos juntos, depois de uma
  confirmação que mostra quantos itens serão apagados.
- **Importação e exportação:**
  - exportação de todos os Neurônios ou de um único Neurônio, em JSON (completo e reimportável, com as Sinapses)
    ou em Markdown (para leitura);
  - importação de arquivos `.json`, `.md` e `.txt`. Antes de gravar, o usuário digita o título de cada Neurônio.
    O título encontrado no arquivo aparece só como referência.
- **Busca:** encontra Neurônios pelo título e pelo conteúdo dos Sub-dados, com destaque do trecho encontrado.
  Está disponível na Biblioteca, na tela Pesquisar (atalho `Ctrl/⌘ + K`) e na Interface cerebral.
- **Interface cerebral:** grafo interativo em que é possível arrastar os nós, dar zoom e mover a visualização.
  A busca destaca os Neurônios encontrados. Ao selecionar um Neurônio, um painel lateral mostra os seus Sub-dados.
- **Visão geral:** estatísticas reais (Neurônios, Sinapses, Sub-dados e tamanho do banco), atalhos e Neurônios recentes.
- **Configurações:** nome do usuário e local dos dados, guardados em um arquivo JSON separado do banco de conhecimento.
- **Funcionamento offline:** a interface é servida pelo próprio servidor local e as fontes vêm junto com o projeto.

### Desempenho

- Somente a tela ativa fica carregada.
- As buscas esperam o usuário parar de digitar e cancelam a consulta anterior.
- Listagem e resultados são paginados.
- O grafo recebe apenas dados leves. Os Sub-dados de um Neurônio são carregados apenas quando ele é selecionado.

## Tecnologias

- **Back-end:** Python, usando apenas a biblioteca padrão para a API HTTP local, mais o **DuckDB** como banco embarcado.
- **Front-end:** React 19, TypeScript, Vite e Tailwind CSS v4.
- **Configurações:** arquivo JSON local.

## Estrutura

```text
├── backend/          # API local em Python (biblioteca padrão + DuckDB)
│   ├── unbris/       # config.py (JSON), repository.py (DuckDB), portability.py (importação/exportação), server.py (HTTP)
│   ├── tests/        # testes automatizados (unittest)
│   ├── run.py        # ponto de entrada
│   └── requirements.txt
├── frontend/         # Interface React 19 + TypeScript + Vite + Tailwind CSS v4
│   ├── src/          # App, componentes e páginas
│   └── dist/         # interface compilada, servida pelo back-end
├── IMG/              # imagens de referência e paleta de cores oficial
├── config/           # settings.json (preferências locais), criado no primeiro uso
└── data/             # unbris.duckdb (banco local), criado no primeiro uso
```

## Requisitos

- Python 3.11+ (validado com 3.14) e Node.js 20+ (validado com 22; necessário apenas para compilar a interface).

## Instalação e execução

```bash
# 1. Back-end
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. Interface (somente se frontend/dist não existir ou após alterar o front-end)
cd ../frontend
npm install
npm run build

# 3. Executar
cd ../backend
.venv/bin/python run.py            # abre http://127.0.0.1:8765
.venv/bin/python run.py --port 9000 --no-browser
```

O servidor escuta somente em `127.0.0.1`. O banco `data/unbris.duckdb` e o arquivo `config/settings.json`
são criados automaticamente no primeiro uso.

### Desenvolvimento da interface

Com o back-end em execução (porta 8765), `npm run dev` em `frontend/` inicia o Vite em
`http://127.0.0.1:5173`, encaminhando `/api` para o back-end.

## Testes

```bash
cd backend && .venv/bin/python -m unittest discover -s tests -v
cd frontend && npm run typecheck
```

## Privacidade

Nenhum dado sai do seu dispositivo. O servidor aceita apenas conexões locais, e o banco de dados e as
preferências ficam nas pastas `data/` e `config/`, que não devem ser publicadas junto com o código.
