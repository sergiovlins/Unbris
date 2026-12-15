# U.N.B.R.I.S. — v0.1.2

**Unlimited Neural Brain Repository & Information System**

O UNBRIS é um sistema local de gerenciamento de conhecimento: um "cérebro externo" para guardar, conectar,
organizar e consultar as suas próprias informações. Inspirado em ferramentas de notas conectadas como o Obsidian,
ele funciona **100% no seu computador**, sem internet, sem serviços em nuvem e sem inteligência artificial integrada.

---

## Sumário

1. [Proposta e objetivos](#proposta-e-objetivos)
2. [Conceitos](#conceitos)
3. [Funcionalidades](#funcionalidades)
4. [Novidades e correções da v0.1.2](#novidades-e-correções-da-v012)
5. [O que você precisa](#o-que-você-precisa)
6. [Instalação passo a passo — Windows](#instalação-passo-a-passo--windows)
7. [Instalação passo a passo — Linux e macOS](#instalação-passo-a-passo--linux-e-macos)
8. [Como usar](#como-usar)
9. [Seus dados e cópias de segurança](#seus-dados-e-cópias-de-segurança)
10. [Atualizando a partir de versões anteriores](#atualizando-a-partir-de-versões-anteriores)
11. [Problemas comuns](#problemas-comuns)
12. [Para desenvolvedores](#para-desenvolvedores)
13. [Privacidade e segurança](#privacidade-e-segurança)

---

## Proposta e objetivos

- **Independência:** seus dados ficam em um banco de dados local, sob seu controle, sem depender de servidores externos.
- **Conhecimento conectado:** cada ideia vira um nó de uma rede, ligado a outras ideias, que pode ser explorada visualmente.
- **Recuperação rápida:** encontre qualquer informação pelo título que você mesmo definiu ou pelo conteúdo interno.
- **Portabilidade:** exporte e importe conteúdos manualmente para levá-los a outros dispositivos ou trazer
  materiais externos, como resumos gerados por outras ferramentas. Se quiser, proteja os arquivos com senha.
- **Nomenclatura consciente:** o sistema nunca gera títulos automaticamente. Você dá nome a cada ideia com as
  palavras que usará depois para encontrá-la.

## Conceitos

| Termo | Significado |
|---|---|
| **Neurônio** | Unidade principal de conhecimento. Tem um título único, definido por você, e reúne as informações sobre um tema. |
| **Sub-dado** | Bloco dentro de um Neurônio (tópico + conteúdo), usado para organizar partes, anotações e desdobramentos do tema. |
| **Sinapse** | Ligação entre dois Neurônios. |
| **Interface cerebral** | Visualização em grafo interativo dos Neurônios e das Sinapses. |

## Funcionalidades

- **Neurônios e Sub-dados:** criar, ler, editar e excluir, com tudo gravado no banco local (DuckDB).
- **Títulos únicos:** o título é obrigatório e não pode se repetir. Maiúsculas, minúsculas e espaços extras não
  diferenciam títulos. Se você digitar um título que já existe, o UNBRIS avisa na hora e oferece adicionar o
  texto como um novo Sub-dado do Neurônio existente.
- **Sinapses:** criadas e removidas na página do Neurônio, buscando o Neurônio que se quer conectar.
- **Cores:** cada Neurônio pode ter a sua cor, escolhida entre tons da identidade visual ou livremente. Cores muito
  escuras são clareadas automaticamente na tela para continuarem legíveis.
- **Exclusão segura:** ao excluir um Neurônio, seus Sub-dados e Sinapses são removidos juntos, depois de uma
  confirmação que mostra quantos itens serão apagados.
- **Busca:** encontra Neurônios pelo título e pelo conteúdo dos Sub-dados, com destaque do trecho encontrado.
  Disponível na Biblioteca, na tela Pesquisar (atalho `Ctrl + K` ou `⌘ + K`) e na Interface cerebral.
- **Interface cerebral viva:** os Neurônios flutuam suavemente e sinais de luz percorrem as Sinapses. É possível
  arrastar os nós, dar zoom e mover a visualização. A busca destaca os Neurônios encontrados, e ao selecionar um
  Neurônio um painel lateral mostra os seus Sub-dados.
- **Histórico:** mostra quantos Neurônios e Sinapses foram criados (e excluídos) ao longo do tempo, com gráficos
  de 7, 30 e 90 dias e uma linha do tempo dos eventos. É um registro quantitativo da sua estrutura.
- **Notificações de marcos:** você define quantidades (por exemplo, "100 Neurônios criados") e o sino no topo da
  tela avisa quando cada marco é alcançado. Nenhum marco vem pré-definido.
- **Importação e exportação:**
  - exportação de todos os Neurônios ou de um único Neurônio, em JSON (completo e reimportável, com Sinapses e
    cores) ou em Markdown (para leitura);
  - exportação **protegida por senha** (arquivo `.unbris`, criptografado);
  - importação de arquivos `.json`, `.md`, `.txt` e `.unbris`. Antes de gravar, você digita o título de cada
    Neurônio; o título encontrado no arquivo aparece só como referência.
- **Visão geral:** estatísticas reais, evolução da estrutura nos últimos dias, atalhos e Neurônios recentes.
- **Interface personalizável e acessível:** modo claro, três tamanhos de interface (100%, 115% e 130%) e um modo de
  acessibilidade que eleva o contraste de todos os textos para no mínimo 7:1, nos temas claro e escuro.
- **Funcionamento offline:** a interface é servida pelo próprio programa e as fontes vêm junto com o projeto.

### Desempenho

- Somente a tela aberta fica carregada.
- As buscas esperam você parar de digitar e cancelam a consulta anterior.
- Listas e resultados são carregados aos poucos ("Carregar mais").
- A animação da Interface cerebral é leve (cerca de 30 quadros por segundo). Ela é pausada automaticamente quando
  há mais de 400 Neurônios ou quando o computador não consegue acompanhá-la. Se o sistema operacional pedir
  "reduzir movimento", os sinais de luz continuam, mais discretos, e só a flutuação dos Neurônios é suspensa.

## Novidades e correções da v0.1.2

### Novidades

- Nova aba **Configurações → Interface**, com **modo claro**, **tamanho da interface** (Padrão, Grande e Muito
  grande) e **modo de acessibilidade** (alto contraste de textos). As escolhas são aplicadas na hora e ficam salvas.
- Logo com **fundo transparente**, integrada aos temas claro e escuro, e a logo do UNBRIS como **ícone da aba** do
  navegador.
- Interface revisada para notebooks, tablets e celulares.

### Erros resolvidos nesta versão

- **Animação ausente no Windows:** com "Efeitos de animação" desativado no Windows, a animação das Sinapses
  desaparecia por completo. Agora os sinais de luz continuam, de forma mais discreta.
- **Logo com fundo sólido** e **ícone da aba genérico** (que não era a logo do UNBRIS).

### Correções previstas para a próxima versão

Desempenho do grafo com muitos Neurônios, importação em lote mais rápida, proteção contra tentativas repetidas de
senha, atualização de título e cor numa única operação, testes automatizados da interface e validação da correção da
animação em Windows real. Detalhes no arquivo [`CHANGELOG.md`](CHANGELOG.md), que traz o histórico completo de
versões.

---

## O que você precisa

- Um computador com **Windows 10/11**, **Linux** ou **macOS**.
- **Python 3.11 ou mais recente** (é gratuito; veja abaixo como instalar).
- Um navegador atualizado (Firefox, Chrome, Edge ou Safari).
- Cerca de 200 MB livres para o programa e suas dependências.

> A interface já vem pronta na pasta `frontend/dist`. Você **não** precisa instalar Node.js para usar o UNBRIS:
> ele só é necessário para quem quiser modificar a interface (veja [Para desenvolvedores](#para-desenvolvedores)).

A internet só é necessária **uma vez**, durante a instalação, para baixar as duas bibliotecas que o UNBRIS usa
(DuckDB e `cryptography`). Depois disso, tudo funciona offline.

---

## Instalação passo a passo — Windows

### 1. Instale o Python

1. Acesse <https://www.python.org/downloads/> e baixe a versão mais recente para Windows.
2. Execute o instalador e **marque a opção "Add python.exe to PATH"** na primeira tela. Depois clique em
   **Install Now**.
3. Para conferir, abra o **PowerShell** (menu Iniciar → digite "PowerShell" → Enter) e execute:

   ```powershell
   py --version
   ```

   Deve aparecer algo como `Python 3.13.x`. Se aparecer um erro, veja [Problemas comuns](#problemas-comuns).

### 2. Abra a pasta do UNBRIS no PowerShell

1. Extraia (descompacte) o UNBRIS em uma pasta, por exemplo `C:\Users\SeuNome\UNBRIS`.
2. Abra essa pasta no Explorador de Arquivos, entre na subpasta **`backend`**, clique com o botão direito em um
   espaço vazio e escolha **"Abrir no Terminal"**.

   Ou, no PowerShell, digite (ajustando o caminho):

   ```powershell
   cd "C:\Users\SeuNome\UNBRIS\backend"
   ```

### 3. Instale as dependências (só na primeira vez)

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Isso cria um ambiente isolado na pasta `backend\.venv`, sem interferir em outros programas do computador.

### 4. Inicie o UNBRIS

```powershell
.\.venv\Scripts\python.exe run.py
```

O navegador abre sozinho em <http://127.0.0.1:8765>. Se não abrir, copie esse endereço no navegador.

**Para encerrar**, volte ao PowerShell e pressione `Ctrl + C`.

**Nas próximas vezes**, basta abrir o PowerShell na pasta `backend` e repetir o passo 4.

---

## Instalação passo a passo — Linux e macOS

### 1. Confira (ou instale) o Python

Abra o **Terminal** e execute:

```bash
python3 --version
```

- **macOS:** se não tiver o Python 3.11+, baixe em <https://www.python.org/downloads/>.
- **Ubuntu/Debian:** `sudo apt install python3 python3-venv`
- **Fedora:** `sudo dnf install python3`

### 2. Entre na pasta `backend`

```bash
cd ~/UNBRIS/backend        # ajuste para o local onde você extraiu o UNBRIS
```

### 3. Instale as dependências (só na primeira vez)

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
```

### 4. Inicie o UNBRIS

```bash
.venv/bin/python run.py
```

O navegador abre em <http://127.0.0.1:8765>. **Para encerrar**, pressione `Ctrl + C` no Terminal.

### Opções de inicialização (todos os sistemas)

| Opção | Para que serve | Exemplo (Windows) | Exemplo (Linux/macOS) |
|---|---|---|---|
| `--port` | Usar outra porta, se a 8765 estiver ocupada | `.\.venv\Scripts\python.exe run.py --port 9000` | `.venv/bin/python run.py --port 9000` |
| `--no-browser` | Não abrir o navegador automaticamente | `.\.venv\Scripts\python.exe run.py --no-browser` | `.venv/bin/python run.py --no-browser` |

---

## Como usar

### Primeiro acesso

Na tela de boas-vindas, digite como quer ser chamado. O nome fica salvo apenas no seu computador.

### Criar um Neurônio

1. Clique em **Novo neurônio** (canto superior direito).
2. Digite o **título** (obrigatório) e, se quiser, um texto: ele vira o primeiro Sub-dado.
3. Se o título já existir, o UNBRIS avisa na hora. Você pode escolher outro título ou clicar em
   **Adicionar como Sub-dado de "…"** para guardar o texto dentro do Neurônio que já existe.

### Organizar um Neurônio

Abra um Neurônio pela **Biblioteca**, pela busca ou pela Interface cerebral. Na página dele você pode:

- **renomear** (ícone de lápis ao lado do título);
- **adicionar, editar e remover Sub-dados** (tópico opcional + conteúdo);
- **criar Sinapses**: no painel "Sinapses", digite o nome de outro Neurônio e clique nele; o **×** remove a ligação;
- **escolher a cor**: clique em um dos tons sugeridos ou use **Cor livre** e **Aplicar**; **Restaurar padrão** volta à cor original;
- **exportar** apenas este Neurônio;
- **excluir** o Neurônio (com confirmação).

### Encontrar informações

- **Pesquisar** (menu ou `Ctrl + K`): procura em títulos e no conteúdo dos Sub-dados.
- **Biblioteca:** lista todos os Neurônios e tem um campo de filtro rápido.
- **Interface cerebral:** clique em um Neurônio para ver os Sub-dados no painel lateral; dê **duplo clique** para
  abri-lo; arraste os nós; use a **roda do mouse** para zoom; o botão **⟳** reorganiza o grafo.

### Acompanhar a evolução

- **Visão geral:** painel "Evolução da estrutura" com as criações dos últimos 7 ou 30 dias.
- **Histórico** (menu): totais de Neurônios e Sinapses criados e excluídos, gráficos de 7/30/90 dias e a linha do
  tempo de eventos, que pode ser filtrada.

### Notificações de marcos

1. Vá em **Configurações → Notificações** (ou clique no sino → **Configurar marcos**).
2. Adicione as quantidades desejadas em "Neurônios criados" e/ou "Sinapses criadas" e clique em **Salvar marcos**.
3. Quando um marco for alcançado, aparece um aviso e um ponto laranja no **sino**. Clique no sino para ver os
   alertas e marcá-los como lidos.

### Personalizar a interface

Em **Configurações → Interface**:

- **Modo claro:** ative a chave para usar fundos claros; desative para voltar ao tema escuro.
- **Tamanho da interface:** escolha Padrão (100%), Grande (115%) ou Muito grande (130%). Texto e elementos
  aumentam juntos. Em telas estreitas, o tamanho é limitado automaticamente para que nada fique cortado; um aviso
  informa quando isso acontece.
- **Modo de acessibilidade:** aumenta o contraste de todos os textos (no mínimo 7:1), em qualquer tema.

As escolhas valem na hora e ficam salvas em `config/settings.json`.

### Proteger exportações com senha

1. Vá em **Configurações → Segurança** e cadastre uma **senha de exportação**. Ela precisa ter:
   - pelo menos **12 caracteres**;
   - pelo menos **um sinal** (por exemplo `@ ! # $ % & *`);
   - **nenhuma sequência de números** (como `123`, `4567` ou `987`).
2. Em **Configurações → Importar e exportar** (ou na página de um Neurônio), marque
   **Proteger com senha (criptografia)** e escolha Markdown ou JSON. Confirme a senha.
3. O arquivo é salvo com a extensão **`.unbris`** e só pode ser aberto com essa senha.

> **Atenção:** não existe recuperação de senha. Se você esquecê-la, os arquivos protegidos não poderão ser abertos.

### Importar conteúdos

1. Vá em **Configurações → Importar e exportar** → **Escolher arquivo** (`.json`, `.md`, `.txt` ou `.unbris`).
2. Se o arquivo for protegido, digite a senha usada na exportação.
3. Digite o **título** de cada Neurônio. Se um título já existir, você pode marcar a opção para adicionar o
   conteúdo como Sub-dados do Neurônio existente.
4. Clique em **Importar**.

---

## Seus dados e cópias de segurança

| O quê | Onde fica |
|---|---|
| Banco de conhecimento (Neurônios, Sub-dados, Sinapses, histórico, notificações) | `data/unbris.duckdb` |
| Preferências (nome, marcos, interface, verificador da senha de exportação) | `config/settings.json` |

O caminho completo do banco aparece em **Configurações → Geral → Local dos dados**.

**Para fazer uma cópia de segurança:** encerre o UNBRIS (`Ctrl + C`) e copie as pastas `data` e `config` para outro
lugar (pendrive, HD externo etc.). Você também pode usar a exportação em JSON, que pode ser protegida por senha.

---

## Atualizando a partir de versões anteriores

### Da v0.1.1 para a v0.1.2

1. **Faça uma cópia de segurança** das pastas `data` e `config` da versão anterior.
2. Copie essas duas pastas para dentro da pasta da v0.1.2, substituindo as pastas vazias.
3. Não há dependências novas. Se você reaproveitar a pasta `backend/.venv` da v0.1.1, nada precisa ser instalado;
   em uma pasta nova, faça o passo 3 da instalação normalmente.
4. Inicie o UNBRIS. As preferências de interface começam no padrão (tema escuro, 100%, sem alto contraste).

### Da v0.1 para a v0.1.2

Siga os passos acima e instale as dependências (passo 3 da instalação): desde a v0.1.1 o UNBRIS usa também a
biblioteca `cryptography`. Na primeira abertura, o banco é **atualizado automaticamente**: nada é apagado, e o
histórico dos Neurônios e Sinapses que já existiam é reconstruído a partir das datas de criação.

---

## Problemas comuns

| Problema | Solução |
|---|---|
| Windows: `py` não é reconhecido | Reinstale o Python marcando **"Add python.exe to PATH"**, feche e abra o PowerShell de novo. Também pode tentar `python --version`. |
| Linux: `No module named venv` | Instale o pacote de ambientes virtuais: `sudo apt install python3-venv` (Ubuntu/Debian). |
| `Não foi possível iniciar na porta 8765` | A porta está ocupada (talvez o UNBRIS já esteja aberto). Feche a outra janela ou use `--port 9000`. |
| O navegador não abriu | Abra manualmente o endereço <http://127.0.0.1:8765> (ou a porta que você escolheu). |
| Erro ao instalar dependências | Confira a conexão com a internet e a versão do Python (3.11+). Atualize o pip (comando do passo 3) e tente de novo. |
| "Servidor local indisponível" na tela | A janela do PowerShell/Terminal foi fechada. Inicie o UNBRIS novamente (passo 4). |
| Esqueci a senha de exportação | Arquivos já protegidos não podem ser abertos sem ela. Em **Configurações → Segurança** é possível cadastrar outra senha, mas isso exige a senha atual. Se não a lembrar, apague a chave `export_password` do arquivo `config/settings.json` (com o UNBRIS fechado) e cadastre uma nova. |
| A animação parou e a legenda diz "Animação pausada" | Isso é proposital: há muitos Neurônios ou o computador estava lento, e a animação foi pausada para não travar o sistema. |
| A legenda diz "Movimento reduzido (preferência do sistema)" | O sistema operacional pede menos movimento (no Windows: Configurações → Acessibilidade → Efeitos visuais → "Efeitos de animação" desativado). Os sinais de luz continuam; só a flutuação dos Neurônios fica parada. |
| O ícone da aba não mudou após atualizar | O navegador guarda ícones em cache. Feche e abra a aba novamente ou limpe o cache do navegador. |

---

## Para desenvolvedores

### Estrutura

```text
├── backend/          # API local em Python (biblioteca padrão + DuckDB + cryptography)
│   ├── unbris/       # config.py (JSON), repository.py (DuckDB), portability.py (importação/exportação),
│   │                 # security.py (criptografia), server.py (HTTP)
│   ├── tests/        # testes automatizados (unittest)
│   ├── run.py        # ponto de entrada
│   └── requirements.txt
├── frontend/         # Interface React 19 + TypeScript + Vite + Tailwind CSS v4
│   ├── src/          # App, componentes e páginas
│   └── dist/         # interface compilada, servida pelo back-end
├── CHANGELOG.md      # histórico de versões, erros resolvidos e correções previstas
├── IMG/              # imagens de referência e paleta de cores oficial
├── config/           # settings.json (preferências locais), criado no primeiro uso
└── data/             # unbris.duckdb (banco local), criado no primeiro uso
```

### Tecnologias

- **Back-end:** Python (biblioteca padrão para a API HTTP local), **DuckDB** como banco embarcado e
  **cryptography** para a criptografia (AES-256-GCM, com chave derivada por scrypt).
- **Front-end:** React 19, TypeScript, Vite e Tailwind CSS v4.
- **Configurações:** arquivo JSON local.

### Testes do back-end

```powershell
# Windows (na pasta backend)
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

```bash
# Linux/macOS (na pasta backend)
.venv/bin/python -m unittest discover -s tests -v
```

### Modificar a interface

Requer **Node.js 20+** (<https://nodejs.org/>). Na pasta `frontend`:

```bash
npm install          # só na primeira vez
npm run typecheck    # verificação de tipos
npm run build        # gera frontend/dist, usado pelo back-end
```

Para desenvolver com recarregamento automático, deixe o back-end rodando (porta 8765) e execute `npm run dev`
na pasta `frontend`. A interface abre em <http://127.0.0.1:5173> e encaminha `/api` para o back-end.
Os comandos `npm` são iguais no Windows, Linux e macOS.

---

## Privacidade e segurança

- Nenhum dado sai do seu computador. O servidor aceita apenas conexões locais (`127.0.0.1`), recusa endereços de
  outros sites e não expõe detalhes internos em mensagens de erro.
- A senha de exportação **nunca é gravada**: o UNBRIS guarda apenas um verificador protegido (scrypt).
- Arquivos `.unbris` são cifrados com **AES-256-GCM**: sem a senha, o conteúdo não pode ser lido, e qualquer
  alteração no arquivo é detectada.
- As pastas `data/` e `config/` contêm seus dados pessoais e **não devem ser publicadas** junto com o código.
