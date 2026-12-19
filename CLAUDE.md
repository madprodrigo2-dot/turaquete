# Turaquete — Convenções do Projeto

## Segurança

Segredos vêm de `.env.local` (gitignoreado). NUNCA hardcodear nem imprimir valores.
Logar só existência (`true`/`false`), nunca conteúdo. Isso vale para CRON_SECRET,
GECKOAPI_KEY e ANTHROPIC_API_KEY sem exceção.

## Versionamento

Incrementar `package.json` versão (`0.4.X`) em todo commit que vai para produção.
O Vercel não tem git history completo — o número de versão é a única forma de
rastrear builds no dashboard.

## Workflow git

Após `git push`, não mencionar deploy. O Vercel auto-deploya a cada push no `main`.

---

## Links de afiliado do Mercado Livre — REGRA CRÍTICA

Desde 2026-12-18 (aviso do programa ML Afiliados): **só valem links gerados nas ferramentas oficiais do ML**
(afiliados.mercadolivre.com.br > Ferramentas > Gerador de link). É proibido montar ou editar link (ex.: colar
`?matt_word=turaquete&matt_tool=94105833` numa URL) e proibido gerar links por método automatizado (script, API, robô).

- `rackets.affiliate_url`: **só** o link curto do Gerador oficial (`mercadolivre.com/sec/...`, `mercadolivre.com.br/social/...`,
  `meli.la/...`). Quem gera é o Rodrigo, à mão. O código e o Claude nunca montam, editam nem geram esse link.
  Validação em `lib/ml-afiliado.ts` (admin e `scripts/importar-links-oficiais.ts` recusam qualquer outra coisa).
- `rackets.ml_url`: URL limpa do anúncio (sem `matt_*`). É a que o sync de preços (GeckoAPI) e o casamento com
  achadinhos usam (`ml_url ?? affiliate_url`).
- Busca de respaldo (`lib/ml-search.ts`) vai ao ML **sem** tag.
- Achadinhos são **fixos** desde 2026-12-18 (`achadinhos.fixo`, ordem `fixo_rank`; `lib/achadinhos-fixos.ts`): a vitrine mostra só
  a lista escolhida à mão, sem ranking automático. `achadinhos.link_oficial` = link do Gerador oficial (mesma regra do
  `affiliate_url`); `/ir/achadinho` usa esse link só em clique humano, senão o anúncio limpo sem tag. Carga/troca da lista:
  `npx tsx scripts/importar-links-achadinhos.ts tmp/achadinhos-estaticos-30.csv` (dry-run) e `--apply`; o CSV define o
  conjunto inteiro (quem não está nele deixa de ser fixo). O cron `/api/cron/achadinhos` só refresca preço/disponibilidade
  dos fixos (GeckoAPI pdp, 1x/dia por item, ~30 créditos/dia) e manda Telegram **só em alerta** (falha, fixo indisponível).
- Botões de compra vão **direto** ao destino desde 2026-12-19 (`components/BuyLink.tsx` + `lib/compra.ts`, sem `/ir/` no href):
  o HTML sai com o anúncio limpo (sem tag) e o href só vira o link oficial (meli.la) com interação humana real (hover, foco,
  toque, clique confiável). O clique é registrado por beacon em `/api/click` (`lib/cliques.ts`: link_clicks / achadinho_clicks,
  Telegram, GA4). `/ir/[slug]` e `/ir/achadinho` seguem vivos para URLs antigas (mesma lógica, bloqueados no robots.txt).
- Robô ou clique sem sinal humano **nunca** vai ao link de afiliado (regra do ML: tráfego não orgânico): vai ao anúncio limpo
  (`ml_url`) ou à ficha. Raquete sem link oficial não é recomendada (`recomendavel` em `lib/recommend.ts`).
- Preço só aparece se o sync o confirmou nos últimos 10 dias, sem falha, com a raquete ativa e em linha (`lib/preco.ts`,
  aplicado em `normalizeRacket`); senão "Ver preço no Mercado Livre". Botões dizem "Ver no Mercado Livre" + "Link de afiliado".
- Carga em lote dos links oficiais: Rodrigo preenche a coluna `link_oficial` do CSV gerado e roda
  `npx tsx scripts/importar-links-oficiais.ts <csv>` (dry-run) e depois com `--apply`.

---

## Fluxo de alta de raquete nova

### Input do usuário
- Link da ficha do fabricante (e specs adicionais se o link não bastar)
- URL do anúncio no ML (vai para `ml_url`, sem nenhum `matt_*`)
- Link de afiliado gerado pelo **próprio Rodrigo** no Gerador de link oficial do ML (vai para `affiliate_url`). Ver regra abaixo

### Extração de specs — REGRA CRÍTICA

Ler a página e extrair os campos abaixo. **Copiar só o que a ficha informa.**
Se um campo não está na ficha, deixar `null` — nunca preencher por dedução.
Princípio: *código calcula, modelo narra, modelo nunca gera dado*.

| Campo DB | Origem |
|----------|--------|
| `name` | nome completo da raquete |
| `brand_id` | lookup em `brands` pelo nome da marca |
| `model_year` | ano de lançamento original (não edição/colorway) |
| `face_material` | material da face (ex: "Carbon 24K", "Kevlar") |
| `core` | núcleo (ex: "EVA Soft", "PP Soft") |
| `weight_g` | peso em gramas |
| `balance` | balance (valores: cabo / médio/cabo / médio / médio/cabeça / cabeça) |
| `specs_extra.espessura_mm` | espessura do núcleo em mm |
| `specs_extra.furos` | número de furos |
| `specs_extra.superficie` | textura da face (ex: "áspera", "lisa") |
| `specs_extra.tecnologias` | array de `{nome: string, tipo: string}` — ver tipos em BlocoA |
| `specs_extra.atleta` | ver regra de extração de atleta abaixo |

**Nota sobre balance:** `balance = null` é seguro — o motor calcula normalmente.
O único efeito de balance é `power +1` para balanço de cabeça pesada. Se a ficha
indica explicitamente balanço de cabeça, informar para não perder esse ponto.

**Ficha incompleta:** extrair o que houver e avisar explicitamente os campos
ausentes antes de prosseguir. Exemplo: *"Não encontrei na ficha: balance, furos —
confirma null ou informa a mão?"*. Nunca cadastrar em silêncio com dados faltando.

### Derivados automáticos — nunca pedir ao usuário

**`slug`:** kebab-case do `name` (ex: `mormaii-vitoria-marchezini-iii`).

**`nome_base`:** `name` sem o ano e sem o atleta (ver regra de atleta abaixo).
Formatos de ano reconhecidos: `2025`, `2026`, `25/26`, `26/27`, `2025/26`, `2026/27`.
Se o ano tiver formato incomum que não case com esses padrões (ex: `25-26`, `'26`),
avisar: *"Ano em formato incomum no nome — revisa nome_base à mão antes de salvar."*
Nunca deixar um `nome_base` com resíduo de ano passar em silêncio.

**`atleta`:** verificar primeiro no próprio nome do produto — muitas raquetes BR são
assinadas e o atleta aparece no nome, não num campo separado da ficha:
- Após traço: `"Heroe's Aura 2026 - Danny Cirella"` → atleta = `"Danny Cirella"`
- Como parte do nome: `"Mormaii Vitória Marchezini III"`, `"NOX NG17 2026 - Nicolas Gianotti"`

Quando o atleta é extraído do nome, também removê-lo do `nome_base` (ex:
`nome_base = "Heroe's Aura"`, não `"Heroe's Aura - Danny Cirella"`).
Só usar um campo separado da ficha se o atleta não aparecer no nome.
Se não identificar atleta em nenhuma das duas fontes, deixar `null`.

**Scores do motor** (`power`, `control`, `comfort`, `maneuverability`, `stability`,
`spin`, `forgiveness`, `elbow_friendly`): calculados por `calcularMotor()` via seed.

### INSERT + seed — parte do mesmo turno, nunca separável

```sql
INSERT INTO rackets (
  name, slug, nome_base, brand_id, model_year,
  face_material, core, weight_g, balance,
  specs_extra, ml_url, affiliate_url, source_url,
  publicada, is_active
) VALUES (...) RETURNING id;
```

Imediatamente após, rodar:

```bash
npx tsx scripts/seed-insights.ts <id>
```

**Raquete sem `racket_insights` é bug.** O seed deve rodar no mesmo turno do
INSERT, nunca depois.

**Raquete sem specs técnicos (anúncio/pré-venda, sem material/núcleo/formato/balance):** o seed
e `motor:recalc` NÃO calculam o motor (ele devolveria o perfil plano 5/5/5, dado inventado): a row
de `racket_insights` fica com os 7 scores em `null`, a ficha esconde "Como ela joga" e o chat não a
recomenda por perfil (só aparece em busca por nome/atleta, no fim). O mesmo vale ao salvar o Bloco A
no admin. Quando houver specs, rodar o seed/recalc ou salvar o Bloco A para calcular os scores.

### Preço

Não preencher `price` à mão. O cron busca o valor do `ml_url` (MLB) no
próximo ciclo (fallback: `affiliate_url` de linhas antigas). Se o usuário quiser um preço inicial, ele informa.

### Textos editoriais — rascunho AI automático

Após o seed, gerar e salvar em `racket_insights`:

**`summary`** (~120 palavras): PT-BR. Voz de especialista em beach tennis — warm
mas técnica, não é marketing puro. Foco no que cada spec significa para o jogo:
como a face afeta potência/controle, como o núcleo afeta conforto e timing, para
que perfil de jogador o conjunto faz sentido. Nunca travessão (—). Nunca "pala"
(isso é padel) — sempre "raquete". Honesto: mencionar limitações se existirem.

**`perfil_resumo`** (1–2 frases): posicionamento direto. Diz para quem é a raquete
e por que, sem jargão de marketing.

Salvar ambos com `ai_drafted = true`. **Nunca setar `publicada = true`** — o
usuário revisa e publica no admin.

### Imagem

Usar `/image-fix` para processar: fundo transparente, canvas 800×1020, WebP 90.
Salvar como `{slug}.webp` em `public/raquetes/`.
Atualizar `image_url = '/raquetes/{slug}.webp'` na tabela `rackets`.

### O que fica com o usuário — nunca automático

- Revisar specs extraídas em `/admin/rackets/{slug}` (BlocoA)
- Editar/aprovar textos rascunhados (BlocoC)
- `publicada = true`: sempre decisão do usuário

### Depois de publicada: pedir indexação no Google Search Console

Etapa final do processo de alta. Só roda **depois** que a raquete estiver publicada
(`publicada = true`) e a ficha responder 200 em produção; não pedir indexação de
raquete não publicada (a URL dá 404).

- **O que pedir:** a URL da raquete (`https://www.turaquete.com.br/raquetes/{slug}`) e,
  se a marca for nova no catálogo, também a página da marca
  (`https://www.turaquete.com.br/marcas/{slug-da-marca}`).
- **Como:** Claude in Chrome, na propriedade de domínio `turaquete.com.br`, com a conta
  **madp.rodrigo2@gmail.com**. A conta padrão do Chrome (`rodrigo.madp@gmail.com`) NÃO
  tem acesso à propriedade. Trocar pelo seletor de contas do Google; ele abre o Search
  Console em `https://search.google.com/u/2/search-console?resource_id=sc-domain%3Aturaquete.com.br`
  (`/u/2/` = essa conta).
- **Passo a passo:** barra "Inspeção de URLs" no topo → colar a URL completa → Enter →
  esperar o resultado (~8 s) → **Solicitar indexação** → esperar o diálogo "Se ha
  solicitado la indexación" (até ~20 s) → fechar. Repetir por URL. O botão só aparece
  na inspeção da URL ao vivo; use `get_page_text`/screenshot para confirmar a mensagem.
- **Se a conta não tiver acesso** (tela de boas-vindas, "no puedes acceder a esta
  propiedad"): **avisar o usuário e parar.** Não adicionar nem verificar propriedade, não
  tentar outra conta por conta própria.
- **Reportar** o resultado URL por URL (solicitada / falhou). O pedido só coloca a URL na
  fila de rastreio; não garante indexação nem prazo.
- Fechar as abas que o Claude abriu ao terminar.

---

## Scripts de manutenção

| Comando | Quando usar |
|---------|-------------|
| `npx tsx scripts/seed-insights.ts <id>` | Alta de raquete nova — obrigatório no mesmo turno do INSERT |
| `npx tsx scripts/importar-links-oficiais.ts <csv> [--apply]` | Carrega em `affiliate_url` os links do Gerador oficial do ML que o Rodrigo colou na coluna `link_oficial` do CSV. Default dry-run; valida que é link oficial e (se possível) que leva ao mesmo anúncio do `ml_url` |
| `npm run motor:recalc` | Recalcular scores de todas as raquetes publicadas após mudança de specs |
| `npx tsx scripts/revalidate.ts <slug...>` (ou `--todas`, `--marcas`, `--catalogo`) | **Depois de editar dados direto no banco** (textos, notas, preço): força a atualização das páginas em produção (ISR de 1h + cache do catálogo). Sem isto a ficha antiga pode aparecer por até 1h. Imprime só contagens |
| `npx tsx scripts/check-nivel-textos.ts [slug]` | Após alta de raquete ou editar `summary`/`perfil_resumo`: acusa texto que recomenda um nível que o motor marca como "fora" (só lê; sai com 1 se achar) |
| `npx tsx scripts/achadinhos-reviews-sync.ts [limite=5]` | Atualiza à mão as opiniões do ML dos achadinhos (o cron já faz, máx. 40/corrida, refresco de 15 dias). 1 crédito GeckoAPI por anúncio; imprime só contagens |
| `npx tsx scripts/check-textos-notas.ts [slug] [--min=2] [--json=arq]` | Após alta de raquete ou editar textos: compara afirmações de `summary`/`perfil_resumo` (superlativos, "alto/baixo", "raquete de X", números) com as 7 notas reais do motor. Heurístico (há falsos positivos): serve para priorizar revisão humana; só lê |

---

## Dependências do plano Vercel (Pro vs Hobby)

O projeto está no **Vercel Pro**. Esta seção lista o que depende (ou poderia depender) do plano, com o
valor equivalente do Hobby e como reverter. Os limites do Hobby abaixo são os conhecidos na data desta
nota (2026-11); **confirmar na documentação da Vercel antes de agir**, porque os planos mudam.

| Recurso | Onde | Depende do Pro? | Se voltar ao Hobby |
|---|---|---|---|
| `maxDuration = 800` (~13 min) | `app/api/cron/sync-precos/route.ts` | **Sim** (teto do Pro com Fluid Compute) | Hobby: 300 s. Usar `maxDuration = 300`, `BUDGET_MS = 200_000`, `CHUNK_SIZE = 25`. Já documentado no próprio arquivo |
| Crons (`vercel.json`: `daily-summary` 14:00 e `sync-precos` 09:00) | `vercel.json` | Não: 1 execução/dia por cron é compatível com o Hobby | **Não adicionar crons mais frequentes que 1x/dia** sem Pro. Se um dia precisar, avisar que no Hobby não é possível |
| ISR (`revalidate`) e revalidação sob demanda (`/api/admin/revalidate`, `scripts/revalidate.ts`) | páginas e API | Não | Nada a mudar |
| Vercel Analytics + Speed Insights | `components/VercelAnalytics.tsx`, `components/VercelSpeedInsights.tsx` | Parcial: existem no Hobby, com cota menor de pontos de dados; ao estourar a coleta pausa (o site não quebra) | Nada quebra. Para desligar: remover o componente do `app/layout.tsx` |
| Firewall (regras, rate limits, IP blocks) e Spend Management | painel da Vercel, não está no código | **Sim** (limites maiores no Pro) | Regras que excederem o limite do Hobby precisam ser removidas ou consolidadas. O rate limit **da aplicação** (`lib/rate-limit.ts`: chat, events, cliques) **não depende do plano** e continua funcionando |

Regra: ao criar algo que dependa do plano (`maxDuration`, frequência de cron, cotas, limites do Firewall),
deixar um comentário junto ao código com o valor do Hobby e este quadro atualizado.
