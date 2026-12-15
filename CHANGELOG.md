# Histórico de versões — U.N.B.R.I.S.

## v0.1.2 — 2026-12-14

### Erros resolvidos nesta versão

- **Animação das Sinapses ausente no Windows.** Com a opção "Efeitos de animação" desativada no Windows (ou "Ajustar
  para melhor desempenho", máquinas virtuais e Área de Trabalho Remota), o navegador pede às páginas que reduzam o
  movimento, e o UNBRIS removia toda a animação: grafo, tela de boas-vindas e sinais de fundo. Agora os sinais de luz
  continuam percorrendo as Sinapses, de forma mais lenta e discreta; só a flutuação dos Neurônios e o "pulsar" dos
  pontos ficam suspensos. A legenda da Interface cerebral indica "Movimento reduzido (preferência do sistema)".
- **Logo com fundo sólido.** A logo foi substituída pela versão com fundo transparente, que se integra aos temas
  claro e escuro (barra lateral, tela de boas-vindas e telas de carregamento).
- **Ícone da aba genérico.** O ícone exibido na aba do navegador não era a logo do UNBRIS. Agora é a própria logo,
  em `favicon.ico` (16, 32 e 48 px, compatível com Windows) e em PNG (32, 96 e 180 px).

### Novidades

- Nova aba **Configurações → Interface**, com:
  - **Modo claro**, alternável a qualquer momento;
  - **Tamanho da interface** (Padrão 100%, Grande 115% e Muito grande 130%), que aumenta texto e elementos juntos;
    em telas estreitas o tamanho é limitado automaticamente para que nada fique cortado;
  - **Modo de acessibilidade**, que aumenta o contraste de todos os textos para no mínimo 7:1, nos dois temas.
- As preferências de interface ficam salvas em `config/settings.json` e são aplicadas já na abertura, sem "piscar" o
  tema escuro.
- As cores dos Neurônios se ajustam ao tema ativo, para continuarem legíveis no modo claro.

### Ajustes

- Revisão de responsividade em notebooks, tablets e celulares: cartões, barra de ferramentas da Biblioteca, gráficos
  do Histórico, busca e legenda da Interface cerebral, campos das Configurações e detalhe do Neurônio.
- Arrastar e aproximar a Interface cerebral funciona corretamente com a interface ampliada.

### Correções previstas para a próxima versão

- **Desempenho do grafo com muitos Neurônios:** o cálculo da disposição dos nós ainda ocorre na tela principal
  (2 a 4 segundos para montar 2.000 nós ou mais). A previsão é levá-lo para segundo plano.
- **Importação em lote mais rápida:** arquivos com milhares de Neurônios levam alguns segundos para serem gravados.
- **Proteção contra tentativas repetidas de senha** nas operações de exportação e importação protegidas.
- **Atualização de título e cor de um Neurônio numa única operação**, quando os dois forem alterados juntos.
- **Testes automatizados da interface.**
- **Validação em Windows real** da correção da animação (testada no motor Chromium, o mesmo do Edge e do Vivaldi,
  com a preferência de movimento reduzido simulada).

## v0.1.1 — 2026-12-12

- Animação de Sinapses na Interface cerebral e na tela de boas-vindas.
- Aviso imediato de título repetido, com opção de adicionar o conteúdo ao Neurônio existente.
- Cor personalizada para cada Neurônio.
- Página **Histórico** e painel de evolução na Visão geral.
- **Notificações** de marcos configuráveis.
- Senha de exportação e arquivos **protegidos por criptografia** (`.unbris`).

### Erros resolvidos na v0.1.1

- A página do Neurônio não era atualizada quando um conteúdo era adicionado a ele a partir do aviso de título
  repetido.
- A animação do grafo travava a interface com muitos Neurônios; agora ela é limitada e se ajusta ao desempenho do
  computador.

## v0.1 — 2026-12-11

Primeira versão: Neurônios e Sub-dados, Sinapses, busca, Interface cerebral, importação e exportação (JSON,
Markdown e texto), banco local DuckDB e funcionamento 100% offline.
