# Histórico de versões — U.N.B.R.I.S.

## v0.1.3 — 2026-12-21

### Novidades

- **Neurônios Protegidos.** Qualquer Neurônio pode ser protegido pela senha global, no botão **Proteger com
  senha** da página do Neurônio. O título e os Sub-dados passam a ficar criptografados no banco (AES-256-GCM).
  - Os Neurônios protegidos ficam na aba **Neurônios Protegidos**, no painel direito da Interface cerebral, e só
    aparecem depois que a senha global é informada.
  - Eles nunca aparecem na Biblioteca, na busca, nas estatísticas nem na exportação. No grafo, só aparecem com
    a aba desbloqueada.
  - O desbloqueio termina sozinho após 15 minutos sem uso, ou na hora, pelo botão de bloquear.
  - Duas senhas incorretas seguidas bloqueiam o uso da senha por 10 minutos, mesmo que o UNBRIS seja reiniciado.
  - Quem esqueceu a senha pode redefini-la em **Configurações → Segurança**. Nesse caso, **somente** os Neurônios
    protegidos são excluídos (o sistema informa quantos antes de confirmar); os demais Neurônios não são afetados.
- **Criar Sinapses arrastando.** Na Interface cerebral, arraste um Neurônio até outro: o alvo fica destacado e,
  ao soltar, aparece a opção **Vincular Sinapse** ou **Cancelar**. O Neurônio arrastado volta à posição original.
- **Grafo mais espaçoso.** Os Neurônios ocupam melhor a área disponível conforme a quantidade aumenta, ficam
  centralizados e não se sobrepõem. Neurônios ainda sem Sinapses ficam perto do grupo principal.
- **Intensidade dos efeitos** (Configurações → Interface): Suave, Padrão ou Intensa, para as linhas das Sinapses,
  brilhos e sinais animados. A escolha é salva separadamente para o tema escuro e o claro.
- **Tamanho da interface automático ou manual.** No modo automático, telas Full HD (1920px) usam 135% e telas menores
  reduzem gradualmente até 100%. No modo manual, um controle deslizante vai de 100% a 150%, de 5 em 5.

### Erros resolvidos nesta versão

- **Importação de arquivos exportados pelo próprio UNBRIS.** Arquivos `.json`, `.md` e `.unbris` exportados pelo
  UNBRIS voltam com os títulos já preenchidos. Um `.md` com vários Neurônios não é mais importado como um só.
- **Tela travando com muitos Neurônios.** O cálculo da disposição do grafo agora roda em segundo plano.
- **Importação em lote lenta.** Gravar 2.000 Neurônios caiu de cerca de 20 segundos para menos de 1 segundo.
- **Tentativas repetidas de senha.** Senhas globais incorretas (exportação protegida, troca de senha e
  Neurônios Protegidos) agora levam ao bloqueio de 10 minutos após dois erros seguidos.
- **Título e cor de um Neurônio** alterados juntos agora são gravados numa única operação.
- **"Erro inesperado" após bloquear, proteger ou desproteger.** Algumas dessas ações deixavam a ação seguinte com
  falha.
- **Rolagem horizontal** nos cartões de estatística em telas de notebook com a interface ampliada.
- **Contraste do botão principal** no modo de acessibilidade (agora acima de 7:1).

### Outras mudanças

- A aba **Notificações** foi removida das Configurações, junto com a definição manual de marcos. Os avisos de marcos
  passarão a usar valores predefinidos, que serão definidos numa próxima versão; até lá, nenhum aviso de marco é
  exibido.
- O banco de dados é atualizado automaticamente na primeira abertura (sem perda de dados).
- Testes automatizados da interface (`npm test`).

### Pendências conhecidas

- Validação em Windows real do tamanho automático da interface e da animação com "reduzir movimento".
- Definição dos valores predefinidos dos marcos de notificação.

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
