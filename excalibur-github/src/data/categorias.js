/**
 * Categorias de observação. As cores seguem uma ordem categórica fixa validada para
 * daltonismo (blue, orange, aqua, yellow, magenta) e a mesma cor identifica a categoria
 * no mapa, no contador e nos gráficos.
 */
export const CATEGORIAS = [
  { value: "Acesso irregular", icon: "walking", light: "#257de0", dark: "#338ced" },
  { value: "Estrutura suspeita", icon: "organization", light: "#f47230", dark: "#e76624" },
  { value: "Área desmatada", icon: "tree", light: "#00b894", dark: "#00a888" },
  { value: "Via bloqueada", icon: "road-sign", light: "#f2a600", dark: "#d28e05" },
  { value: "Ponto de observação", icon: "view-visible", light: "#ee7fac", dark: "#e24d8b" }
];

export const PRIORIDADES = ["Alta", "Média", "Baixa"];

export const categoryColor = (value, mode = "dark") =>
  CATEGORIAS.find((c) => c.value === value)?.[mode] ?? "#9c9c9c";
