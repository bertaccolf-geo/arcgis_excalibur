# Excalibur Explorer – Segurança Pública

Demo interativa e **ilustrativa** das potencialidades do **ArcGIS Excalibur** aplicadas à Segurança Pública, preparada pela IMAGEM para a **CAPE / SESP-PR**.

> A demo **não substitui nem recria** o ArcGIS Excalibur. Ela demonstra os conceitos com o ArcGIS Maps SDK for JavaScript e leva o usuário ao Excalibur do portal do cliente pelo botão **“Abrir no ArcGIS Excalibur”**.

## 1. Objetivo e público

- **Objetivo:** mostrar, de forma visual e didática, o fluxo do Excalibur (**Pesquisar → Explorar → Registrar → Compartilhar**), o vídeo geoespacial e seis cenários de uso em Segurança Pública.
- **Público:** analistas, gestores e coordenadores, técnicos e não técnicos.
- **Dados:** apenas serviços públicos de exemplo e dados fictícios (LGPD e política de segurança da IMAGEM). Nenhuma imagem, vídeo ou informação real de operações, pessoas ou ocorrências.

## 2. Arquitetura

| Item | Escolha |
|---|---|
| Build | Vite 8 + JavaScript (ES modules), Node.js LTS (≥ 20) |
| Mapa | ArcGIS Maps SDK for JavaScript 5.2 (`@arcgis/core` + `@arcgis/map-components`) |
| UI | Calcite Design System 5.2 (`@esri/calcite-components`) |
| Gráficos | Chart.js 4 |
| Autenticação | OAuth 2.0 **authorization code + PKCE** (`OAuthInfo` + `IdentityManager`, `popup: false`), **somente Client ID** |
| Backend | **Nenhum**: sem servidor, proxy ou funções serverless |
| Hospedagem | Vercel (preview por PR, produção na `main`) |

```
src/
  config/      env.js (leitura do .env e serviços de demonstração), platform.js (macOS/iOS/Safari)
  auth/        auth.js (OAuth PKCE, sessão, expiração)
  map/         layers.js (imagens, observações, metadados), sync.js (mapas sincronizados), state.js
  modules/     pesquisar, explorar, registrar, video, cenarios, compartilhar
  components/  ui.js, onboarding.js, feedback.js, register-components.js
  data/        categorias, observações fictícias, textos dos cenários
  styles/      tokens.css (identidade IMAGEM nos tokens Calcite), app.css, theme.js
```

### Modo demonstração (sem `.env`)

| Recurso | Fonte pública |
|---|---|
| Imagem A (antes) | `sampleserver6.arcgisonline.com/.../Toronto/ImageServer` (IKONOS, dinâmica: aceita raster functions) |
| Imagem B (depois) | World Imagery (Esri), como camada de tiles |
| Observações | FeatureLayer client-side com 12 registros fictícios (pontos e áreas), editável só na sessão |
| Vídeo | Card explicativo “painel de vídeo + painel de mapa” e link para o tutorial Learn ArcGIS |

Cada variável do Enterprise tem fallback próprio: se uma camada configurada falhar (permissão, CORS ou URL), a demo avisa com `calcite-alert` e usa a camada de demonstração equivalente.

### Vídeo terrestre 360° georreferenciado (MP4 + GPX)

Além do VideoLayer do Video Server, o módulo **4. Vídeo** reproduz vídeos de **mapeamento terrestre** (câmera 360° em veículo) sincronizados por uma trilha **GPX**, sem servidor de vídeo:

- Visualizador 360° em WebGL (arraste, roda do mouse, setas do teclado), ou quadro plano.
- No mapa: trajetória, trecho percorrido, posição do sensor e **cone de visão** (rumo do veículo + direção para onde o usuário olha).
- Clique na trajetória para ir ao instante correspondente; opção “Seguir o sensor”.
- **Anotar no vídeo → mapa**: clique num ponto do vídeo e a posição é calculada e desenhada no mapa. A direção do clique (azimute + elevação), a posição e o rumo do GPX e a altura da câmera (`VITE_GEOVIDEO_CAMERA_HEIGHT`, padrão 2,5 m) dão a interseção com o solo, assumindo terreno plano. Clique na **base** do objeto, no chão. Acima do horizonte ou a mais de 60 m, a posição é marcada como *estimada*. A anotação vai para a camada Observações com `fonte_imagem` = vídeo + instante e `data_imagem` = horário GPX.
- **Mapa → vídeo**: observações a até 80 m do veículo aparecem ancoradas dentro do 360°, na cor da categoria e com a distância, e acompanham o giro da câmera e o deslocamento.
- **Registrar na posição do veículo**: observação no ponto do GPX naquele instante.
- Precisão: depende do GPS (tipicamente 3–5 m em smartphone), do relevo e da altura da câmera informada. Serve para triagem e localização aproximada, não para medição cadastral.
- Funciona em qualquer navegador moderno (inclusive Safari), com ou sem login.

Configuração: `VITE_GEOVIDEO_URL`, `VITE_GEOVIDEO_TRACK_URL` (ver `.env.example`). Para desenvolvimento local, `MEDIA_DIR` aponta a(s) pasta(s) com as mídias (várias separadas por `;`), que o Vite serve em `/media/` (com HTTP Range). Os arquivos **não** vão para o Git nem para o build.

### Imagens e outras mídias georreferenciadas

O mesmo painel trabalha com uma **lista de mídias** (seletor “Mídia exibida”):

- **Imagem configurada** (`VITE_GEOIMAGE_*`): foto 360° equiretangular (ex.: drone) ou foto comum, com posição fixa da câmera. A posição vem, nesta ordem, de: ajuste salvo no navegador → `VITE_GEOIMAGE_LAT/LON/HEADING` → GPS do EXIF/XMP (drones DJI, câmeras 360° com GPano).
- **Adicionar mídia (vídeo, imagem, GPX)…**: abre arquivos do computador **só no navegador** (URL de objeto; nada é enviado a servidor). Selecione um vídeo junto com um `.gpx` para sincronizar a trilha; ou adicione o GPX depois, com o vídeo selecionado. 360° é detectado pela proporção 2:1.
- **Sem GPS**: “Posicionar no mapa” (clique no local da câmera) e “Alinhar rumo pelo mapa” (centralize na vista um elemento reconhecível e clique nele no mapa), ou ajuste o rumo no controle deslizante. Posição, rumo e altura ficam salvos no navegador (localStorage) por nome de arquivo.
- **Altura da câmera** editável por mídia (veículo ≈ 2,5 m; drone = altura de voo). As distâncias de anotação, o cone e o raio das observações exibidas acompanham a altura. Em drone, o erro de altura e de rumo cresce com a distância: prefira pontos próximos ao nadir.
- Anotação, sobreposição das observações e “Registrar na posição da câmera” funcionam igual ao vídeo; em imagens, `fonte_imagem` = nome do arquivo e `data_imagem` = data do EXIF/`VITE_GEOIMAGE_DATE` (ou vazio).

**Preparação do vídeo** (8K H.264 trava a reprodução no navegador): gere uma versão 4K com o índice no início do arquivo, por exemplo:

```bash
ffmpeg -i LOGRA_00117_360.mp4 -vf scale=3840:1920 -c:v libx264 -preset slow -crf 23 -maxrate 20M -bufsize 40M -g 30 -pix_fmt yuv420p -movflags +faststart -an LOGRA_00117_360_4k.mp4
```

Em produção, hospede o MP4 em HTTPS com **CORS** liberado para o domínio da demo e suporte a **Range** (ex.: Azure Blob/S3/CDN). O GitHub recusa arquivos > 100 MB. Antes de publicar vídeos reais de via pública, aplique **desfoque de rostos e placas** (LGPD).

## 3. Como rodar localmente

```bash
npm install
cp .env.example .env.local   # opcional: sem ele, roda em modo demonstração
npm run dev                  # http://localhost:5173
npm run build && npm run preview   # teste do build de produção
```

## 4. Registrar o app no ArcGIS Enterprise (Client ID e Redirect URIs)

1. No portal: **Conteúdo → Novo item → Aplicativo → Outro aplicativo** (ou “Developer credentials → OAuth 2.0”, conforme a versão).
2. Título: “Excalibur Explorer – Segurança Pública”. Salve e abra **Configurações → Registro do aplicativo → Atualizar**.
3. **Tipo de aplicativo:** *Browser*. Copie apenas o **Client ID** (App ID) para `VITE_ARCGIS_CLIENT_ID`. **Nunca** use o Client Secret no frontend.
4. **Redirect URIs** (o retorno do login volta para a raiz da SPA):
   - `http://localhost:5173`
   - `https://<projeto>.vercel.app` (produção)
   - `https://<projeto>-homolog.vercel.app` ou o domínio fixo de homologação
   - Previews da Vercel: se o seu portal aceitar curinga, registre `https://*.vercel.app`. **Valide na sua versão do Enterprise.** Se não aceitar, use um domínio fixo de preview (alias de branch) e registre-o.
5. Compartilhe as camadas (Imagens A/B, Observações e Vídeo) com o grupo dos usuários da demo. A camada Observações precisa permitir **criação** de feições.
6. Em **Organização → Configurações → Segurança → Domínios permitidos (CORS)**, inclua `http://localhost:5173` e os domínios da Vercel, se a lista estiver restrita.

## 5. Publicar na Vercel

1. Suba o repositório no GitHub (o `.gitignore` já ignora `.env*`, exceto `.env.example`).
2. Na Vercel: **Add New → Project → Import** do repositório. Framework *Vite* (detectado), build `npm run build`, saída `dist`. O `vercel.json` já traz o rewrite de SPA e cabeçalhos de segurança.
3. **Settings → Environment Variables**: cadastre as variáveis `VITE_*` **por ambiente**:

| Ambiente Vercel | Uso sugerido | Variáveis |
|---|---|---|
| Development (`vercel dev` / `vercel env pull`) | **dev** | portal de desenvolvimento, Client ID de dev, camadas de teste |
| Preview (cada PR/branch) | **homolog** | portal/camadas de homologação; Client ID com Redirect URI do preview |
| Production (`main`) | **prod** | portal oficial, camadas governadas, `VITE_EXCALIBUR_URL` oficial |

4. Variáveis `VITE_*` são lidas no **build**: após alterá-las, faça **Redeploy**.
5. Abra um PR, teste o **preview** e faça o merge na `main` para publicar a produção.

### Supabase (opcional)

Execute `supabase/feedback_demo.sql` no projeto Supabase (cria a tabela `feedback_demo` com RLS e apenas INSERT para `anon`). Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (**anon key**, nunca a `service_role`). Sem essas variáveis, o formulário de feedback não aparece.

## 6. Roteiro de apresentação (10 minutos)

| Tempo | Módulo | O que mostrar |
|---|---|---|
| 0:00–1:00 | Abertura | Tela inicial: “Entrar com ArcGIS” × “Modo demonstração”. Onboarding com o fluxo em 4 passos. Chip de modo no cabeçalho. |
| 1:00–2:30 | **1. Pesquisar** | Metadados lidos do serviço (data, sensor, resolução). Desenhar retângulo de interesse, filtrar por data e **Adicionar ao projeto**. |
| 2:30–4:30 | **2. Explorar** | **Cortina** (antes × depois), **Lado a lado** sincronizado e **Oscilação** (1,5 s, com pausa). Ajustes de brilho/contraste e preset **Falsa cor** com **DRA** e gama na Imagem A. |
| 4:30–6:30 | **3. Registrar** | Medir uma rota (distância) e um perímetro (área). Criar uma observação “Via bloqueada” e mostrar a **rastreabilidade**: fonte_imagem e data_imagem preenchidas pela imagem ativa (em modo cortina, depende do lado em que foi desenhada). Contador por categoria. |
| 6:30–7:30 | **4. Vídeo** | Com Video Server: player sincronizado (sensor, trajetória, campo de visão). Sem ele: esquema explicativo e tutorial. |
| 7:30–9:00 | **5. Cenários** | “Ver no mapa” em **Desastres e emergências** (filtro de vias bloqueadas e pontos de resgate) e **Faixa de fronteira** (cortina). Destaque do selo “Cenário ilustrativo”. |
| 9:00–10:00 | **6. Compartilhar** | Indicadores por categoria e por data, **Exportar vista (PNG)**, **Relatório imprimível** e **Abrir no ArcGIS Excalibur**. Links “Saiba mais”. |

## 7. Limitações conhecidas

- **Vídeo geoespacial** exige **ArcGIS Video Server** com um VideoLayer publicado. O VideoLayer **não é suportado em macOS, iOS/iPadOS nem Safari**. Nesses ambientes, a demo detecta e mostra um aviso com o esquema explicativo.
- A demo **não substitui o ArcGIS Excalibur**: não há projetos, mosaicos, catálogo completo, exploração multi-imagem nem fluxos colaborativos do produto.
- Gama, DRA e presets usam **raster functions no servidor** e só funcionam em **ImageryLayer dinâmica** (ImageServer). Em camadas de tiles (ex.: World Imagery, ImageryTileLayer) só há brilho e contraste.
- A data da imagem vem de `timeInfo`, de um campo de aquisição do catálogo ou do ano citado no serviço. No modo demonstração, a data da Imagem B (World Imagery, mosaico multitemporal) é **nominal e ilustrativa**.
- No modo demonstração, as observações criadas ficam apenas na memória da sessão.
- `calcite-modal` foi removido no Calcite 5: o onboarding usa `calcite-dialog` (substituto oficial).
- O bundle do `@arcgis/core` é grande (cerca de 1,8 MB gzip no chunk principal). O SDK divide os módulos internos sob demanda.

## 8. Checklist de validação antes do deploy

- [ ] **Login e logout:** “Entrar com ArcGIS” redireciona ao portal e volta logado (nome no cabeçalho, chip “Conectado ao Enterprise”). “Sair” encerra a sessão e volta à tela inicial.
- [ ] **Expiração de sessão:** aviso 5 min antes e alerta ao expirar, com “Entrar novamente”.
- [ ] **Redirect URI:** `localhost:5173`, produção e preview cadastrados no item do aplicativo. Sem erro `invalid_redirect_uri`.
- [ ] **CORS e HTTPS:** portal e serviços em HTTPS, com domínios da Vercel permitidos. Sem erros de CORS no console (F12 → Network).
- [ ] **Modo demonstração sem `.env`:** `npm run build` sem variáveis, e a demo carrega com imagens públicas e observações fictícias.
- [ ] **Permissões das camadas:** usuário de teste enxerga A, B, Observações e Vídeo e consegue **criar** observações. Uma falha mostra um aviso e usa o fallback.
- [ ] **Campos da camada Observações:** categoria, descricao, prioridade, fonte_imagem, data_imagem (date), analista, criado_em (date).
- [ ] **Nenhum segredo no código:** só `VITE_*` públicas, sem Client Secret, tokens ou API keys. Conferir com `git grep -i -E "secret|token=|apikey"`.
- [ ] **Responsividade:** desktop (≥ 1280 px), tablet e celular (≈ 390 px): painel em overlay e ações só com ícone.
- [ ] **Acessibilidade:** navegação por teclado (Tab/Shift+Tab, Esc fecha diálogo e cancela desenho), foco visível, contraste nos temas escuro e claro, tabela alternativa aos gráficos.
- [ ] **Vídeo:** testar no Chrome/Edge (Windows) e confirmar o aviso no Safari/macOS.
- [ ] **Vídeo 360° (GPX):** vídeo em 4K com `faststart`, URL HTTPS com CORS e Range, trajetória coincidente com a via na imagem. Rostos e placas desfocados.
- [ ] **Imagem 360°:** `VITE_GEOIMAGE_LAT/LON/HEADING` preenchidos (ajuste salvo no navegador não vale para outros computadores), altura de voo correta e anotação de teste caindo no lugar certo.
- [ ] **Teste no preview da Vercel:** repetir login, Explorar, Registrar e Compartilhar no link do PR antes do merge.

## 9. Segurança, acessibilidade e performance (revisão)

- **Segurança:** apenas Client ID (PKCE). Sem backend, proxy, segredos ou tokens fixos. Textos de usuário são escapados no relatório HTML. O Supabase recebe só feedback (RLS com INSERT). O `vercel.json` adiciona `nosniff`, `Referrer-Policy`, `X-Frame-Options` e `Permissions-Policy`.
- **Acessibilidade:** componentes Calcite com rótulos ARIA, link “Pular para o mapa”, `aria-live` nos status, alternativa de teclado ao desenho de área (“Usar extensão atual”), tabela para os gráficos e paleta categórica validada para daltonismo. No tema claro, o destaque passa ao azul `#0072BB` por contraste.
- **Performance:** importação seletiva de componentes, Supabase carregado sob demanda, `animation: false` nos gráficos e cache imutável de `/assets` na Vercel.
