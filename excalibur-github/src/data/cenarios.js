/**
 * Seis cenários ILUSTRATIVOS de Segurança Pública. Todos usam dados fictícios.
 * "acao" é interpretada por modules/cenarios.js.
 * "centro" é usado no modo demonstração; no modo Enterprise o zoom vai para a extensão da Imagem A.
 */
export const CENARIOS = [
  {
    id: "eventos",
    icon: "group",
    titulo: "Planejamento de operações e eventos",
    situacao:
      "Grande evento com público estimado elevado exige definição de perímetro, rotas de acesso e pontos de observação.",
    ajuda:
      "Imagens recentes permitem medir rotas e perímetros, marcar pontos de observação e compartilhar o planejamento com as equipes.",
    centro: [-79.3895, 43.6414],
    zoom: 16,
    acao: { modulo: "registrar", ferramenta: "distance" }
  },
  {
    id: "video",
    icon: "video",
    titulo: "Videomonitoramento integrado ao mapa",
    situacao:
      "Imagens de VANT ou câmeras móveis precisam ser analisadas com a localização exata do sensor e da área filmada.",
    ajuda:
      "O vídeo geoespacial (FMV) sincroniza o quadro com o mapa, mostrando sensor, trajetória e campo de visão em tempo real.",
    centro: [-79.38, 43.645],
    zoom: 15,
    acao: { modulo: "video" }
  },
  {
    id: "fronteira",
    icon: "compass-north-circle",
    titulo: "Faixa de fronteira e divisas",
    situacao:
      "Monitoramento de áreas de divisa para identificar novas vias, estruturas ou acessos não autorizados.",
    ajuda:
      "A comparação com cortina (swipe) entre duas datas evidencia mudanças e permite registrar cada achado com rastreabilidade.",
    centro: [-79.357, 43.665],
    zoom: 15,
    acao: { modulo: "explorar", modo: "swipe" }
  },
  {
    id: "ambiental",
    icon: "tree",
    titulo: "Crimes ambientais e áreas de interesse",
    situacao:
      "Denúncia de supressão de vegetação em área protegida precisa ser verificada antes do deslocamento de equipe.",
    ajuda:
      "A comparação temporal lado a lado mostra antes e depois, e a medição de área quantifica a supressão.",
    centro: [-79.362, 43.688],
    zoom: 16,
    acao: { modulo: "explorar", modo: "side" }
  },
  {
    id: "desastres",
    icon: "exclamation-mark-triangle",
    titulo: "Desastres e emergências",
    situacao:
      "Após um evento extremo, é preciso identificar vias bloqueadas e pontos de apoio e resgate rapidamente.",
    ajuda:
      "Analistas registram vias bloqueadas e pontos de resgate sobre a imagem; o resultado é compartilhado em minutos.",
    centro: [-79.375, 43.655],
    zoom: 14,
    acao: {
      modulo: "registrar",
      filtro: ["Via bloqueada", "Ponto de observação"],
      categoria: "Via bloqueada"
    }
  },
  {
    id: "estrategico",
    icon: "graph-bar",
    titulo: "Análise e planejamento estratégico",
    situacao:
      "A coordenação precisa de uma visão consolidada das observações para priorizar recursos.",
    ajuda:
      "As observações registradas viram indicadores por categoria e por data da imagem, prontos para relatório.",
    centro: [-79.383, 43.655],
    zoom: 13,
    acao: { modulo: "compartilhar" }
  }
];
