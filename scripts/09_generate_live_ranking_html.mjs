import { historyFile, integrate } from "./lib/season_history.mjs";
import { existsSync } from "node:fs";
import { completeRadar } from "./lib/season_radar.mjs";
import { readFileSync } from "node:fs";
import { packDetails, unpackDetails, packRanking, unpackRanking } from "./lib/ranking_payload.mjs";
import { createHash } from "node:crypto";
import { buildWeekJourneys } from "./lib/week_journeys.mjs";
﻿import fs from "fs/promises";
import "dotenv/config";
import path from "path";
import { parseRankingCsv } from "./lib/ranking_csv.mjs";
import { fileURLToPath } from "url";
import {
  buildEventKey,
  classifyEventCompletion,
} from "./lib/week_completion.mjs";
import {
  PUBLIC_RANK_LIMIT_PER_GENDER,
  RADAR_LIMIT_PER_GENDER,
} from "./lib/ranking_limits.mjs";

function readArg(name, fallback = "") {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) || fallback;
}

const LIVE_RANKING_FILE = path.resolve(
  // Other views (official rank, generation and country) need the full tracked set.
  // Apply the public cutoff per view, not by truncating the input to live Top 1000.
  "data/clean/live_ranking_with_drops.csv"
);

const WEEK_TOURNAMENTS_FILE = path.resolve("data/clean/week_tournaments.csv");
const WEEK_PLAYER_RESULTS_FILE = path.resolve(
  "data/clean/week_player_results.csv"
);
const WEEK_MATCHES_FILE = path.resolve("data/clean/week_matches.csv");
const WEEK_LIVE_LEDGER_ROWS_FILE = path.resolve(
  "data/clean/week_live_ledger_rows.csv"
);
const DROPPED_POINTS_FILE = path.resolve("data/clean/live_dropped_points.csv");
const LIVE_COMBINED_LEDGER_FILE = path.resolve(
  "data/clean/live_combined_ledger_with_drops.csv"
);

const OUT_DIR_EXPORTS = path.resolve(readArg("output-dir", "data/exports"));

const HTML_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "live_ranking.html");
const INDEX_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "index.html");
const CNAME_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "CNAME");
const FAVICON_SOURCE_FILE = path.resolve("assets/favicon.png");
const FAVICON_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "favicon.png");
const ROBOTS_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "robots.txt");
const SITEMAP_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "sitemap.xml");
const NOT_FOUND_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "404.html");
const ADS_TXT_OUTPUT_FILE = path.join(OUT_DIR_EXPORTS, "ads.txt");
const PLAYER_DETAILS_CHUNK_SIZE = 10;
const PLAYER_DETAILS_FILE_PREFIX = "player-details-";
const CUSTOM_DOMAIN = "www.juniorsliveranking.com.br";
const SITE_URL = `https://${CUSTOM_DOMAIN}`;
const ADSENSE_CLIENT_ID = "ca-pub-5423465092890611";
const ADSENSE_SCRIPT_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`;
const GOOGLE_ANALYTICS_ID =
  process.env.GOOGLE_ANALYTICS_ID || process.env.GA_MEASUREMENT_ID || "";
const GOOGLE_ANALYTICS_SCRIPT_URL = GOOGLE_ANALYTICS_ID
  ? `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GOOGLE_ANALYTICS_ID)}`
  : "";
const COOKIE_CONSENT_STORAGE_KEY = "jlr-cookie-consent-v1";

function buildCookieConsentStyles() {
  return `
    .cookie-preferences-trigger {
      appearance: none;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--green);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }

    .cookie-consent-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(12, 22, 30, 0.34);
      opacity: 0;
      pointer-events: none;
      transition: opacity 180ms ease;
      z-index: 90;
    }

    .cookie-consent-backdrop.visible {
      opacity: 1;
      pointer-events: auto;
    }

    .cookie-consent-banner,
    .cookie-consent-panel {
      position: fixed;
      border: 1px solid var(--border);
      background: var(--panel-solid, #ffffff);
      box-shadow: var(--shadow, 0 18px 50px rgba(26, 45, 57, 0.18));
      color: var(--text);
      z-index: 91;
    }

    .cookie-consent-banner {
      right: 18px;
      bottom: 18px;
      width: min(420px, calc(100% - 24px));
      transform: translateY(18px);
      opacity: 0;
      pointer-events: none;
      border-radius: 16px;
      transition: opacity 160ms ease, transform 160ms ease;
    }

    .cookie-consent-banner.visible {
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }

    .cookie-consent-panel {
      left: 50%;
      width: min(560px, calc(100% - 28px));
      top: 50%;
      transform: translate(-50%, -50%) scale(0.98);
      opacity: 0;
      pointer-events: none;
      border-radius: 20px;
      transition: opacity 180ms ease, transform 180ms ease;
    }

    .cookie-consent-panel.visible {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
      pointer-events: auto;
    }

    .cookie-consent-content {
      padding: 18px 20px;
    }

    .cookie-consent-title {
      margin: 0 0 6px;
      font-size: 16px;
      line-height: 1.2;
      color: var(--text);
    }

    .cookie-consent-text {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.5;
    }

    .cookie-consent-text + .cookie-consent-text {
      margin-top: 8px;
    }

    .cookie-consent-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }

    .cookie-consent-button {
      appearance: none;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--text);
      padding: 8px 14px;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }

    .cookie-consent-button.primary {
      border-color: transparent;
      background: var(--green);
      color: #ffffff;
    }

    .cookie-consent-button.soft {
      background: var(--panel-soft, rgba(247, 250, 249, 0.95));
    }

    .cookie-consent-choices {
      display: grid;
      gap: 12px;
      margin-top: 16px;
    }

    .cookie-choice {
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 15px;
      background: var(--panel-soft, rgba(247, 250, 249, 0.95));
    }

    .cookie-choice-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      margin-bottom: 6px;
    }

    .cookie-choice-title {
      margin: 0;
      font-size: 15px;
      line-height: 1.3;
      color: var(--text);
    }

    .cookie-choice-description {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.55;
    }

    .cookie-toggle {
      position: relative;
      width: 48px;
      height: 28px;
      flex: 0 0 auto;
    }

    .cookie-toggle input {
      position: absolute;
      inset: 0;
      opacity: 0;
      pointer-events: none;
    }

    .cookie-toggle-track {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: #c9d7d3;
      transition: background 180ms ease;
    }

    .cookie-toggle-track::after {
      content: "";
      position: absolute;
      top: 3px;
      left: 3px;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 2px 6px rgba(20, 36, 50, 0.16);
      transition: transform 180ms ease;
    }

    .cookie-toggle input:checked + .cookie-toggle-track {
      background: var(--green);
    }

    .cookie-toggle input:checked + .cookie-toggle-track::after {
      transform: translateX(20px);
    }

    .cookie-toggle input:disabled + .cookie-toggle-track {
      background: #9ab7b0;
      cursor: not-allowed;
    }

    @media (max-width: 640px) {
      .cookie-consent-banner {
        right: 12px;
        bottom: 12px;
        width: calc(100% - 24px);
      }

      .cookie-consent-content {
        padding: 16px;
      }

      .cookie-consent-actions {
        flex-direction: column;
      }

      .cookie-consent-button {
        width: 100%;
      }
    }`;
}

function buildCookieConsentMarkup() {
  return `
    <div class="cookie-consent-backdrop" id="cookieConsentBackdrop" hidden></div>

    <section class="cookie-consent-banner" id="cookieConsentBanner" aria-label="Consentimento de cookies" hidden>
      <div class="cookie-consent-content">
        <h2 class="cookie-consent-title">Cookies e publicidade</h2>
        <p class="cookie-consent-text">Usamos cookies para preferências do site e, com sua permissão, para medir audiência e ativar anúncios do Google.</p>
        <p class="cookie-consent-text">A escolha pode ser alterada depois em <a href="privacidade.html">Privacidade</a> ou no rodapé.</p>
        <div class="cookie-consent-actions">
          <button class="cookie-consent-button primary" type="button" id="cookieConsentAccept">Aceitar anúncios</button>
          <button class="cookie-consent-button soft" type="button" id="cookieConsentReject">Sem anúncios</button>
          <button class="cookie-consent-button" type="button" id="cookieConsentManage">Preferências</button>
        </div>
      </div>
    </section>

    <section class="cookie-consent-panel" id="cookieConsentPanel" aria-modal="true" aria-labelledby="cookieConsentPanelTitle" role="dialog" hidden>
      <div class="cookie-consent-content">
        <h2 class="cookie-consent-title" id="cookieConsentPanelTitle">Preferências de cookies</h2>
        <p class="cookie-consent-text">Os itens essenciais mantêm idioma, tema e funcionamento básico. Os itens de publicidade e medição habilitam o carregamento do Google Analytics e do Google AdSense, sujeito às regras e à disponibilidade da sua região.</p>
        <div class="cookie-consent-choices">
          <div class="cookie-choice">
            <div class="cookie-choice-header">
              <div>
                <h3 class="cookie-choice-title">Essenciais</h3>
                <p class="cookie-choice-description">Necessários para lembrar preferências locais do site e manter recursos básicos funcionando.</p>
              </div>
              <label class="cookie-toggle" aria-label="Cookies essenciais sempre ativos">
                <input type="checkbox" checked disabled />
                <span class="cookie-toggle-track"></span>
              </label>
            </div>
          </div>
          <div class="cookie-choice">
            <div class="cookie-choice-header">
              <div>
                <h3 class="cookie-choice-title">Medição e publicidade</h3>
                <p class="cookie-choice-description">Permite carregar o Google Analytics, o Google AdSense e seus recursos de medição, anúncios e proteção contra fraude.</p>
              </div>
              <label class="cookie-toggle" for="cookieAdsToggle">
                <input type="checkbox" id="cookieAdsToggle" />
                <span class="cookie-toggle-track"></span>
              </label>
            </div>
          </div>
        </div>
        <div class="cookie-consent-actions">
          <button class="cookie-consent-button primary" type="button" id="cookieConsentSave">Salvar preferências</button>
          <button class="cookie-consent-button soft" type="button" id="cookieConsentAcceptAll">Aceitar medição e anúncios</button>
          <button class="cookie-consent-button" type="button" id="cookieConsentClose">Fechar</button>
        </div>
      </div>
    </section>`;
}

function buildCookieConsentScript({ loadAdsense = false } = {}) {
  const adsenseLoader = loadAdsense
    ? `
    let adsenseLoaded = false;

    function loadAdsense() {
      if (adsenseLoaded) return;
      adsenseLoaded = true;

      const script = document.createElement("script");
      script.async = true;
      script.src = ${JSON.stringify(ADSENSE_SCRIPT_URL)};
      script.crossOrigin = "anonymous";
      document.head.appendChild(script);
    }`
    : `
    function loadAdsense() {
      return;
    }`;
  const googleAnalyticsLoader = GOOGLE_ANALYTICS_ID
    ? `
    let googleAnalyticsLoaded = false;

    function loadGoogleAnalytics() {
      if (googleAnalyticsLoaded) return;
      googleAnalyticsLoaded = true;

      const measurementId = ${JSON.stringify(GOOGLE_ANALYTICS_ID)};
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function gtag() {
        window.dataLayer.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", measurementId, { anonymize_ip: true });

      const script = document.createElement("script");
      script.async = true;
      script.src = ${JSON.stringify(GOOGLE_ANALYTICS_SCRIPT_URL)};
      document.head.appendChild(script);
    }`
    : `
    function loadGoogleAnalytics() {
      return;
    }`;

  return `
  <script>
    (() => {
      const storageKey = ${JSON.stringify(COOKIE_CONSENT_STORAGE_KEY)};
      const banner = document.getElementById("cookieConsentBanner");
      const panel = document.getElementById("cookieConsentPanel");
      const backdrop = document.getElementById("cookieConsentBackdrop");
      const adsToggle = document.getElementById("cookieAdsToggle");
      const openButtons = Array.from(document.querySelectorAll("[data-open-cookie-preferences]"));
      const acceptButton = document.getElementById("cookieConsentAccept");
      const rejectButton = document.getElementById("cookieConsentReject");
      const manageButton = document.getElementById("cookieConsentManage");
      const saveButton = document.getElementById("cookieConsentSave");
      const acceptAllButton = document.getElementById("cookieConsentAcceptAll");
      const closeButton = document.getElementById("cookieConsentClose");
      ${adsenseLoader}
      ${googleAnalyticsLoader}

      function readConsent() {
        try {
          const raw = localStorage.getItem(storageKey);
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed.ads !== "boolean") return null;
          return {
            essential: true,
            ads: parsed.ads,
            updatedAt: parsed.updatedAt || null,
          };
        } catch {
          return null;
        }
      }

      function writeConsent(consent) {
        const normalized = {
          essential: true,
          ads: Boolean(consent.ads),
          updatedAt: new Date().toISOString(),
        };
        localStorage.setItem(storageKey, JSON.stringify(normalized));
        applyConsent(normalized);
      }

      function showBanner() {
        if (!banner) return;
        banner.hidden = false;
        requestAnimationFrame(() => {
          banner.classList.add("visible");
        });
      }

      function hideBanner() {
        if (!banner) return;
        banner.classList.remove("visible");
        if (readConsent()) {
          setTimeout(() => {
            banner.hidden = true;
          }, 180);
        }
      }

      function openPanel() {
        if (!panel || !backdrop) return;
        const consent = readConsent();
        adsToggle.checked = Boolean(consent?.ads);
        panel.hidden = false;
        backdrop.hidden = false;
        requestAnimationFrame(() => {
          panel.classList.add("visible");
          backdrop.classList.add("visible");
        });
      }

      function closePanel() {
        if (!panel) return;
        panel.classList.remove("visible");
        setTimeout(() => {
          panel.hidden = true;
          if (!banner || banner.hidden) {
            backdrop.classList.remove("visible");
            backdrop.hidden = true;
          }
        }, 180);
      }

      function applyConsent(consent) {
        window.__jlrCookieConsent = consent;
        if (consent?.ads) {
          loadAdsense();
          loadGoogleAnalytics();
        }
        hideBanner();
        closePanel();
      }

      openButtons.forEach((button) => {
        button.addEventListener("click", openPanel);
      });

      acceptButton?.addEventListener("click", () => {
        writeConsent({ ads: true });
      });

      rejectButton?.addEventListener("click", () => {
        writeConsent({ ads: false });
      });

      manageButton?.addEventListener("click", openPanel);
      acceptAllButton?.addEventListener("click", () => {
        writeConsent({ ads: true });
      });

      saveButton?.addEventListener("click", () => {
        writeConsent({ ads: Boolean(adsToggle?.checked) });
      });

      closeButton?.addEventListener("click", closePanel);

      backdrop?.addEventListener("click", () => {
        if (panel && !panel.hidden) {
          closePanel();
        }
      });

      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && panel && !panel.hidden) {
          closePanel();
        }
      });

      const initialConsent = readConsent();
      if (initialConsent) {
        applyConsent(initialConsent);
      } else {
        showBanner();
      }
    })();
  </script>`;
}

const STATIC_PAGES = [
  {
    fileName: "sobre.html",
    title: "Sobre",
    description:
      "O Juniors Live Ranking acompanha o ranking juvenil internacional com dados públicos e atualização automatizada.",
    sections: [
      {
        heading: "Sobre o projeto",
        paragraphs: [
          "O Juniors Live Ranking é uma ferramenta independente para acompanhar projeções e ranking oficial do circuito juvenil internacional.",
          "A página reúne dados públicos, resultados semanais e cálculos próprios para transformar informações dispersas em uma leitura clara do cenário competitivo.",
          "Além de exibir a base oficial, o projeto identifica os torneios em andamento, acompanha rodadas concluídas, estima os pontos que entram e os resultados que deixam de contar e recalcula a ordem do ranking.",
        ],
      },
      {
        heading: "O valor editorial",
        paragraphs: [
          "Os dados não são apenas reproduzidos. Eles são normalizados, relacionados por atleta e torneio e apresentados com contexto: variação diante da lista oficial, situação na semana e cenários possíveis para a próxima rodada e para o título.",
          "A seleção dos torneios, as regras de cálculo e as exceções encontradas nos resultados são revisadas durante a operação semanal. Quando uma fonte publica uma correção, a projeção pode ser recalculada.",
          'A explicação completa e o guia de leitura estão reunidos na página <a href="metodologia.html">Como funciona</a>.',
        ],
      },
      {
        heading: "Para quem o site foi criado",
        paragraphs: [
          "O serviço foi pensado para atletas, famílias, treinadores, jornalistas e fãs que precisam entender rapidamente como os resultados da semana podem alterar o ranking juvenil.",
          "A consulta é gratuita, não exige cadastro e oferece filtros por categoria, país, geração e participação na semana.",
        ],
      },
      {
        heading: "Independência",
        paragraphs: [
          "Este site não é afiliado, endossado ou administrado pela ITF ou por qualquer entidade oficial de tênis.",
          "As informações são organizadas para consulta pública e podem sofrer ajustes conforme fontes oficiais sejam atualizadas.",
          "Para inscrições, elegibilidade, aceitação em torneios ou qualquer decisão oficial, confirme sempre os dados diretamente com a ITF e com a organização do evento.",
        ],
      },
    ],
  },
  {
    fileName: "contato.html",
    title: "Contato",
    description:
      "Entre em contato com o Juniors Live Ranking para avisos, correções e sugestões.",
    sections: [
      {
        heading: "Contato",
        paragraphs: [
          'E-mail: <a href="mailto:infotenisbr@gmail.com">infotenisbr@gmail.com</a>.',
          'Encontrou algum dado incorreto? <a href="https://x.com/messages/compose?recipient_id=1880677588231917568" target="_blank" rel="noopener">Envie uma mensagem direta no X para @InfoTenisBrasil</a>.',
          "Ao enviar uma correção, inclua o nome do atleta, categoria, torneio e link público da fonte quando possível.",
        ],
      },
    ],
  },
  {
    fileName: "privacidade.html",
    title: "Política de Privacidade",
    description:
      "Como o Juniors Live Ranking trata dados públicos, identificadores técnicos, cookies e publicidade.",
    sections: [
      {
        heading: "Conteúdo esportivo e dados fornecidos pelo usuário",
        paragraphs: [
          "O site exibe informações esportivas públicas sobre atletas, rankings, torneios e pontuações.",
          "Não há cadastro, área logada, comentários ou formulário de perfil. O contato por e-mail ou rede social é voluntário e os dados enviados são usados apenas para responder à mensagem ou conferir uma correção.",
        ],
      },
      {
        heading: "Dados técnicos",
        paragraphs: [
          "Serviços de hospedagem, segurança, métricas e publicidade podem processar endereço IP, tipo de navegador e dispositivo, data e hora, páginas acessadas e identificadores semelhantes.",
          "Esses dados podem ser usados para entregar o site, medir audiência, diagnosticar falhas, prevenir fraude e proteger os serviços contra abuso.",
        ],
      },
      {
        heading: "Google Analytics, Google AdSense e tecnologias semelhantes",
        paragraphs: [
          "O site pode utilizar Google Analytics e Google AdSense. O Google e seus parceiros podem inserir ou ler cookies no navegador e usar web beacons, endereços IP e outros identificadores para medir audiência, veicular anúncios e proteger os serviços contra fraude.",
          "Os anúncios podem ser personalizados ou não personalizados conforme localização, consentimento, configurações do usuário e regras aplicáveis.",
          'Consulte <a href="https://policies.google.com/technologies/partner-sites?hl=pt-BR" target="_blank" rel="noopener">como o Google usa informações de sites que utilizam seus serviços</a>.',
        ],
      },
      {
        heading: "Escolhas e controle",
        paragraphs: [
          'O usuário pode gerenciar a personalização de anúncios em <a href="https://adssettings.google.com/" target="_blank" rel="noopener">Configurações de anúncios do Google</a> e controlar ou excluir cookies nas configurações do navegador.',
          "Quando exigido pela legislação aplicável, o Google ou uma plataforma de consentimento poderá apresentar opções adicionais antes da utilização de cookies não essenciais.",
        ],
      },
      {
        heading: "Público juvenil",
        paragraphs: [
          "Embora o conteúdo trate de tênis juvenil e mostre dados esportivos públicos, o serviço não é destinado especificamente a crianças menores de 13 anos e não solicita informações pessoais diretamente delas.",
          "Solicitações relacionadas a dados esportivos publicados podem ser encaminhadas pelos canais de contato abaixo.",
        ],
      },
      {
        heading: "Contato",
        paragraphs: [
          'Dúvidas sobre privacidade podem ser enviadas para <a href="mailto:infotenisbr@gmail.com">infotenisbr@gmail.com</a>.',
          'Dúvidas sobre privacidade podem ser enviadas pelo perfil <a href="https://x.com/InfoTenisBrasil" target="_blank" rel="noopener">X @InfoTenisBrasil</a>.',
        ],
      },
    ],
  },
  {
    fileName: "termos.html",
    title: "Termos de Uso",
    description:
      "Termos de Uso e aviso de independência do Juniors Live Ranking.",
    sections: [
      {
        heading: "Uso das informações",
        paragraphs: [
          "O conteúdo do site é fornecido para fins informativos e pode conter diferenças temporárias em relação a fontes oficiais.",
          "Antes de tomar decisões esportivas, administrativas ou comerciais, consulte sempre as fontes oficiais aplicáveis.",
        ],
      },
      {
        heading: "Fontes e cálculos",
        paragraphs: [
          "As projeções são geradas automaticamente a partir dos dados disponíveis no momento da atualização.",
          "Resultados, rankings e pontuações podem mudar após correções, atrasos de publicação ou revisões oficiais.",
        ],
      },
      {
        heading: "Independência",
        paragraphs: [
          "O Juniors Live Ranking é um site independente e não representa a ITF ou qualquer entidade oficial de tênis.",
        ],
      },
    ],
  },
  {
    fileName: "metodologia.html",
    title: "Como funciona",
    description:
      "Metodologia resumida do cálculo e das projeções exibidas no site.",
    sections: [
      {
        heading: "Base e fórmula",
        paragraphs: [
          "A projeção parte do ranking oficial ITF mais recente e incorpora os resultados da semana já publicados.",
          "Pontuação = 6 melhores resultados de simples + 25% dos 6 melhores resultados de duplas.",
        ],
      },
      {
        heading: "Entrada e descarte",
        paragraphs: [
          "Um resultado novo só acrescenta a diferença sobre o resultado que ele substitui entre os seis válidos. Resultados com drop date na semana também são retirados da base.",
          "A variação mostrada é líquida: pontos ganhos menos substituições e descartes.",
        ],
      },
      {
        heading: "Ranking ao vivo",
        paragraphs: [
          "A classificação é reordenada pela pontuação projetada. A mudança de posição é calculada contra a mesma base oficial usada no início da semana.",
          "O painel do atleta detalha resultados que entram, deixam de contar ou expiram.",
        ],
      },
      {
        heading: "Cenários",
        paragraphs: [
          "Próxima rodada calcula o total em caso de avanço. Título calcula o teto ainda disponível no torneio.",
          "Simples e duplas são projetadas separadamente e, quando aplicável, também em cenário combinado. Não são probabilidades ou previsões de resultado.",
        ],
      },
      {
        heading: "Resultados e exceções",
        paragraphs: [
          "Chaves, rodadas e modalidades são associadas pelo identificador do atleta. W/O, bye, round robin, qualifying e chaves incompletas recebem tratamento específico.",
          "O horário no topo indica a última coleta concluída; resultados ainda não publicados pela fonte não entram na projeção.",
        ],
      },
      {
        heading: "Status da projeção",
        paragraphs: [
          "O ranking ao vivo é uma projeção independente e pode divergir da publicação final por correções, critérios de desempate ou atualização tardia da ITF.",
          'Para reportar uma divergência, envie atleta, torneio e rodada pela página de <a href="contato.html">Contato</a>.',
        ],
      },
    ],
  },
  {
    fileName: "guia-ranking.html",
    redirectTo: "metodologia.html",
  },
  {
    fileName: "perguntas-frequentes.html",
    title: "Perguntas frequentes",
    description:
      "Respostas rápidas sobre cobertura, cálculo, atualização e leitura das projeções.",
    sections: [
      {
        heading: "Com que frequência o ranking é atualizado?",
        paragraphs: [
          "Há execuções programadas ao longo da semana. O horário no topo da home indica a última atualização concluída, em UTC-3.",
          "A projeção depende da publicação das chaves. Um jogo encerrado pode ainda não aparecer se a fonte não tiver sido atualizada.",
        ],
      },
      {
        heading: "Quais atletas entram na classificação exibida?",
        paragraphs: [
          `O cálculo parte da base oficial acompanhada pelo projeto e a home exibe os ${PUBLIC_RANK_LIMIT_PER_GENDER.toLocaleString("pt-BR")} primeiros de cada categoria.`,
          "Atletas fora da faixa monitorada não entram automaticamente apenas por disputarem um torneio na semana.",
        ],
      },
      {
        heading: "Como os pontos de simples e duplas são calculados?",
        paragraphs: [
          "A soma considera os 6 melhores resultados de simples e 25% dos 6 melhores resultados de duplas.",
          'A metodologia resumida está em <a href="metodologia.html">Como funciona</a>.',
        ],
      },
      {
        heading: "Por que o ganho líquido pode ser menor que os pontos do torneio?",
        paragraphs: [
          "Porque o novo resultado pode substituir outro que já contava entre os seis melhores. A variação exibida é líquida, não o valor bruto da rodada.",
        ],
      },
      {
        heading: "Como os descartes são tratados?",
        paragraphs: [
          "Resultados cuja drop date pertence à semana deixam a pontuação válida. O cálculo combina esse descarte com os pontos que entram na mesma janela.",
          "O painel do atleta identifica os ajustes considerados na projeção.",
        ],
      },
      {
        heading: "O que significam próxima rodada e título?",
        paragraphs: [
          "Próxima rodada mostra o total projetado em caso de avanço. Título mostra o teto disponível se o atleta vencer o evento.",
          "Quando simples e duplas seguem abertas, podem existir cenários separados e combinado. Não são probabilidades de vitória.",
        ],
      },
      {
        heading: "Como W/O, bye, qualifying e round robin são tratados?",
        paragraphs: [
          "Cada situação segue sua função esportiva na chave: bye não conta como vitória jogada; W/O pode definir avanço; qualifying e round robin usam fases e elegibilidade próprias.",
          "Chaves incompletas ou contraditórias podem ficar pendentes até nova coleta ou revisão.",
        ],
      },
      {
        heading: "Por que um atleta aparece sem projeção de próxima rodada?",
        paragraphs: [
          "A coluna só é preenchida quando a chave permite identificar um avanço futuro elegível. Eliminação, evento concluído, fase sem projeção ou dado pendente produzem um traço.",
        ],
      },
      {
        heading: "Por que a projeção pode diferir da lista oficial?",
        paragraphs: [
          "A publicação final pode incorporar correções, desempates, penalidades ou resultados recebidos depois da última coleta.",
          "O ranking ao vivo é uma projeção independente; para inscrições, seedings e cortes, vale a publicação oficial.",
        ],
      },
      {
        heading: "O ranking oficial mostrado no site é alterado pela projeção?",
        paragraphs: [
          "Não. A visualização oficial preserva a base publicada. A visualização ao vivo aplica resultados e descartes sobre essa base para comparação.",
        ],
      },
      {
        heading: "O site pertence à ITF?",
        paragraphs: [
          "Não. O Juniors Live Ranking é um projeto editorial e tecnológico independente, sem afiliação, administração ou endosso da ITF.",
          "Links para páginas oficiais são fornecidos como referência e para facilitar a conferência pelo leitor.",
        ],
      },
      {
        heading: "Como reportar um erro?",
        paragraphs: [
          'Use a página de <a href="contato.html">Contato</a> e informe atleta, torneio, modalidade, rodada e link da fonte. Esses dados permitem reproduzir o cálculo.',
        ],
      },
    ],
  },
];

async function ensureDirs() {
  await fs.mkdir(OUT_DIR_EXPORTS, { recursive: true });
}

async function readCsv(filePath) {
  const csv = await fs.readFile(filePath, "utf8");

  if (filePath === LIVE_COMBINED_LEDGER_FILE) {
    return parseRankingCsv(csv, { columns: [
      "player_id", "event_type", "tournament_name", "category", "round", "start_date",
      "points", "surface", "surface_code", "source_type", "countable_status", "drop_date_calculated",
    ] });
  }
  return parseRankingCsv(csv, { omitRaw: filePath !== WEEK_MATCHES_FILE });
}

function cleanText(value) {
  if (value === undefined || value === null) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function toNumber(value) {
  if (value === undefined || value === null || value === "") return 0;

  const cleaned = String(value).replace(/[^\d.-]/g, "");
  const n = Number(cleaned);

  return Number.isFinite(n) ? n : 0;
}

function escapeHtml(value) {
  return cleanText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatNumber(value) {
  const n = toNumber(value);

  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTime(value) {
  const text = cleanText(value);

  if (!text) return "";

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) return text;

  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(cleanText(value));
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function todayIsoInSaoPaulo(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatIsoDatePt(value) {
  const text = cleanText(value);
  if (!isIsoDate(text)) return text;
  const [year, month, day] = text.split("-");
  return `${day}/${month}/${year}`;
}

function buildRolloverNotice(weekTournaments, rankingDate, today = new Date()) {
  const weekStarts = weekTournaments
    .map((row) => cleanText(row.week_start))
    .filter(isIsoDate)
    .sort();
  const weekEnds = weekTournaments
    .map((row) => cleanText(row.week_end))
    .filter(isIsoDate)
    .sort();

  if (!weekStarts.length || !weekEnds.length || !isIsoDate(rankingDate)) {
    return null;
  }

  const weekStart = weekStarts[0];
  const weekEnd = weekEnds[weekEnds.length - 1];
  const todayIso = todayIsoInSaoPaulo(today);

  if (rankingDate !== weekStart || todayIso < weekEnd) {
    return null;
  }

  return {
    weekStart,
    weekEnd,
    expectedRankingDate: addDays(weekEnd, 1),
  };
}

function buildStaticPage(page) {
  if (page.redirectTo) {
    return buildContentRedirectPage(page.redirectTo);
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(page.title)} | Juniors Live Ranking</title>
  <meta name="description" content="${escapeHtml(page.description)}" />
  <link rel="canonical" href="${SITE_URL}/${escapeHtml(page.fileName)}" />
  <link rel="icon" href="favicon.png" type="image/png" />
  <style>
    :root {
      color-scheme: light;
      --bg: #f5fbf9;
      --panel: #ffffff;
      --text: #132322;
      --muted: #5d706f;
      --green: #08756d;
      --border: #d8e7e4;
      --shadow: 0 18px 50px rgba(16, 42, 39, 0.10);
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background:
        radial-gradient(circle at top left, rgba(220, 244, 236, 0.9), transparent 32rem),
        linear-gradient(180deg, #f5fbf9 0%, #ffffff 48%, #eef8f5 100%);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
    }

    .page {
      width: min(920px, calc(100% - 36px));
      margin: 0 auto;
      padding: 28px 0 42px;
    }

    .topbar {
      display: flex;
      align-items: center;
      margin-bottom: 14px;
    }

    .brand {
      color: var(--green);
      font-size: 26px;
      line-height: 1;
      font-weight: 800;
      text-decoration: none;
    }

    .primary-nav {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 18px;
      margin: -2px 0 20px;
      padding: 9px 12px;
      overflow-x: auto;
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      scrollbar-width: none;
    }

    .primary-nav::-webkit-scrollbar {
      display: none;
    }

    .primary-nav a {
      flex: 0 0 auto;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }

    .primary-nav a:hover,
    .primary-nav a[aria-current="page"] {
      color: var(--green);
    }

    .primary-nav a[aria-current="page"] {
      font-weight: 800;
    }

    .panel {
      background: rgba(255, 255, 255, 0.84);
      border: 1px solid rgba(216, 231, 228, 0.9);
      border-radius: 18px;
      box-shadow: var(--shadow);
      padding: 34px;
    }

    h1 {
      margin: 0 0 12px;
      color: var(--green);
      font-size: 34px;
      line-height: 1.05;
    }

    .description {
      margin: 0 0 28px;
      color: var(--muted);
      font-size: 16px;
      line-height: 1.55;
    }

    section + section {
      margin-top: 26px;
      padding-top: 22px;
      border-top: 1px solid var(--border);
    }

    .explain-panel {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }

    .explain-panel > h1,
    .explain-panel > .description {
      grid-column: 1 / -1;
    }

    .explain-panel > .description {
      margin-bottom: 4px;
    }

    .explain-panel section,
    .explain-panel section + section {
      margin: 0;
      padding: 20px;
      border: 1px solid var(--border);
      border-radius: 14px;
      background: rgba(245, 251, 249, 0.72);
    }

    .section-number {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      margin-bottom: 12px;
      border-radius: 8px;
      color: var(--green);
      background: #dff5ee;
      font-size: 11px;
      font-weight: 800;
    }

    .faq-panel .description {
      margin-bottom: 18px;
    }

    .faq-item {
      border: 1px solid var(--border);
      border-radius: 12px;
      background: rgba(245, 251, 249, 0.68);
      overflow: hidden;
    }

    .faq-item + .faq-item {
      margin-top: 10px;
    }

    .faq-item summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 18px;
      color: var(--text);
      font-size: 15px;
      font-weight: 750;
      line-height: 1.35;
      cursor: pointer;
      list-style: none;
    }

    .faq-item summary::-webkit-details-marker {
      display: none;
    }

    .faq-item summary::after {
      content: "+";
      flex: 0 0 auto;
      color: var(--green);
      font-size: 20px;
      font-weight: 500;
    }

    .faq-item[open] summary::after {
      content: "−";
    }

    .faq-answer {
      padding: 0 18px 17px;
      border-top: 1px solid var(--border);
    }

    .faq-answer p:first-child {
      padding-top: 14px;
    }

    h2 {
      margin: 0 0 10px;
      font-size: 18px;
      line-height: 1.2;
    }

    p {
      margin: 0 0 12px;
      color: var(--muted);
      font-size: 15px;
      line-height: 1.65;
    }

    p:last-child {
      margin-bottom: 0;
    }

    a {
      color: var(--green);
    }

    footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
      margin-top: 22px;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.5;
    }

    footer a {
      color: var(--green);
      font-weight: 600;
      text-decoration: none;
    }

    ${buildCookieConsentStyles()}

    @media (max-width: 720px) {
      .primary-nav {
        justify-content: flex-start;
      }

      .panel {
        padding: 24px;
      }

      .explain-panel {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <div class="page">
    <header class="topbar">
      <a class="brand" href="./">Juniors Live Ranking</a>
    </header>

    <main class="panel${page.fileName === "metodologia.html" ? " explain-panel" : page.fileName === "perguntas-frequentes.html" ? " faq-panel" : ""}">
      <h1>${escapeHtml(page.title)}</h1>
      <p class="description">${escapeHtml(page.description)}</p>
      ${page.sections.map((section, index) => page.fileName === "perguntas-frequentes.html" ? `
      <details class="faq-item"${index === 0 ? " open" : ""}>
        <summary>${escapeHtml(section.heading)}</summary>
        <div class="faq-answer">
          ${section.paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("\n          ")}
        </div>
      </details>` : `
      <section>
        ${page.fileName === "metodologia.html" ? `<span class="section-number">${String(index + 1).padStart(2, "0")}</span>` : ""}
        <h2>${escapeHtml(section.heading)}</h2>
        ${section.paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("\n        ")}
      </section>`).join("\n")}
    </main>

    <footer aria-label="Links institucionais">
      <a href="./">Ranking</a>
      <a href="metodologia.html">Como funciona</a>
      <a href="sobre.html">Sobre</a>
      <a href="perguntas-frequentes.html">Perguntas frequentes</a>
      <a href="contato.html">Contato</a>
      <a href="privacidade.html">Privacidade</a>
      <a href="termos.html">Termos de Uso</a>
      <button class="cookie-preferences-trigger" type="button" data-open-cookie-preferences>Preferências de cookies</button>
      <span>Projeto independente, sem afiliação oficial com a ITF.</span>
    </footer>
  </div>
  ${buildCookieConsentMarkup()}
  ${buildCookieConsentScript()}
</body>
</html>`;
}

function buildContentRedirectPage(target) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <meta http-equiv="refresh" content="0; url=${escapeHtml(target)}" />
  <link rel="canonical" href="${SITE_URL}/${escapeHtml(target)}" />
  <title>Conteúdo atualizado | Juniors Live Ranking</title>
</head>
<body>
  <p>Este conteúdo foi reunido em uma página única. <a href="${escapeHtml(target)}">Acesse Como funciona</a>.</p>
</body>
</html>`;
}

function buildNotFoundPage() {
  return buildStaticPage({
    fileName: "404.html",
    title: "Página não encontrada",
    description: "O endereço informado não existe no Juniors Live Ranking.",
    sections: [
      {
        heading: "Volte para uma área disponível",
        paragraphs: [
          'A página pode ter mudado de endereço ou o link pode estar incompleto. Acesse o <a href="./">ranking ao vivo</a>, consulte a <a href="metodologia.html">metodologia</a> ou veja as <a href="perguntas-frequentes.html">perguntas frequentes</a>.',
        ],
      },
    ],
  }).replace("</head>", '  <meta name="robots" content="noindex, follow" />\n</head>');
}

function buildLegacyRedirectPage() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <meta http-equiv="refresh" content="0; url=./" />
  <link rel="canonical" href="${SITE_URL}/" />
  <title>Redirecionando | Juniors Live Ranking</title>
</head>
<body>
  <p>Este endereço mudou. <a href="./">Acesse o Juniors Live Ranking</a>.</p>
</body>
</html>`;
}

function buildSitemap() {
  const urls = ["", ...STATIC_PAGES.filter((page) => !page.redirectTo).map((page) => page.fileName)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${SITE_URL}/${url}</loc></url>`).join("\n")}
</urlset>
`;
}

function countryCodeToIso2(countryCode) {
  const code = cleanText(countryCode).toUpperCase();

  if (!code || code.length !== 3) return "";

  const iso3ToIso2 = {
    ALG: "DZ",
    ARG: "AR",
    ARM: "AM",
    AUS: "AU",
    AUT: "AT",
    AZE: "AZ",
    BEL: "BE",
    BIH: "BA",
    BLR: "BY",
    BOL: "BO",
    BOT: "BW",
    BRA: "BR",
    BUL: "BG",
    CAN: "CA",
    CHI: "CL",
    CHN: "CN",
    COL: "CO",
    CRO: "HR",
    CYP: "CY",
    CZE: "CZ",
    DEN: "DK",
    DOM: "DO",
    ECU: "EC",
    EGY: "EG",
    ESA: "SV",
    ESP: "ES",
    EST: "EE",
    FIN: "FI",
    FRA: "FR",
    GBR: "GB",
    GEO: "GE",
    GER: "DE",
    GRE: "GR",
    GUA: "GT",
    HKG: "HK",
    HUN: "HU",
    IND: "IN",
    INA: "ID",
    IRL: "IE",
    ISR: "IL",
    ITA: "IT",
    JAM: "JM",
    JPN: "JP",
    KAZ: "KZ",
    KEN: "KE",
    KGZ: "KG",
    KOR: "KR",
    KSA: "SA",
    LAT: "LV",
    LIE: "LI",
    LTU: "LT",
    MAR: "MA",
    MAS: "MY",
    MDA: "MD",
    MDV: "MV",
    MEX: "MX",
    MKD: "MK",
    MON: "MC",
    NAM: "NA",
    NED: "NL",
    NEP: "NP",
    NGR: "NG",
    NOR: "NO",
    NZL: "NZ",
    PAK: "PK",
    PAR: "PY",
    PER: "PE",
    POL: "PL",
    POR: "PT",
    PUR: "PR",
    ROU: "RO",
    RSA: "ZA",
    RUS: "RU",
    SLO: "SI",
    SGP: "SG",
    SRB: "RS",
    SRI: "LK",
    SVK: "SK",
    SUI: "CH",
    SWE: "SE",
    THA: "TH",
    TJK: "TJ",
    TKM: "TM",
    TPE: "TW",
    TUN: "TN",
    TUR: "TR",
    UGA: "UG",
    UKR: "UA",
    URU: "UY",
    USA: "US",
    UZB: "UZ",
    VEN: "VE",
    ZIM: "ZW",
  };

  const iso2 = iso3ToIso2[code];

  if (!iso2) return "";

  return iso2.toLowerCase();
}

function getGenderLabel(value) {
  const text = cleanText(value).toUpperCase();

  if (text === "M") return "Masculino";
  if (text === "F") return "Feminino";

  return text || "Indefinido";
}

function getBestSingles(row) {
  return [
    row.best_singles_1,
    row.best_singles_2,
    row.best_singles_3,
    row.best_singles_4,
    row.best_singles_5,
    row.best_singles_6,
  ]
    .map(cleanText)
    .filter(Boolean);
}

function getBestDoubles(row) {
  return [
    row.best_doubles_1,
    row.best_doubles_2,
    row.best_doubles_3,
    row.best_doubles_4,
    row.best_doubles_5,
    row.best_doubles_6,
  ]
    .map(cleanText)
    .filter(Boolean);
}

function getPlayingThisWeek(row) {
  const singles = getBestSingles(row).filter((item) => item.includes("LIVE"));
  const doubles = getBestDoubles(row).filter((item) => item.includes("LIVE"));

  const liveItems = [...singles, ...doubles];

  if (!liveItems.length) return "";

  const first = liveItems[0];
  const parts = first.split("|").map((part) => part.trim());

  const tournament = parts[4] || "";
  const round = parts[3] || "";

  const singlesSummary = singles.length
    ? `Simples: ${getLiveRoundLabel(singles[0])}`
    : "";

  const doublesSummary = doubles.length
    ? `Duplas: ${getLiveRoundLabel(doubles[0])}`
    : "";

  const singlesRound = singles.length ? getLiveRoundLabel(singles[0]) : "";
  const doublesRound = doubles.length ? getLiveRoundLabel(doubles[0]) : "";

  return {
    tournament,
    round,
    singlesSummary,
    doublesSummary,
    singlesProjectionEligible: isProjectionEligibleRoundLabel(singlesRound),
    doublesProjectionEligible: isProjectionEligibleRoundLabel(doublesRound),
  };
}

function getLiveRoundLabel(resultText) {
  const parts = cleanText(resultText).split("|").map((part) => part.trim());

  return parts[3] || "";
}

function normalizeWeekEventType(row) {
  const eventType = cleanText(row.event_type).toLowerCase();
  const matchType = cleanText(row.match_type_code).toUpperCase();

  if (eventType === "singles" || matchType === "S") return "singles";
  if (eventType === "doubles" || matchType === "D") return "doubles";

  return eventType || matchType.toLowerCase();
}

function getWeekTournamentKey(row) {
  return cleanText(row.tournament_key) || cleanText(row.tournament_name);
}

function buildLiveRoundMap(weekLiveLedgerRows) {
  const map = new Map();

  for (const row of weekLiveLedgerRows) {
    const playerId = cleanText(row.player_id);
    const tournamentKey = getWeekTournamentKey(row);
    const eventType = normalizeWeekEventType(row);
    const round = cleanText(row.round);

    if (!playerId || !tournamentKey || !eventType || !round) continue;

    map.set([playerId, tournamentKey, eventType].join("|"), round);
  }

  return map;
}

function getClassificationLabel(row) {
  const classification = cleanText(row.event_classification_code).toUpperCase();
  const classificationDesc = cleanText(row.event_classification_desc).toLowerCase();

  if (
    classification === "Q" ||
    classificationDesc.includes("qual") ||
    classificationDesc.includes("qualification")
  ) {
    return "Qualy";
  }

  return "";
}

function getParticipationRoundLabel(row, round) {
  const status = cleanText(row.status).toLowerCase();
  const classificationLabel = getClassificationLabel(row);
  const visibleRound = getDisplayRoundLabel(round);
  const displayRound =
    classificationLabel && visibleRound === "Q"
      ? `${classificationLabel} Final`
      : classificationLabel
        ? `${classificationLabel} ${visibleRound}`
        : visibleRound;

  if (status === "eliminated") {
    return `${displayRound} ❌`;
  }

  return displayRound;
}

function getDisplayRoundLabel(round) {
  const text = cleanText(round);
  const normalized = normalizeRoundLabel(text);

  if (normalized === "RR") return "Round-robin";
  if (/^RR[2-4]$/.test(normalized)) {
    return `Round-robin ${normalized.slice(2)}º`;
  }

  return normalized || text;
}

function isQualifyingClassification(row) {
  const classification = cleanText(row.event_classification_code).toUpperCase();
  const classificationDesc = cleanText(row.event_classification_desc).toLowerCase();

  return (
    classification === "Q" ||
    classificationDesc.includes("qual") ||
    classificationDesc.includes("qualification")
  );
}

function isRoundRobinParticipation(row) {
  const status = cleanText(row.status).toLowerCase();
  const roundName = cleanText(row.highest_round_name).toLowerCase();

  return (
    status === "round_robin" ||
    roundName.includes("round-robin") ||
    roundName.includes("round robin") ||
    normalizeRoundLabel(row.highest_round_name) === "RR"
  );
}

function isProjectionEligibleRoundLabel(round) {
  const text = cleanText(round).toUpperCase();
  const normalized = normalizeRoundLabel(text);

  if (!text) return false;
  if (normalized === "RR") return false;
  if (text === "Q") return false;
  if (/^Q\d+$/.test(text)) return false;
  if (text.includes("QUALY")) return false;
  if (text.includes("QUAL")) return false;

  return true;
}

export function buildWeekParticipationMap(
  weekPlayerResults,
  weekLiveLedgerRows,
  weekMatches = [],
  todayOverride = ""
) {
  const liveRoundMap = buildLiveRoundMap(weekLiveLedgerRows);
  const map = new Map();
  const priorityByEvent = new Map();
  const maxRoundOrderByEvent = new Map();
  const today = cleanText(todayOverride) || new Date().toISOString().slice(0, 10);

  function getClassificationPriority(row) {
    const classification = cleanText(row.event_classification_code).toUpperCase();

    if (classification === "M") return 2;
    if (classification === "Q") return 1;
    return 0;
  }

  function getParticipationEventKey(playerId, tournamentKey, eventType) {
    return [playerId, tournamentKey, eventType].join("|");
  }

  function getDrawEventKey(row) {
    return [
      getWeekTournamentKey(row),
      cleanText(row.player_type_code),
      cleanText(row.match_type_code),
      cleanText(row.event_classification_code),
    ].join("|");
  }

  function getTechnicalRoundFromOrder(row) {
    if (isQualifyingClassification(row)) return "";
    if (isRoundRobinParticipation(row)) return "";

    const order = toNumber(row.highest_round_order);
    const maxOrder = maxRoundOrderByEvent.get(getDrawEventKey(row)) || 0;

    if (!order || !maxOrder) return "";

    const firstRoundIndex = ROUND_ORDER.indexOf("F") - maxOrder + 1;
    const roundIndex = firstRoundIndex + order - 1;

    return ROUND_ORDER[roundIndex] || "";
  }

  function getQualifyingTechnicalRound(row) {
    if (!isQualifyingClassification(row)) return "";

    const order = toNumber(row.highest_round_order);
    const maxOrder = maxRoundOrderByEvent.get(getDrawEventKey(row)) || 0;

    if (order && maxOrder) {
      if (order >= maxOrder) return "Q";

      return `Q${order}`;
    }

    const wins = toNumber(row.wins);
    const losses = toNumber(row.losses);

    if (losses > 0) return `Q${wins + 1}`;
    if (wins > 0) return "Q";
    if (order > 0) return `Q${order}`;

    return "Q1";
  }

  for (const row of weekMatches) {
    const eventKey = getDrawEventKey(row);
    const order = toNumber(row.round_order);

    if (!eventKey || !order) continue;

    maxRoundOrderByEvent.set(eventKey, Math.max(maxRoundOrderByEvent.get(eventKey) || 0, order));
  }

  for (const row of weekPlayerResults) {
    const eventKey = getDrawEventKey(row);
    const order = toNumber(row.highest_round_order);

    if (!eventKey || !order) continue;

    maxRoundOrderByEvent.set(eventKey, Math.max(maxRoundOrderByEvent.get(eventKey) || 0, order));
  }

  for (const row of weekPlayerResults) {
    const playerId = cleanText(row.player_id);
    const tournamentKey = getWeekTournamentKey(row);
    const tournament = cleanText(row.tournament_name);
    const category = cleanText(row.category || row.tournament_category);
    const endDate = cleanText(row.end_date);
    const eventType = normalizeWeekEventType(row);

    if (!playerId || !tournamentKey || !tournament || !eventType) continue;

    const eventKey = getParticipationEventKey(playerId, tournamentKey, eventType);
    const priority = getClassificationPriority(row);
    const currentPriority = priorityByEvent.get(eventKey) ?? -1;

    if (priority < currentPriority) continue;

    const participation =
      map.get(playerId) ||
      {
        tournament,
        tournamentKey,
        category,
        endDate,
        isFinishedByDate: endDate ? endDate < today : false,
        singlesSummary: "",
        doublesSummary: "",
        singlesStatus: "",
        doublesStatus: "",
        singlesRound: "",
        doublesRound: "",
        singlesProjectionEligible: false,
        doublesProjectionEligible: false,
        singlesRoundRobinPosition: 0,
        singlesRoundRobinGroupComplete: false,
      };

    if (participation.tournamentKey !== tournamentKey) continue;

    const liveRound =
      priority >= currentPriority
        ? liveRoundMap.get([playerId, tournamentKey, eventType].join("|")) ||
          liveRoundMap.get([playerId, tournament, eventType].join("|"))
        : "";
    const rawRound = liveRound || cleanText(row.highest_round_name);
    const technicalRound =
      normalizeRoundLabel(liveRound) ||
      getTechnicalRoundFromOrder(row) ||
      getQualifyingTechnicalRound(row);
    const round = technicalRound || rawRound;
    const roundLabel = round ? getParticipationRoundLabel(row, round) : "";

    if (eventType === "singles") {
      participation.singlesStatus = cleanText(row.status).toLowerCase();
      participation.singlesRound = technicalRound;
      participation.singlesProjectionEligible =
        !isQualifyingClassification(row) && !isRoundRobinParticipation(row);
      participation.singlesRoundRobinPosition = toNumber(
        row.round_robin_position
      );
      participation.singlesRoundRobinGroupComplete =
        cleanText(row.round_robin_group_complete).toLowerCase() === "true";

      if (roundLabel) {
        participation.singlesSummary = `Simples: ${roundLabel}`;
      }
    }

    if (eventType === "doubles") {
      participation.doublesStatus = cleanText(row.status).toLowerCase();
      participation.doublesRound = technicalRound;
      participation.doublesProjectionEligible =
        !isQualifyingClassification(row) && !isRoundRobinParticipation(row);

      if (roundLabel) {
        participation.doublesSummary = `Duplas: ${roundLabel}`;
      }
    }

    priorityByEvent.set(eventKey, priority);
    map.set(playerId, participation);
  }

  return map;
}

function getRankingImpact(row) {
  const points = toNumber(row.points);
  const eventType = cleanText(row.event_type).toLowerCase();

  if (eventType === "doubles") {
    return Number((points * 0.25).toFixed(2));
  }

  return points;
}

function getEventShortLabel(row) {
  const eventType = cleanText(row.event_type).toLowerCase();

  if (eventType === "singles") return "Simples";
  if (eventType === "doubles") return "Duplas";

  return eventType.toUpperCase();
}

function getTournamentYear(row) {
  const startDate = cleanText(row.start_date);
  const match = startDate.match(/\d{4}/);

  return match ? match[0] : "";
}

function getDetailKey(detail) {
  return [
    cleanText(detail.event),
    cleanText(detail.tournament),
    cleanText(detail.category),
    cleanText(detail.year),
  ].join("|");
}

function buildPointDetail(row) {
  const impactPoints = getRankingImpact(row);

  return {
    event: getEventShortLabel(row),
    tournament: cleanText(row.tournament_name),
    category: cleanText(row.category),
    year: getTournamentYear(row),
    impact_points: impactPoints,
  };
}

function parseBestResultForDetail(resultText, eventType, { includeLive = false } = {}) {
  const parts = cleanText(resultText).split("|").map((part) => part.trim());

  if (parts.length < 6) return null;

  const source = cleanText(parts[1]).toUpperCase();

  if (source === "LIVE" && !includeLive) return null;

  return {
    event: eventType === "doubles" ? "Duplas" : "Simples",
    tournament: cleanText(parts[4]),
    category: cleanText(parts[2]),
    year: getTournamentYear({ start_date: cleanText(parts[5]) }),
    impact_points:
      eventType === "doubles"
        ? Number((toNumber(parts[0]) * 0.25).toFixed(2))
        : toNumber(parts[0]),
    source,
  };
}

function getCountingLiveDetailsForRow(row) {
  const bestItems = [
    ...getBestSingles(row).map((item) => ({ item, eventType: "singles" })),
    ...getBestDoubles(row).map((item) => ({ item, eventType: "doubles" })),
  ];

  return bestItems
    .map(({ item, eventType }) =>
      parseBestResultForDetail(item, eventType, { includeLive: true })
    )
    .filter((detail) => detail && detail.source === "LIVE")
    .map(({ source, ...detail }) => detail);
}

function getOfficialRankingDateForDetails(rankingRows) {
  for (const row of rankingRows) {
    const rankingDate = cleanText(row.ranking_date);

    if (rankingDate) return rankingDate;
  }

  return "";
}

function getCurrentWeekWindowForDetails(weekTournaments = []) {
  const starts = weekTournaments
    .map((row) => cleanText(row.week_start))
    .filter(isIsoDate)
    .sort();
  const ends = weekTournaments
    .map((row) => cleanText(row.week_end))
    .filter(isIsoDate)
    .sort();

  return {
    weekStart: starts[0] || "",
    weekEnd: ends[ends.length - 1] || "",
  };
}

export function buildPointDetailsMap(
  weekLiveLedgerRows,
  droppedRows,
  rankingRows,
  weekTournaments = []
) {
  const map = new Map();
  const officialRankingDate = getOfficialRankingDateForDetails(rankingRows);
  const { weekStart, weekEnd } = getCurrentWeekWindowForDetails(weekTournaments);
  const playersWithNoNetChange = new Set(
    rankingRows
      .filter((row) => {
        const change = cleanText(row.points_change_vs_official);
        return change !== "" && Math.abs(toNumber(change)) < 0.001;
      })
      .map((row) => cleanText(row.player_id))
      .filter(Boolean)
  );
  const playersNeedingDropExplanation = new Set(
    rankingRows
      .filter(
        (row) =>
          toNumber(row.points_change_vs_official) < 0 &&
          cleanText(row.has_dropped_result).toLowerCase() === "true"
      )
      .map((row) => cleanText(row.player_id))
      .filter(Boolean)
  );

  function getPlayerDetails(playerId) {
    if (!map.has(playerId)) {
      map.set(playerId, { live: [], drops: [] });
    }

    return map.get(playerId);
  }

  for (const row of droppedRows) {
    const playerId = cleanText(row.player_id);
    const impactPoints = getRankingImpact(row);
    const wasCountable =
      cleanText(row.countable_status) === "countable" ||
      cleanText(row.is_countable_at_collection).toLowerCase() === "true";
    const dropDateCalculated = cleanText(row.drop_date_calculated);
    const needsExplanation = playersNeedingDropExplanation.has(playerId);

    if (!playerId || playersWithNoNetChange.has(playerId) || impactPoints <= 0) continue;
    if (!wasCountable && !needsExplanation) continue;
    if (
      weekStart &&
      weekEnd &&
      (!dropDateCalculated ||
        dropDateCalculated < weekStart ||
        dropDateCalculated > weekEnd)
    ) {
      continue;
    }
    if (
      !needsExplanation &&
      officialRankingDate &&
      dropDateCalculated &&
      dropDateCalculated <= officialRankingDate
    ) {
      continue;
    }

    getPlayerDetails(playerId).drops.push(buildPointDetail(row));
  }

  for (const row of rankingRows) {
    const playerId = cleanText(row.player_id);

    if (!playerId) continue;

    const details = getPlayerDetails(playerId);
    if (playersWithNoNetChange.has(playerId)) continue;

    const existingKeys = new Set([
      ...details.live.map(getDetailKey),
      ...details.drops.map(getDetailKey),
    ]);

    for (const liveDetail of getCountingLiveDetailsForRow(row)) {
      if (existingKeys.has(getDetailKey(liveDetail))) continue;

      details.live.push(liveDetail);
      existingKeys.add(getDetailKey(liveDetail));
    }

  }

  for (const details of map.values()) {
    details.live.sort((a, b) => b.impact_points - a.impact_points);
    details.drops.sort((a, b) => b.impact_points - a.impact_points);
  }

  return map;
}

function sortLedgerResults(rows) {
  return [...rows].sort((a, b) => {
    const pointsDiff = toNumber(b.points) - toNumber(a.points);

    if (pointsDiff !== 0) return pointsDiff;

    const liveA = cleanText(a.source_type) === "live" ? 1 : 0;
    const liveB = cleanText(b.source_type) === "live" ? 1 : 0;

    if (liveA !== liveB) return liveB - liveA;

    return cleanText(b.start_date).localeCompare(cleanText(a.start_date));
  });
}

function buildResultKey(row) {
  return [
    cleanText(row.player_id),
    cleanText(row.event_type),
    cleanText(row.tournament_name),
    cleanText(row.category),
    cleanText(row.start_date),
    cleanText(row.round),
    toNumber(row.points),
    cleanText(row.source_type),
  ].join("|");
}

function buildPointCartelMap(combinedLedgerRows) {
  const byPlayer = new Map();

  for (const row of combinedLedgerRows) {
    const playerId = cleanText(row.player_id);
    const eventType = cleanText(row.event_type);

    if (!playerId) continue;
    if (eventType !== "singles" && eventType !== "doubles") continue;

    if (!byPlayer.has(playerId)) {
      byPlayer.set(playerId, { singles: [], doubles: [] });
    }

    byPlayer.get(playerId)[eventType].push(row);
  }

  const map = new Map();

  for (const [playerId, groups] of byPlayer.entries()) {
    const cartel = { singles: [], doubles: [] };

    for (const eventType of ["singles", "doubles"]) {
      const sorted = sortLedgerResults(groups[eventType]);
      const countingKeys = new Set(
        sorted.slice(0, 6).map((row) => buildResultKey(row))
      );

      cartel[eventType] = sorted.map((row) => ({
        eventType,
        tournament: cleanText(row.tournament_name),
        category: cleanText(row.category),
        round: normalizeRoundLabel(row.round) || cleanText(row.round),
        date: cleanText(row.start_date),
        points: toNumber(row.points),
        surface: cleanText(row.surface),
        surfaceCode: cleanText(row.surface_code).toUpperCase(),
        surfaceKey: getSurfaceKey(row.surface, row.surface_code),
        source: cleanText(row.source_type) === "live" ? "LIVE" : "",
        counting: countingKeys.has(buildResultKey(row)),
      }));
    }

    map.set(playerId, cartel);
  }

  return map;
}

const ROUND_ORDER = ["R128", "R64", "R32", "R16", "QF", "SF", "F", "W"];

const POINTS_BY_CATEGORY = {
  singles: {
    JGS: { R128: 0, R64: 0, R32: 90, R16: 180, QF: 300, SF: 490, F: 700, W: 1000 },
    J500: { R128: 0, R64: 0, R32: 45, R16: 90, QF: 150, SF: 250, F: 350, W: 500 },
    J300: { R128: 0, R64: 0, R32: 30, R16: 60, QF: 100, SF: 140, F: 210, W: 300 },
    J200: { R128: 0, R64: 0, R32: 18, R16: 36, QF: 60, SF: 100, F: 140, W: 200 },
    J100: { R128: 0, R64: 0, R32: 5, R16: 10, QF: 20, SF: 36, F: 60, W: 100 },
    J60: { R128: 0, R64: 0, R32: 0, R16: 5, QF: 10, SF: 18, F: 36, W: 60 },
    J30: { R128: 0, R64: 0, R32: 0, R16: 2, QF: 5, SF: 9, F: 18, W: 30 },
  },
  doubles: {
    JGS: { R128: 0, R64: 0, R32: 0, R16: 135, QF: 225, SF: 367, F: 525, W: 750 },
    J500: { R128: 0, R64: 0, R32: 0, R16: 67, QF: 112, SF: 187, F: 262, W: 375 },
    J300: { R128: 0, R64: 0, R32: 0, R16: 45, QF: 75, SF: 105, F: 157, W: 225 },
    J200: { R128: 0, R64: 0, R32: 0, R16: 27, QF: 45, SF: 75, F: 105, W: 150 },
    J100: { R128: 0, R64: 0, R32: 0, R16: 7, QF: 15, SF: 27, F: 45, W: 75 },
    J60: { R128: 0, R64: 0, R32: 0, R16: 0, QF: 7, SF: 14, F: 27, W: 45 },
    J30: { R128: 0, R64: 0, R32: 0, R16: 0, QF: 3, SF: 6, F: 13, W: 25 },
  },
};

function parseLiveResult(resultText) {
  const parts = cleanText(resultText).split("|").map((part) => part.trim());
  const pointsText = parts[0] || "";
  const category = parts[2] || "";
  const round = normalizeRoundLabel(parts[3]) || parts[3] || "";

  return {
    points: toNumber(pointsText),
    category,
    round,
  };
}

function normalizeRoundLabel(value) {
  const text = cleanText(value)
    .replace("❌", "")
    .replace("🏆", "W")
    .replace(/^Simples:\s*/i, "")
    .replace(/^Duplas:\s*/i, "")
    .replace(/^Singles\s*/i, "")
    .replace(/^Doubles\s*/i, "")
    .replace(/^Qualy\s*/i, "")
    .trim()
    .toUpperCase();

  if (!text) return "";
  if (/^Q[1-3]$/.test(text) || text === "Q") return text;
  if (/^RR[2-4]$/.test(text)) return text;
  if (text === "RR" || text === "ROUND-ROBIN" || text === "ROUND ROBIN") return "RR";
  if (text === "GROUP" || text.startsWith("GROUP ")) return "RR";
  if (text === "WR" || text === "WINNER" || text === "CHAMPION") return "W";
  if (text === "RU" || text === "RUNNER-UP" || text === "RUNNER UP") return "F";
  if (text === "FINAL" || text === "FINALS" || text === "FINAL ROUND") return "F";
  if (text === "SEMI-FINAL" || text === "SEMI-FINALS" || text === "SEMIFINAL" || text === "SEMIFINALS") return "SF";
  if (text === "QUARTER-FINAL" || text === "QUARTER-FINALS" || text === "QUARTERFINAL" || text === "QUARTERFINALS") return "QF";

  const match = text.match(/\b(R128|R64|R32|R16|QF|SF|F|W)\b/);
  return match ? match[1] : "";
}

function getLiveResultsFromBest(bestResults) {
  return bestResults.filter((item) => item.toUpperCase().includes("LIVE"));
}

function normalizeProjectionRound(value) {
  const normalized = normalizeRoundLabel(value);

  if (normalized && !/^Q\d?$/.test(normalized)) return normalized;

  const text = cleanText(value).trim().toUpperCase();
  if (text === "1ST ROUND" || text === "R1") return "R32";

  return "";
}

function getParticipationRound(participation, eventType) {
  if (!participation) return "";

  const technicalRound =
    eventType === "singles"
      ? cleanText(participation.singlesRound)
      : cleanText(participation.doublesRound);

  if (technicalRound) return technicalRound;

  const summary =
    eventType === "singles"
      ? participation.singlesSummary
      : participation.doublesSummary;

  return normalizeProjectionRound(summary);
}

function getProjectedTotalFromTopSix(bestResults, livePoints, multiplier, targetRawPoints) {
  const parsedResults = bestResults
    .map((item) => ({
      text: item,
      result: parseLiveResult(item),
      isLive: item.toUpperCase().includes("LIVE"),
    }))
    .filter((item) => Number.isFinite(item.result.points));
  const liveIndex = parsedResults.findIndex((item) => item.isLive);
  const currentRawPoints = parsedResults
    .map((item) => item.result.points)
    .sort((a, b) => b - a)
    .slice(0, 6);
  const projectedRawPoints = parsedResults.map((item) => item.result.points);

  if (liveIndex >= 0) {
    projectedRawPoints[liveIndex] = targetRawPoints;
  } else {
    projectedRawPoints.push(targetRawPoints);
  }

  const currentContribution = currentRawPoints.reduce((sum, points) => sum + points, 0);
  const projectedContribution = projectedRawPoints
    .sort((a, b) => b - a)
    .slice(0, 6)
    .reduce((sum, points) => sum + points, 0);

  return livePoints + (projectedContribution - currentContribution) * multiplier;
}

function getProjectedScenario(bestResults, livePoints, eventType, multiplier, participation) {
  const liveItems = getLiveResultsFromBest(bestResults);
  const participationRound = getParticipationRound(participation, eventType);

  if (!liveItems.length && !participationRound) return { nextRound: null, title: null };

  const liveResult = parseLiveResult(liveItems[0]);
  const category = liveResult.category || cleanText(participation?.category) || "JGS";
  const eventPoints = POINTS_BY_CATEGORY[eventType] || POINTS_BY_CATEGORY.singles;
  const categoryPoints = eventPoints[category] || eventPoints.JGS;
  const currentRound = normalizeProjectionRound(liveResult.round) || participationRound;

  const currentIndex = ROUND_ORDER.indexOf(currentRound);
  const nextRound = currentIndex >= 0 && currentIndex < ROUND_ORDER.length - 1
    ? ROUND_ORDER[currentIndex + 1]
    : null;

  const nextRoundScenario = nextRound
    ? {
        eventType,
        targetRound: nextRound,
        projectedTotal: getProjectedTotalFromTopSix(
          bestResults,
          livePoints,
          multiplier,
          categoryPoints[nextRound] || 0
        ),
      }
    : null;

  const titleScenario = currentRound !== "W"
    ? {
        eventType,
        targetRound: "W",
        projectedTotal: getProjectedTotalFromTopSix(
          bestResults,
          livePoints,
          multiplier,
          categoryPoints.W || 0
        ),
      }
    : null;

  return { nextRound: nextRoundScenario, title: titleScenario };
}

function combineProjectedScenarios(singlesScenario, doublesScenario, livePoints) {
  if (!singlesScenario || !doublesScenario) return null;

  const singlesGain = singlesScenario.projectedTotal - livePoints;
  const doublesGain = doublesScenario.projectedTotal - livePoints;
  const sameRound = singlesScenario.targetRound === doublesScenario.targetRound;

  return {
    eventType: "combined",
    targetRound: sameRound
      ? singlesScenario.targetRound
      : `${singlesScenario.targetRound}/${doublesScenario.targetRound}`,
    projectedTotal: livePoints + singlesGain + doublesGain,
  };
}

function getMeaningfulProjectionScenarios(scenarios, livePoints) {
  const meaningful = scenarios.filter(
    (scenario) => scenario && scenario.projectedTotal > livePoints
  );
  const bestIndividualTotal = meaningful
    .filter((scenario) => scenario.eventType !== "combined")
    .reduce((max, scenario) => Math.max(max, scenario.projectedTotal), livePoints);

  return meaningful.filter(
    (scenario) =>
      scenario.eventType !== "combined" ||
      scenario.projectedTotal > bestIndividualTotal
  );
}

function shouldProjectEvent(row, weekParticipationMap, eventType, scenarioType = "nextRound") {
  if (row.total_only) return false;
  const participation = weekParticipationMap.get(cleanText(row.player_id));

  if (!participation) return false;
  if (participation.isFinishedByDate) return false;

  const projectionEligible =
    eventType === "singles"
      ? participation.singlesProjectionEligible
      : participation.doublesProjectionEligible;

  const status =
    eventType === "singles"
      ? cleanText(participation.singlesStatus).toLowerCase()
      : cleanText(participation.doublesStatus).toLowerCase();

  if (status === "round_robin") {
    if (
      eventType === "singles" &&
      participation.singlesRoundRobinGroupComplete &&
      participation.singlesRoundRobinPosition > 1
    ) {
      return false;
    }
    return scenarioType === "title";
  }

  if (!projectionEligible) return false;

  return status === "still_alive_or_champion" || status === "not_started_or_unknown";
}

export function buildDataForHtml(
  rows,
  weekParticipationMap = new Map(),
  pointDetailsMap = new Map(),
  pointCartelMap = new Map()
) {
  return rows.map((row) => {
    const playerId = cleanText(row.player_id);
    const livePoints = toNumber(row.live_points);
    const bestSingles = getBestSingles(row);
    const bestDoubles = getBestDoubles(row);
    const participation = weekParticipationMap.get(playerId);

    return {
    live_rank: toNumber(row.live_rank),
    official_rank: toNumber(row.official_rank),
    rank_change_vs_official: toNumber(row.rank_change_vs_official),

    player_id: playerId,
    player_name: cleanText(row.player_name),
    gender: cleanText(row.gender),
    gender_label: getGenderLabel(row.gender),

    country: cleanText(row.country),
    country_iso2: countryCodeToIso2(row.country),
    country_name: cleanText(row.country_name),
    birth_year: cleanText(row.birth_year),

    official_points: toNumber(row.official_points_for_comparison),
    live_points: livePoints,
    total_only: !!row.total_only,
    points_change_vs_official: toNumber(row.points_change_vs_official),

    singles_points: toNumber(row.singles_points),
    doubles_points_raw: toNumber(row.doubles_points_raw),
    doubles_points_weighted: toNumber(row.doubles_points_weighted),

    has_live_result: cleanText(row.has_live_result),
    has_dropped_result: cleanText(row.has_dropped_result),

    live_rows_available: toNumber(row.live_rows_available),
    live_raw_points_available: toNumber(row.live_raw_points_available),
    live_singles_results_counting: toNumber(row.live_singles_results_counting),
    live_doubles_results_counting: toNumber(row.live_doubles_results_counting),

    dropped_rows_count: toNumber(row.dropped_rows_count),
    dropped_singles_raw: toNumber(row.dropped_singles_raw),
    dropped_doubles_raw: toNumber(row.dropped_doubles_raw),
    estimated_weighted_dropped: toNumber(row.estimated_weighted_dropped),

    best_singles: bestSingles,
    best_doubles: bestDoubles,

    playing_this_week:
      participation || getPlayingThisWeek(row),
    point_details:
      pointDetailsMap.get(playerId) ||
      { live: [], drops: [] },
    point_cartel:
      pointCartelMap.get(playerId) || { singles: [], doubles: [] },

    next_round_scenarios: (() => {
      const singlesScenario = shouldProjectEvent(row, weekParticipationMap, "singles")
        ? getProjectedScenario(bestSingles, livePoints, "singles", 1, participation)
        : { nextRound: null, title: null };
      const doublesScenario = shouldProjectEvent(row, weekParticipationMap, "doubles")
        ? getProjectedScenario(bestDoubles, livePoints, "doubles", 0.25, participation)
        : { nextRound: null, title: null };
      const combinedScenario = combineProjectedScenarios(
        singlesScenario.nextRound,
        doublesScenario.nextRound,
        livePoints
      );

      return getMeaningfulProjectionScenarios([
        singlesScenario.nextRound,
        doublesScenario.nextRound,
        combinedScenario,
      ], livePoints);
    })(),

    title_scenarios: (() => {
      const singlesScenario = shouldProjectEvent(row, weekParticipationMap, "singles", "title")
        ? getProjectedScenario(bestSingles, livePoints, "singles", 1, participation)
        : { nextRound: null, title: null };
      const doublesScenario = shouldProjectEvent(row, weekParticipationMap, "doubles", "title")
        ? getProjectedScenario(bestDoubles, livePoints, "doubles", 0.25, participation)
        : { nextRound: null, title: null };
      const combinedScenario = combineProjectedScenarios(
        singlesScenario.title,
        doublesScenario.title,
        livePoints
      );

      return getMeaningfulProjectionScenarios([
        singlesScenario.title,
        doublesScenario.title,
        combinedScenario,
      ], livePoints);
    })(),

    ranking_date: cleanText(row.ranking_date),
    calculated_at: cleanText(row.calculated_at),
    };
  });
}

function compactPointCartelItem(item) {
  return [
    item.tournament || "",
    item.category || "",
    item.round || "",
    item.date || "",
    Number(item.points || 0),
    item.surface || "",
    item.surfaceCode || "",
    item.surfaceKey || "",
    item.source || "",
    item.counting ? 1 : 0,
  ];
}

function compactPointCartel(cartel = {}) {
  return {
    s: (cartel.singles || []).map(compactPointCartelItem),
    d: (cartel.doubles || []).map(compactPointCartelItem),
  };
}

function detailAsset(chunk) {
  const body = buildPlayerDetailsScript(chunk);
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 20);
  return { fileName: PLAYER_DETAILS_FILE_PREFIX + hash + ".js", body };
}

export function buildDeliveryPayload(data, chunkSize = PLAYER_DETAILS_CHUNK_SIZE) {
  const detailChunks = [];
  const rankingData = data.map((row, index) => {
    const chunkIndex = Math.floor(index / chunkSize);
    if (!detailChunks[chunkIndex]) detailChunks[chunkIndex] = {};
    detailChunks[chunkIndex][row.player_id] = { ...compactPointCartel(row.point_cartel), ...(row.week_games?.length ? { games: row.week_games } : {}) };

    return {
      live_rank: row.live_rank,
      official_rank: row.official_rank,
      rank_change_vs_official: row.rank_change_vs_official,
      player_id: row.player_id,
      player_name: row.player_name,
      gender: row.gender,
      country: row.country,
      country_iso2: row.country_iso2,
      country_name: row.country_name,
      birth_year: row.birth_year,
      official_points: row.official_points,
      live_points: row.live_points,
      points_change_vs_official: row.points_change_vs_official,
      playing_this_week: row.playing_this_week,
      point_details: row.point_details,
      next_round_scenarios: row.next_round_scenarios,
      title_scenarios: row.title_scenarios,
      details_chunk: chunkIndex,
      total_only: row.total_only,
    };
  });

  return { rankingData, detailChunks };
}

function buildPlayerDetailsScript(chunk) {
  return `window.registerRankingDetails(${JSON.stringify(packDetails(chunk))});\n`;
}

function getProgressDrawKey(row) {
  return [
    cleanText(row.tournament_key),
    cleanText(row.player_type_code),
    cleanText(row.match_type_code),
  ].join("|");
}

function hasMaterializedMatchSides(row) {
  const team1 = cleanText(row.team1_player_ids || row.team1_names);
  const team2 = cleanText(row.team2_player_ids || row.team2_names);

  return Boolean(team1 && team2);
}

export function buildTournamentProgress(matches) {
  const progressByKey = new Map();
  const eventsByKey = new Map();

  for (const row of matches) {
    const eventKey = buildEventKey(row);
    if (!eventsByKey.has(eventKey)) eventsByKey.set(eventKey, []);
    eventsByKey.get(eventKey).push(row);
  }

  const eventCompletionByKey = new Map(
    [...eventsByKey.entries()].map(([eventKey, rows]) => [
      eventKey,
      classifyEventCompletion(rows),
    ])
  );
  const completedMainDrawKeys = new Set(
    [...eventCompletionByKey.values()]
      .filter(
        (event) =>
          event.status === "completed" &&
          cleanText(event.event_classification_code).toUpperCase() === "M"
      )
      .map(getProgressDrawKey)
  );

  for (const row of matches) {
    const tournamentKey = cleanText(row.tournament_key);
    const tournamentName = cleanText(row.tournament_name).toLowerCase();
    const key = tournamentKey || tournamentName;
    const resultStatus = cleanText(row.result_status_code).toUpperCase();
    const playStatus = cleanText(row.play_status_code).toUpperCase();
    const winnerSide = cleanText(row.winner_side);
    const event = eventCompletionByKey.get(buildEventKey(row));
    const eventCompleted = event?.status === "completed";
    const irrelevantQualifyingPending =
      event?.status === "pending" &&
      cleanText(event.event_classification_code).toUpperCase() === "Q" &&
      completedMainDrawKeys.has(getProgressDrawKey(event));

    if (!key || resultStatus === "BYE") continue;
    if (!hasMaterializedMatchSides(row) && !winnerSide) continue;

    const rowCompleted =
      eventCompleted ||
      playStatus === "PC" ||
      winnerSide ||
      ["WO", "W/O", "RET", "DEF", "ABD"].includes(resultStatus);

    if (irrelevantQualifyingPending && !rowCompleted) continue;

    if (!progressByKey.has(key)) {
      progressByKey.set(key, { completed: 0, total: 0 });
    }

    const progress = progressByKey.get(key);
    progress.total += 1;

    if (rowCompleted) {
      progress.completed += 1;
    }
  }

  return progressByKey;
}

function groupWeekTournaments(tournaments, matches = []) {
  const map = new Map();
  const progressByKey = buildTournamentProgress(matches);

  function getTournamentDisplayName(name, category) {
    const escapedCategory = category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return name.replace(new RegExp(`^${escapedCategory}\\s+`, "i"), "");
  }

  for (const row of tournaments) {
    const category = cleanText(row.category || row.tournament_category || "OUTROS");
    const name = cleanText(row.tournament_name);
    const tournamentLink = cleanText(row.tournament_link);
    const country = cleanText(row.host_nation_code || row.country || row.hostNationCode);
    const surface = cleanText(row.surface);
    const surfaceCode = cleanText(row.surface_code).toUpperCase();
    const surfaceKey = getSurfaceKey(surface, surfaceCode);
    const tournamentKey = cleanText(row.tournament_key);
    const progress = tournamentKey
      ? progressByKey.get(tournamentKey)
      : progressByKey.get(name.toLowerCase());
    const normalizedProgress = progress || { completed: 0, total: 0 };
    const progressPercent = normalizedProgress.total
      ? Math.round((normalizedProgress.completed / normalizedProgress.total) * 100)
      : 0;

    if (!name) continue;

    if (!map.has(category)) {
      map.set(category, {
        category,
        items: [],
      });
    }

    map.get(category).items.push({
      name,
      displayName: getTournamentDisplayName(name, category),
      tournamentLink,
      country,
      surface,
      surfaceCode,
      surfaceKey,
      completedMatches: normalizedProgress.completed,
      totalMatches: normalizedProgress.total,
      progressPercent,
    });
  }

  return [...map.values()]
    .sort((a, b) => {
      const order = {
        JGS: 1,
        J500: 2,
        J300: 3,
        J200: 4,
        J100: 5,
        J60: 6,
        J30: 7,
      };

      return (order[a.category] || 99) - (order[b.category] || 99);
    })
    .map((group) => ({
      ...group,
      items: group.items.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    }));
}

function getSurfaceKey(surface, surfaceCode = "") {
  const code = cleanText(surfaceCode).toUpperCase();
  const text = cleanText(surface).toLowerCase();

  if (code === "C" || text.includes("clay") || text.includes("saibro")) return "clay";
  if (code === "G" || text.includes("grass") || text.includes("grama")) return "grass";
  if (code === "H" || text.includes("hard") || text.includes("duro")) return "hard";
  if (code === "A" || text.includes("carpet") || text.includes("carpete")) return "carpet";

  return "other";
}

function getStats(rows) {
  const boys = rows.filter((row) => cleanText(row.gender) === "M");
  const girls = rows.filter((row) => cleanText(row.gender) === "F");

  const withLive = rows.filter(
    (row) => cleanText(row.has_live_result) === "true"
  );

  const withDrops = rows.filter(
    (row) => cleanText(row.has_dropped_result) === "true"
  );

  const biggestRise = [...rows]
    .filter((row) => toNumber(row.rank_change_vs_official) > 0)
    .sort(
      (a, b) =>
        toNumber(b.rank_change_vs_official) -
        toNumber(a.rank_change_vs_official)
    )[0];

  const biggestFall = [...rows]
    .filter((row) => toNumber(row.rank_change_vs_official) < 0)
    .sort(
      (a, b) =>
        toNumber(a.rank_change_vs_official) -
        toNumber(b.rank_change_vs_official)
    )[0];

  return {
    total: rows.length,
    boys: boys.length,
    girls: girls.length,
    withLive: withLive.length,
    withDrops: withDrops.length,
    biggestRise,
    biggestFall,
  };
}

export function projectSeasonRows(rows) {
  const season2027 = rows[0]?.ranking_date === "2026-12-28";
  if (season2027) {
    // Keep the official snapshot and its ranks intact. Project only eligible juniors.
    rows = rows.filter(row => Number(row.birth_year) >= 2009).map(row => ({ ...row }));
    for (const gender of ["M", "F"]) {
      const eligible = rows.filter(row => row.gender === gender)
        .sort((a,b) => Number(a.live_rank) - Number(b.live_rank));
      let rank = 0, previous;
      eligible.forEach((row, index) => {
        if (row.live_rank !== previous) rank = index + 1;
        previous = row.live_rank;
        row.live_rank = rank;
        row.rank_change_vs_official = row.official_rank ? Number(row.official_rank) - rank : "";
      });
    }
  }
  return rows;
}

function buildHtml(
  rows,
  weekTournaments,
  weekMatches,
  weekParticipationMap,
  pointDetailsMap,
  pointCartelMap
) {
  rows = projectSeasonRows(rows);
  if (rows[0]?.ranking_date === "2026-12-28") {
    const file = new URL("../data/config/season_2027_supplement.json", import.meta.url);
    const supplement = JSON.parse(readFileSync(file, "utf8"));
    const tracked = new Set(rows.map(r => String(r.player_id)));
    rows = completeRadar(rows, supplement.filter(r => !tracked.has(r.player_id))
      .map(r => ({...r, total_only: true})));
  }
  const fullData = buildDataForHtml(
    rows,
    weekParticipationMap,
    pointDetailsMap,
    pointCartelMap
  );
  const journeys = buildWeekJourneys(weekMatches, fullData, { rankedOnly: true });
  for (const games of journeys.values()) for (const game of games) for (const player of [...game.team, ...game.opponents]) player.iso2 = countryCodeToIso2(player.country);
  for (const row of fullData) row.week_games = journeys.get(row.player_id) || [];
  const { rankingData: data, detailChunks } = buildDeliveryPayload(fullData);
  const stats = getStats(rows);
  const tournamentGroups = groupWeekTournaments(weekTournaments, weekMatches);

  const calculatedAt = rows[0]?.calculated_at || new Date().toISOString();
  const rankingDate = rows[0]?.ranking_date || "";
  const rolloverNotice = buildRolloverNotice(weekTournaments, rankingDate);

  const biggestRise = stats.biggestRise;
  const biggestFall = stats.biggestFall;

  const detailAssets = detailChunks.map(detailAsset);
  const dataJson = JSON.stringify(packRanking(data)).replaceAll("<", "\\u003c");
  const tournamentGroupsJson = JSON.stringify(tournamentGroups);
  const pointsByCategoryJson = JSON.stringify(POINTS_BY_CATEGORY);
  const rolloverNoticeJson = JSON.stringify(rolloverNotice);
  const rolloverNoticeText = rolloverNotice
    ? `Os resultados até ${formatIsoDatePt(rolloverNotice.weekEnd)} já estão considerados nesta projeção; a nova semana começa automaticamente assim que a ITF publicar a base oficial de ${formatIsoDatePt(rolloverNotice.expectedRankingDate)}.`
    : "";

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ITF Juniors Live Ranking</title>
  <meta name="description" content="Ranking juvenil internacional ao vivo com pontos da semana, variações, torneios em andamento e cenários de próxima rodada." />
  <link rel="canonical" href="${SITE_URL}/" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="ITF Juniors Live Ranking" />
  <meta property="og:description" content="Acompanhe o ranking juvenil internacional, resultados da semana e cenários de pontuação." />
  <meta property="og:url" content="${SITE_URL}/" />
  <link rel="icon" href="favicon.png" type="image/png" />
  <script>
    function readPreference(key, fallback) {
      try { return localStorage.getItem(key) || fallback; }
      catch { return fallback; }
    }
    function savePreference(key, value) {
      try { localStorage.setItem(key, value); return true; }
      catch { return false; }
    }
    document.documentElement.dataset.theme = readPreference("itf-live-theme", "light");
  </script>
  <style>
    :root {
      --bg: #f5f8f7;
      --bg-glow: #e7f3ef;
      --bg-bottom: #f9fbfa;
      --panel: rgba(255, 255, 255, 0.94);
      --panel-solid: #ffffff;
      --panel-soft: #f7faf9;
      --text: #142432;
      --muted: #66788a;
      --muted-soft: #8a9aaa;
      --border: #dfe9e6;
      --border-soft: #edf3f1;
      --green-dark: #08756d;
      --green: #12805f;
      --green-soft: #dff7ee;
      --red: #d74855;
      --red-soft: #ffe8eb;
      --yellow: #a66a12;
      --yellow-soft: #fff2d7;
      --blue: #276f9f;
      --blue-soft: #e8f3fb;
      --shadow: 0 18px 50px rgba(26, 45, 57, 0.08);
      --shadow-soft: 0 8px 24px rgba(26, 45, 57, 0.06);
      --radius: 16px;
      --radius-sm: 10px;
    }

    :root[data-theme="dark"] {
      --bg: #101820;
      --bg-glow: #14252b;
      --bg-bottom: #0d141a;
      --panel: rgba(18, 28, 36, 0.94);
      --panel-solid: #121c24;
      --panel-soft: #17242d;
      --text: #e7eef2;
      --muted: #9aacb8;
      --muted-soft: #71838f;
      --border: #2a3a44;
      --border-soft: #21313a;
      --green-dark: #61c6b8;
      --green: #72d5ad;
      --green-soft: rgba(97, 198, 184, 0.16);
      --red: #ff8390;
      --red-soft: rgba(255, 131, 144, 0.15);
      --yellow: #f3c36c;
      --yellow-soft: rgba(243, 195, 108, 0.16);
      --blue: #8cc8f1;
      --blue-soft: rgba(140, 200, 241, 0.16);
      --shadow: 0 18px 50px rgba(0, 0, 0, 0.28);
      --shadow-soft: 0 8px 24px rgba(0, 0, 0, 0.22);
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
      background:
        radial-gradient(circle at top left, rgba(220, 244, 236, 0.84), transparent 32rem),
        linear-gradient(180deg, var(--bg-glow) 0%, var(--bg) 34%, var(--bg-bottom) 100%);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
    }

    :root[data-theme="dark"] body {
      background:
        radial-gradient(circle at top left, rgba(32, 88, 96, 0.42), transparent 32rem),
        linear-gradient(180deg, var(--bg-glow) 0%, var(--bg) 38%, var(--bg-bottom) 100%);
    }

    .page {
      width: min(1760px, calc(100vw - 48px));
      width: min(1760px, calc(100dvw - 48px));
      margin: 0 auto;
      padding: 16px 0 24px;
    }

    .header {
      display: grid;
      grid-template-columns: minmax(0, auto) minmax(0, 1fr) auto;
      gap: 24px;
      align-items: center;
      margin-bottom: 18px;
    }

    .brand-lockup {
      display: grid;
      grid-template-columns: 52px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
    }

    .brand-mark {
      position: relative;
      display: grid;
    }

    .holiday-hat {
      position: absolute;
      top: -26%;
      width: 100%;
      pointer-events: none;
      display: none;
    }

    .holiday-holly {
      display: none;
      position: absolute;
      width: 39px;
      top: -10px;
      right: 3px;
      pointer-events: none;
    }

    .is-christmas .holiday-hat,
    .is-christmas .holiday-holly { display: block; }
    .holiday-break {
      margin: 12px 0 16px; padding: 18px 14px; text-align: center;
      border-radius: 16px; color: #fff; background: linear-gradient(110deg,#06463f,#00685e,#06463f);
      border: 1px solid #c7a55f; font-size: clamp(15px,1.2vw,19px); line-height: 1.45;
    }
    .holiday-break strong { display: block; font-size: clamp(21px,2vw,30px); }
    .holiday-break b { color: #ffe19a; }
    .holiday-break [lang] { display: none; }
    html:lang(pt) .holiday-break [lang="pt-BR"],
    html:lang(en) .holiday-break [lang="en"],
    html:lang(es) .holiday-break [lang="es"] { display: block; }
    .is-christmas .support-invite { position: relative; }
    .is-christmas .support-invite strong { padding-right: 26px; }

    .holiday-lights { display: none; }
    .is-christmas .holiday-lights {
      display: block;
      width: 100%;
      height: 28px;
      pointer-events: none;
    }

    @keyframes holiday-glow {
      from { opacity: .42; }
      to { opacity: 1; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .holiday-lights .bulbs { animation: holiday-glow 2s ease-in-out infinite alternate; }
      .holiday-lights .bulbs:nth-of-type(2) { animation-delay: -2s; }
      .holiday-lights .bulbs:nth-of-type(3) { animation-delay: -1s; }
    }

    .brand-logo {
      width: 52px;
      height: 52px;
      border-radius: 12px;
      object-fit: cover;
      background: #ffffff;
      border: 1px solid rgba(8, 117, 109, 0.14);
      box-shadow: 0 8px 20px rgba(8, 117, 109, 0.12);
    }

    h1 {
      margin: 0;
      max-width: 780px;
      font-size: clamp(32px, 3vw, 42px);
      line-height: 0.98;
      letter-spacing: -0.04em;
      color: var(--green-dark);
      font-weight: 800;
    }

    .creator {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
      color: var(--muted);
      font-weight: 500;
      font-size: 11px;
      line-height: 1.2;
    }

    .creator a {
      color: var(--green-dark);
      text-decoration: none;
      font-weight: 600;
    }

    .primary-nav {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 14px;
      min-width: 0;
      margin: 0;
      padding: 9px 12px;
      overflow-x: auto;
      border-top: 1px solid var(--border-soft);
      border-bottom: 1px solid var(--border-soft);
      scrollbar-width: none;
    }

    .header .primary-nav {
      grid-column: 2;
      grid-row: 1;
    }

    .header .top-controls {
      grid-column: 3;
      grid-row: 1;
    }

    .primary-nav::-webkit-scrollbar {
      display: none;
    }

    .primary-nav a {
      flex: 0 0 auto;
      padding: 3px 0;
      color: var(--green-dark);
      font-size: 10px;
      font-weight: 650;
      line-height: 1;
      text-decoration: none;
      white-space: nowrap;
      transition: color 160ms ease;
    }

    .primary-nav a:hover,
    .primary-nav a:focus-visible {
      color: var(--green-dark);
      outline: none;
    }

    .primary-nav a[aria-current="page"] {
      color: var(--green-dark);
      font-weight: 750;
    }

    .primary-nav .utility-link {
      color: var(--green-dark);
      font-weight: 650;
    }

    .support-invite {
      justify-self: start;
      max-width: 100%;
      padding: 10px 14px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: color-mix(in srgb, var(--green) 4%, var(--panel-solid));
      color: var(--green-dark);
      line-height: 1.3;
    }
    .support-invite strong, .support-invite small { display: block; }
    .support-invite strong { font-size: 15px; }
    .support-invite small { max-width: 49ch; margin-top: 3px; font-size: 12px; line-height: 1.4; color: var(--text); }
    .support-invite-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .support-invite-cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--panel-solid);
      color: var(--green-dark);
      text-decoration: none;
      font-size: 12px;
      font-weight: 700;
    }
    .support-invite-cta:first-child { background: #00655f; border-color: #00655f; color: white; }
    .support-invite-cta:hover, .support-invite-cta:focus-visible { text-decoration: underline; }
    @media (max-width: 820px) {
      .support-invite { justify-self: stretch; }
      .support-invite-cta { flex: 1 1 auto; min-height: 40px; }
    }

    .site-footer {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: center;
      margin-top: 18px;
      color: var(--muted);
      font-size: 10px;
      line-height: 1.4;
    }

    .site-footer a {
      color: var(--green-dark);
      text-decoration: none;
      font-weight: 650;
    }

    .site-footer .report-error-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 7px;
      border: 1px solid var(--border-soft);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.55);
    }

    .site-footer .report-error-link:hover {
      border-color: var(--green-dark);
    }

    ${buildCookieConsentStyles()}

    .floating-report-button {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 45;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 9px 13px;
      border: 1px solid rgba(255, 255, 255, 0.34);
      border-radius: 999px;
      color: #ffffff;
      background: var(--green-dark);
      box-shadow: 0 8px 24px rgba(8, 117, 109, 0.24);
      text-decoration: none;
      font-size: 12px;
      line-height: 1;
      font-weight: 700;
      transition: transform 160ms ease, box-shadow 160ms ease;
    }

    .floating-report-button:hover {
      transform: translateY(-2px);
      box-shadow: 0 11px 28px rgba(8, 117, 109, 0.30);
    }

    .beta {
      display: inline-flex;
      align-items: center;
      min-height: 18px;
      background: rgba(8, 117, 109, 0.1);
      color: var(--green-dark);
      border: 1px solid rgba(8, 117, 109, 0.12);
      border-radius: 999px;
      padding: 2px 7px;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 0.08em;
    }

    .top-controls {
      display: flex;
      gap: 6px;
      padding: 5px;
      background: rgba(255, 255, 255, 0.58);
      border: 1px solid rgba(255, 255, 255, 0.74);
      border-radius: 18px;
      box-shadow: var(--shadow-soft);
      backdrop-filter: blur(18px);
    }

    .mini-control {
      display: grid;
      gap: 3px;
    }

    .mini-control label,
    .filter label {
      font-size: 9px;
      font-weight: 500;
      color: var(--muted);
      letter-spacing: 0.01em;
    }

    select,
    input {
      min-height: 28px;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.9);
      border-radius: 8px;
      padding: 4px 8px;
      font-size: 11px;
      font-weight: 500;
      color: var(--text);
      outline: none;
      box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset;
      transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
    }

    input {
      width: 100%;
    }

    select:focus,
    input:focus {
      border-color: rgba(8, 117, 109, 0.38);
      box-shadow: 0 0 0 4px rgba(8, 117, 109, 0.1);
      background: #ffffff;
    }

    input:disabled {
      color: var(--muted);
      background: rgba(255, 255, 255, 0.62);
    }

    :root[data-theme="dark"] .top-controls,
    :root[data-theme="dark"] .filters {
      background: rgba(18, 28, 36, 0.74);
      border-color: rgba(255, 255, 255, 0.08);
    }

    :root[data-theme="dark"] select,
    :root[data-theme="dark"] input,
    :root[data-theme="dark"] .toggle-button {
      color: var(--text);
      background: rgba(17, 27, 35, 0.9);
      border-color: var(--border);
      box-shadow: 0 1px 0 rgba(255, 255, 255, 0.04) inset;
    }

    :root[data-theme="dark"] select:focus,
    :root[data-theme="dark"] input:focus {
      background: #111b23;
      border-color: rgba(97, 198, 184, 0.48);
      box-shadow: 0 0 0 4px rgba(97, 198, 184, 0.12);
    }

    :root[data-theme="dark"] input:disabled {
      color: var(--muted);
      background: rgba(17, 27, 35, 0.62);
    }

    .filters {
      position: relative;
      z-index: 40;
      display: grid;
      grid-template-columns: minmax(210px, 1.05fr) minmax(140px, 0.62fr) minmax(310px, 1fr) 206px 130px 150px 130px;
      gap: 7px;
      align-items: end;
      margin-bottom: 8px;
      padding: 7px;
      background: rgba(255, 255, 255, 0.62);
      border: 1px solid rgba(255, 255, 255, 0.74);
      border-radius: var(--radius);
      box-shadow: var(--shadow-soft);
      backdrop-filter: blur(18px);
    }

    .rollover-notice {
      display: grid;
      gap: 3px;
      margin: 0 0 10px;
      padding: 10px 12px;
      color: #5f4312;
      background: linear-gradient(135deg, rgba(255, 247, 226, 0.96), rgba(242, 252, 247, 0.94));
      border: 1px solid rgba(203, 147, 42, 0.26);
      border-radius: 12px;
      box-shadow: var(--shadow-soft);
    }

    .rollover-notice strong {
      font-size: 13px;
      line-height: 1.25;
    }

    .rollover-notice span {
      color: #735520;
      font-size: 12px;
      font-weight: 650;
      line-height: 1.35;
    }

    :root[data-theme="dark"] .rollover-notice {
      color: #ffe3a8;
      background: linear-gradient(135deg, rgba(72, 55, 22, 0.72), rgba(24, 46, 43, 0.72));
      border-color: rgba(255, 204, 112, 0.2);
    }

    :root[data-theme="dark"] .rollover-notice span {
      color: #f6d9a0;
    }

    .filter {
      display: grid;
      gap: 3px;
    }

    .country-filter {
      position: relative;
    }

    .country-input-wrap {
      position: relative;
    }

    .country-input-wrap input {
      padding-right: 46px;
    }

    .country-clear {
      position: absolute;
      top: 50%;
      right: 8px;
      transform: translateY(-50%);
      border: 0;
      padding: 2px 4px;
      background: transparent;
      color: var(--muted);
      font-size: 10px;
      font-weight: 800;
      line-height: 1;
      cursor: pointer;
      display: none;
    }

    .country-filter.has-country .country-clear {
      display: inline-flex;
    }

    .country-suggestions {
      position: absolute;
      z-index: 30;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      display: none;
      max-height: 212px;
      overflow-y: auto;
      padding: 4px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--panel-solid);
      box-shadow: var(--shadow);
    }

    .country-filter.suggestions-open .country-suggestions {
      display: grid;
      gap: 3px;
    }

    .country-suggestion {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      border: 0;
      border-radius: 8px;
      padding: 7px 8px;
      background: transparent;
      color: var(--text);
      font-size: 11px;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
    }

    .country-suggestion:hover,
    .country-suggestion:focus {
      background: var(--panel-soft);
      outline: none;
    }

    .country-suggestion-code {
      color: var(--muted);
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.06em;
    }

    .country-no-results {
      padding: 8px;
      color: var(--muted);
      font-size: 10px;
      font-weight: 600;
    }

    .toggle-filter {
      align-self: stretch;
    }

    .segmented-control {
      display: grid;
      grid-template-columns: 1fr 1fr;
      min-height: 28px;
      padding: 3px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: rgba(238, 244, 246, 0.82);
      gap: 3px;
    }

    .segmented-control button {
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--muted);
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      transition: background 160ms ease, color 160ms ease, box-shadow 160ms ease;
    }

    .segmented-control button.active {
      background: #ffffff;
      color: var(--text);
      box-shadow: 0 4px 12px rgba(26, 45, 57, 0.08);
    }

    :root[data-theme="dark"] .segmented-control {
      background: rgba(255, 255, 255, 0.05);
      border-color: var(--border);
    }

    :root[data-theme="dark"] .segmented-control button.active {
      background: rgba(255, 255, 255, 0.1);
    }

    .language-toggle {
      grid-template-columns: repeat(3, minmax(max-content, 1fr));
      width: max-content;
      flex: 0 0 auto;
    }

    .language-toggle button {
      min-width: max-content;
      padding: 5px 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }

    .language-flag {
      display: block;
      width: 16px;
      height: 11px;
      flex: 0 0 auto;
      overflow: hidden;
      border-radius: 2px;
      box-shadow: 0 0 0 1px rgba(26, 45, 57, 0.12);
    }

    .ranking-mode-control {
      grid-template-columns: minmax(76px, 1.1fr) minmax(60px, 0.9fr) minmax(54px, 0.75fr) minmax(54px, 0.75fr);
    }

    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .toggle-button {
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 7px;
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 4px 8px;
      background: rgba(255, 255, 255, 0.9);
      color: var(--muted);
      font-size: 10px;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset;
    }

    .toggle-button { position: relative; }
    .toggle-button input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      pointer-events: none;
    }

    .toggle-track {
      width: 25px;
      height: 14px;
      border-radius: 999px;
      background: #d7e0df;
      position: relative;
      flex: 0 0 auto;
      transition: background 160ms ease;
    }

    .toggle-track::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.18);
      transition: transform 160ms ease;
    }

    .toggle-button input:checked + .toggle-track {
      background: var(--green-dark);
    }

    .toggle-button input:checked + .toggle-track::after {
      transform: translateX(11px);
    }

    .toggle-button:has(input:checked) {
      color: var(--text);
      border-color: rgba(8, 117, 109, 0.25);
      background: rgba(255, 255, 255, 0.96);
    }

    @keyframes weekly-filter-attention {
      0%,
      68%,
      100% {
        box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset, 0 0 0 0 rgba(8, 117, 109, 0);
      }

      76% {
        box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset, 0 0 0 4px rgba(8, 117, 109, 0.30), 0 0 14px rgba(8, 117, 109, 0.18);
      }

      86% {
        box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset, 0 0 0 9px rgba(8, 117, 109, 0), 0 0 18px rgba(8, 117, 109, 0);
      }
    }

    .weekly-only .toggle-button {
      animation: weekly-filter-attention 6s ease-in-out infinite;
    }

    :root[data-theme="dark"] .toggle-button:has(input:checked) {
      border-color: rgba(97, 198, 184, 0.36);
      background: rgba(25, 42, 50, 0.96);
    }

    @media (prefers-reduced-motion: reduce) {
      .weekly-only .toggle-button {
        animation: none;
      }
    }

    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 260px;
      gap: 8px;
      align-items: start;
    }

    .ranking-card,
    .side-card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      overflow: hidden;
      backdrop-filter: blur(18px);
    }

    .ranking-card-header {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 5px 10px;
      padding: 7px 8px;
      border-bottom: 1px solid var(--border-soft);
    }

    .table-scroll-wrap {
      width: 100%;
      overflow-x: auto;
    }

    .formula {
      color: var(--muted);
      font-size: 9px;
      line-height: 1.1;
      white-space: nowrap;
    }

    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 10px;
    }

    thead {
      background: rgba(247, 250, 249, 0.92);
    }

    :root[data-theme="dark"] thead {
      background: rgba(23, 36, 45, 0.92);
    }

    th {
      text-align: left;
      color: var(--muted);
      font-size: 9px;
      line-height: 1.05;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      padding: 5px 5px;
      border-bottom: 1px solid var(--border-soft);
      font-weight: 700;
      white-space: nowrap;
    }

    .sort-header {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      border: 0;
      padding: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      text-transform: inherit;
      letter-spacing: inherit;
      cursor: pointer;
    }

    .sort-header:hover,
    .sort-header.active {
      color: var(--green-dark);
    }

    .sort-indicator {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 10px;
      height: 10px;
      border-radius: 999px;
      background: rgba(8, 117, 109, 0.08);
      color: var(--green-dark);
      font-size: 7px;
      line-height: 1;
      opacity: 0.36;
    }

    .sort-header.active .sort-indicator {
      opacity: 1;
    }

    td {
      padding: 3px 5px;
      border-bottom: 1px solid var(--border-soft);
      vertical-align: middle;
      line-height: 1.05;
    }

    tbody tr {
      cursor: pointer;
      transition: background 140ms ease, box-shadow 140ms ease;
    }

    tbody tr:nth-child(even) {
      background: rgba(18, 60, 74, 0.018);
    }

    tbody tr:hover {
      background: rgba(235, 247, 243, 0.56);
    }

    tbody tr.selected {
      background: rgba(224, 244, 237, 0.82);
      box-shadow: 4px 0 0 var(--green-dark) inset;
    }

    .load-more-rows {
      display: block;
      width: calc(100% - 16px);
      margin: 8px;
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--panel-soft);
      color: var(--green-dark);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }

    .load-more-rows:hover {
      border-color: var(--green-dark);
      background: var(--green-soft);
    }

    .load-more-rows[hidden] {
      display: none;
    }

    :root[data-theme="dark"] tbody tr:nth-child(even) {
      background: rgba(255, 255, 255, 0.018);
    }

    :root[data-theme="dark"] tbody tr:hover {
      background: rgba(97, 198, 184, 0.08);
    }

    :root[data-theme="dark"] tbody tr.selected {
      background: rgba(97, 198, 184, 0.14);
    }

    .rank {
      font-size: 13px;
      font-weight: 700;
      line-height: 1;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
    }

    .rank-meta {
      margin-top: 2px;
      color: var(--muted);
      font-size: 8px;
      font-weight: 500;
      line-height: 1.05;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    .rank-change {
      display: inline-flex;
      min-width: 18px;
      justify-content: center;
      align-items: center;
      border-radius: 999px;
      padding: 1px 4px;
      font-size: 8px;
      font-weight: 700;
      margin-left: 4px;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }

    .up {
      background: var(--green-soft);
      color: var(--green);
    }

    .down {
      background: var(--red-soft);
      color: var(--red);
    }

    .same {
      background: #edf2f5;
      color: var(--muted);
    }

    .player {
      min-width: 170px;
    }

    .player-name {
      display: flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      line-height: 1.08;
      font-size: 11px;
      letter-spacing: -0.01em;
      word-break: normal;
      overflow-wrap: anywhere;
    }

    .country-flag {
      width: 16px;
      height: 11px;
      border-radius: 2px;
      box-shadow: 0 0 0 1px rgba(20, 36, 50, 0.14), 0 4px 10px rgba(20, 36, 50, 0.08);
      flex: 0 0 auto;
      object-fit: cover;
    }

    .player-meta {
      margin-top: 4px;
      color: var(--muted);
      font-size: 10px;
      font-weight: 400;
      line-height: 1.25;
    }

    .points {
      font-weight: 700;
      color: var(--text);
      font-size: 11px;
      white-space: nowrap;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
    }

    .points-cell {
      min-width: 156px;
    }

    .points-main {
      display: flex;
      align-items: center;
      gap: 3px;
      flex-wrap: wrap;
    }

    .points-balance {
      display: inline-flex;
      align-items: center;
      min-height: 14px;
      border-radius: 999px;
      padding: 1px 4px;
      font-size: 8px;
      font-weight: 700;
      line-height: 1;
      white-space: nowrap;
      border: 1px solid transparent;
      font-variant-numeric: tabular-nums;
    }

    .points-balance.positive {
      color: #087047;
      background: #e4f8ed;
      border-color: #b9ecd0;
    }

    .points-balance.negative {
      color: #b42334;
      background: #ffe8eb;
      border-color: #ffc6ce;
    }

    .points-balance.neutral {
      color: var(--muted);
      background: #edf2f5;
      border-color: #dbe5ea;
    }

    :root[data-theme="dark"] .points-balance.positive {
      color: var(--green);
      background: var(--green-soft);
      border-color: rgba(114, 213, 173, 0.26);
    }

    :root[data-theme="dark"] .points-balance.negative {
      color: var(--red);
      background: var(--red-soft);
      border-color: rgba(255, 131, 144, 0.28);
    }

    :root[data-theme="dark"] .points-balance.neutral,
    :root[data-theme="dark"] .same {
      color: var(--muted);
      background: rgba(255, 255, 255, 0.06);
      border-color: var(--border);
    }

    .points-info-button {
      margin-top: 0;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.78);
      color: var(--green-dark);
      border-radius: 999px;
      width: 16px;
      height: 16px;
      padding: 0;
      font-size: 8px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      box-shadow: none;
      opacity: 1;
      transform: translateY(0);
      transition: border-color 140ms ease, background 140ms ease;
    }

    .points-info-button:hover,
    .points-info-button.active {
      background: #ffffff;
      border-color: rgba(8, 117, 109, 0.26);
    }

    :root[data-theme="dark"] .points-info-button {
      background: rgba(17, 27, 35, 0.82);
    }

    :root[data-theme="dark"] .points-info-button:hover,
    :root[data-theme="dark"] .points-info-button.active {
      background: rgba(25, 42, 50, 0.96);
      border-color: rgba(97, 198, 184, 0.34);
    }

    .points-detail {
      margin-top: 4px;
      padding: 5px 6px;
      border: 1px solid var(--border-soft);
      border-radius: var(--radius-sm);
      background: rgba(247, 250, 249, 0.82);
      color: var(--text);
      max-width: 100%;
      box-sizing: border-box;
      overflow-wrap: anywhere;
    }

    :root[data-theme="dark"] .points-detail {
      background: rgba(17, 27, 35, 0.86);
    }

    .points-detail-row td {
      padding-top: 0;
      padding-bottom: 8px;
    }

    .points-detail-row .points-detail {
      margin-top: 0;
    }

    .points-detail-section + .points-detail-section {
      margin-top: 4px;
    }

    .points-detail-title {
      color: var(--muted);
      font-size: 8px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .points-detail-line {
      margin-top: 2px;
      font-size: 8px;
      line-height: 1.14;
      color: #3d5264;
      overflow-wrap: anywhere;
    }

    .points-detail-impact {
      font-weight: 700;
      white-space: nowrap;
    }

    .small {
      color: var(--muted);
      font-size: 8px;
      line-height: 1.12;
    }

    .journey-trigger { background: none; border: 0; padding: 2px; color: inherit; font: inherit; cursor: pointer; text-align: left; border-radius: 5px; }
    .journey-trigger:hover, .journey-trigger:focus-visible { outline: 2px solid var(--muted); outline-offset: 2px; }
    #journeyDialog { width: min(400px, calc(100vw - 28px)); max-height: 85dvh; box-sizing: border-box; border: 1px solid var(--border); border-radius: 22px; padding: 28px; background: var(--panel-solid, var(--panel)); color: var(--text); box-shadow: 0 24px 80px rgba(0,0,0,.2); }
    #journeyDialog::backdrop { background: rgba(12,24,28,.45); backdrop-filter: blur(4px); }
    .journey-close { position: absolute; right: 16px; top: 16px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; border: 0; background: var(--panel-soft); color: var(--muted); font-size: 22px; cursor: pointer; }
    .journey-close:hover { color: var(--text); background: var(--border); }
    #journeyTitle { font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin: 0 32px 8px 0; }
    .journey-athlete { display: block; font-size: 22px; font-weight: 700; letter-spacing: -.035em; line-height: 1.2; padding-right: 16px; margin-bottom: 24px; }
    #journeyContent h3 { font-size: 11px; font-weight: 600; color: var(--muted); margin: 20px 0 10px; }
    .journey-game { padding: 16px; border: 1px solid var(--border); border-radius: 14px; line-height: 1.5; }
    .journey-meta { color: var(--text); font-size: 11px; font-weight: 700; margin-bottom: 14px; display: flex; flex-wrap: wrap; justify-content: flex-start; align-items: baseline; gap: 4px 6px; }
    .journey-round::before { content: "·"; margin-right: 6px; }
    .journey-round { font-weight: 700; text-align: right; color: var(--text); }
    .journey-event + .journey-event { margin-top: 28px; padding-top: 8px; border-top: 1px solid var(--border); }
    .journey-order { font-size: 10px; color: var(--muted); margin: -4px 0 16px; }
    .journey-timeline { border-left: 1px solid var(--border); padding-left: 14px; margin-left: 3px; }
    .journey-stage { position: relative; margin-bottom: 16px; }
    .journey-stage:last-child { margin-bottom: 0; }
    .journey-stage::before { content: ''; position: absolute; left: -18px; top: 20px; width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
    .journey-stage-label { display: block; margin-bottom: 7px; font-size: 10px; color: var(--muted); font-weight: 600; }
    .journey-match-line { display: grid; gap: 0; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .journey-match-side { display: grid; gap: 8px; min-width: 0; }
    .journey-inline-player { display: grid; grid-template-columns: 18px minmax(0, 1fr); align-items: baseline; column-gap: 9px; font-weight: 400; }
    .journey-inline-player > strong, .journey-inline-player > span:not(.journey-inline-rank) { grid-column: 2; min-width: 0; }
    .journey-inline-player strong { font-weight: 700; }
    .journey-inline-player .country-flag { display: inline-block; width: 18px; height: 13px; object-fit: cover; align-self: start; margin-top: 3px; grid-column: 1; }
    .journey-inline-rank { color: var(--muted); font-size: 11px; font-weight: 400; white-space: nowrap; }
    .journey-connector, .journey-pair-divider { color: var(--muted); font-weight: 400; }
    .journey-connector { display: block; margin: 7px 0 7px 27px; font-size: 10px; line-height: 1; }
    .journey-pair-divider { display: none; }
    .journey-match-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
    .journey-match-footer:empty { display: none; }
    .journey-inline-score { display: inline-block; margin: 0; padding: 5px 12px; border-radius: 8px; background: var(--panel-soft); border: 1px solid var(--border); color: var(--text); font-size: 16px; font-weight: 750; line-height: 1.5; font-variant-numeric: tabular-nums; }
    .journey-player { display: flex; align-items: baseline; gap: 8px; padding: 4px 0; }
    .journey-player-name { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
    .journey-country { font-size: 10px; letter-spacing: .04em; color: var(--muted); }
    .journey-rank { min-width: 33px; text-align: right; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .journey-versus { display: flex; align-items: center; gap: 8px; font-size: 9px; color: var(--muted); margin: 8px 0; }
    .journey-versus::after { content: ''; flex: 1; height: 1px; background: var(--border); }
    .journey-score { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
    .journey-score:empty { display: none; }
    .journey-score strong { font-size: 18px; font-weight: 650; letter-spacing: .02em; font-variant-numeric: tabular-nums; }
    .journey-result { font-size: 11px; color: var(--muted); }
    .journey-result.win { color: var(--green, #18745a); }
    #journeyDialog details { margin-top: 12px; }
    #journeyDialog summary { cursor: pointer; font-size: 11px; color: var(--muted); padding: 8px 0; }
    #journeyDialog summary:hover { color: var(--text); }
    #journeyDialog details .journey-game { margin-top: 10px; }
    .journey-projection { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 20px 0 0; padding: 14px 16px; border-radius: 12px; background: var(--panel-soft); color: var(--muted); font-size: 12px; }
    .journey-projection strong { color: var(--text); font-size: 18px; }
    @media (max-width: 480px) { #journeyDialog { padding: 22px 18px; } .journey-athlete { font-size: 20px; } .journey-game { padding: 14px 12px; } }
    .week-cell {
      min-width: 160px;
      font-weight: 600;
      line-height: 1.04;
      letter-spacing: -0.01em;
      word-break: normal;
      overflow-wrap: anywhere;
    }

    .week-tournament {
      display: flex;
      align-items: flex-start;
      gap: 4px;
    }

    .tournament-name {
      color: var(--cat-color, var(--text));
      font-weight: 700;
    }

    .week-tournament .tournament-name,
    .result-title.tournament-name {
      color: var(--cat-color, var(--text));
    }

    .week-sub {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 2px;
      color: var(--muted);
      font-size: 9px;
      font-weight: 500;
      line-height: 1.12;
    }

    .week-result-item {
      color: var(--muted);
      white-space: nowrap;
    }

    .week-result-item strong {
      color: var(--cat-color, var(--text));
      font-weight: 600;
    }

    .week-result-item.title strong {
      font-weight: 700;
    }

    .week-result-item.title {
      font-weight: 700;
    }

    .week-result-item.eliminated strong {
      color: var(--muted);
    }

    .projection-list {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 2px;
      min-width: 0;
      max-width: none;
      line-height: 1;
    }

    .projection-item {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      min-height: 16px;
      padding: 1px 4px;
      border: 1px solid var(--cat-border, var(--border));
      border-radius: 999px;
      background: var(--cat-soft, rgba(247, 250, 249, 0.9));
      color: var(--cat-color, var(--text));
      font-size: 8.5px;
      font-weight: 600;
      white-space: nowrap;
      flex: 0 0 auto;
    }

    .projection-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 8px;
      font-weight: 700;
      line-height: 1;
    }

    .projection-main {
      color: var(--cat-color, var(--text));
      font-weight: 700;
    }

    .projection-points {
      color: var(--muted);
      font-weight: 600;
    }

    .projection-item .trophy {
      font-size: 12px;
      line-height: 0.8;
      vertical-align: -1px;
    }

    .week-result-separator {
      color: var(--muted-soft);
    }

    .week-result-item .out {
      color: var(--red);
      font-weight: 700;
      font-size: 13px;
      line-height: 0.8;
    }

    .week-result-item .trophy {
      font-size: 13px;
      line-height: 0.8;
      vertical-align: -1px;
    }

    .dash {
      color: var(--muted);
    }

    .status-pill {
      display: inline-flex;
      border-radius: 999px;
      padding: 1px 4px;
      font-size: 8px;
      font-weight: 700;
      margin-right: 4px;
      white-space: nowrap;
      letter-spacing: 0.04em;
    }

    .live {
      background: var(--green-soft);
      color: var(--green);
    }

    .drop {
      background: var(--yellow-soft);
      color: var(--yellow);
    }

    .new {
      background: var(--blue-soft);
      color: var(--blue);
    }

    .category-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 28px;
      height: 14px;
      border-radius: 999px;
      padding: 1px 5px;
      font-size: 8px;
      font-weight: 700;
      line-height: 1;
      white-space: nowrap;
      color: var(--cat-color, var(--green-dark));
      background: var(--cat-bg, var(--green-soft));
      border: 1px solid var(--cat-border, rgba(8, 117, 109, 0.14));
    }

    .cat-jgs,
    .cat-j500,
    .cat-j300,
    .cat-j200,
    .cat-j100,
    .cat-j60,
    .cat-j30 {
      --cat-color: #4f5f6b;
      --cat-bg: rgba(247, 250, 249, 0.9);
      --cat-soft: rgba(247, 250, 249, 0.9);
      --cat-border: rgba(79, 95, 107, 0.22);
    }

    :root[data-theme="dark"] .cat-jgs,
    :root[data-theme="dark"] .cat-j500,
    :root[data-theme="dark"] .cat-j300,
    :root[data-theme="dark"] .cat-j200,
    :root[data-theme="dark"] .cat-j100,
    :root[data-theme="dark"] .cat-j60,
    :root[data-theme="dark"] .cat-j30 {
      --cat-color: var(--muted);
      --cat-bg: rgba(255, 255, 255, 0.05);
      --cat-soft: rgba(255, 255, 255, 0.05);
      --cat-border: rgba(255, 255, 255, 0.12);
    }

    .surface-clay {
      --cat-color: #e87822;
      --cat-bg: rgba(232, 120, 34, 0.13);
      --cat-soft: rgba(232, 120, 34, 0.13);
      --cat-border: rgba(232, 120, 34, 0.42);
    }

    .surface-grass {
      --cat-color: #2f9b57;
      --cat-bg: rgba(47, 155, 87, 0.13);
      --cat-soft: rgba(47, 155, 87, 0.13);
      --cat-border: rgba(47, 155, 87, 0.42);
    }

    .surface-hard {
      --cat-color: #2569a8;
      --cat-bg: rgba(37, 105, 168, 0.13);
      --cat-soft: rgba(37, 105, 168, 0.13);
      --cat-border: rgba(37, 105, 168, 0.42);
    }

    .surface-carpet,
    .surface-other {
      --cat-color: #8a56c5;
      --cat-bg: rgba(138, 86, 197, 0.13);
      --cat-soft: rgba(138, 86, 197, 0.13);
      --cat-border: rgba(138, 86, 197, 0.42);
    }

    :root[data-theme="dark"] .surface-clay {
      --cat-color: #e87822;
      --cat-bg: rgba(232, 120, 34, 0.18);
      --cat-soft: rgba(232, 120, 34, 0.16);
      --cat-border: rgba(232, 120, 34, 0.46);
    }

    :root[data-theme="dark"] .surface-grass {
      --cat-color: #2f9b57;
      --cat-bg: rgba(47, 155, 87, 0.18);
      --cat-soft: rgba(47, 155, 87, 0.16);
      --cat-border: rgba(47, 155, 87, 0.46);
    }

    :root[data-theme="dark"] .surface-hard {
      --cat-color: #2569a8;
      --cat-bg: rgba(37, 105, 168, 0.2);
      --cat-soft: rgba(37, 105, 168, 0.18);
      --cat-border: rgba(37, 105, 168, 0.5);
    }

    :root[data-theme="dark"] .surface-carpet,
    :root[data-theme="dark"] .surface-other {
      --cat-color: #8a56c5;
      --cat-bg: rgba(138, 86, 197, 0.2);
      --cat-soft: rgba(138, 86, 197, 0.18);
      --cat-border: rgba(138, 86, 197, 0.5);
    }

    .side {
      display: grid;
      gap: 7px;
    }

    .side-card h3 {
      margin: 0 0 6px;
      font-size: 12px;
      letter-spacing: -0.03em;
      line-height: 1.2;
      font-weight: 700;
    }

    .side-card {
      padding: 7px;
    }

    .profile-modal {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(15, 23, 32, 0.48);
      backdrop-filter: blur(6px);
    }

    .profile-modal.open {
      display: flex;
    }

    .profile-dialog {
      width: min(1040px, 100%);
      max-height: min(88vh, 760px);
      padding: 12px;
      overflow: auto;
      overscroll-behavior: contain;
    }

    .profile-dialog-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 7px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--border-soft);
    }

    .profile-dialog-header h3 {
      margin: 0;
    }

    .modal-close-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.8);
      color: var(--text);
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
    }

    .modal-close-button:hover {
      border-color: rgba(8, 117, 109, 0.26);
      color: var(--green-dark);
      background: #ffffff;
    }

    :root[data-theme="dark"] .modal-close-button {
      background: rgba(17, 27, 35, 0.82);
    }

    :root[data-theme="dark"] .modal-close-button:hover {
      background: rgba(25, 42, 50, 0.96);
      border-color: rgba(97, 198, 184, 0.34);
    }

    .tournament-group {
      margin-top: 4px;
      padding: 8px 0 2px;
      border-top: 1px solid rgba(102, 120, 138, 0.24);
    }

    .tournament-group:first-child {
      margin-top: 0;
      border-top: 0;
      padding-top: 0;
    }

    :root[data-theme="dark"] .tournament-group {
      border-top-color: rgba(154, 172, 184, 0.28);
    }

    .tournament-category-head {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 5px;
    }

    .tournament-category-head::before,
    .tournament-category-head::after {
      content: "";
      flex: 1;
      height: 1px;
      background: var(--border-soft);
    }

    .tournament-color-legend {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
      margin: 5px 0 8px;
      color: var(--muted);
      font-size: 8px;
      font-weight: 600;
      line-height: 1.1;
    }

    .tournament-color-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }

    .tournament-color-dot {
      width: 7px;
      height: 7px;
      flex: 0 0 7px;
      border-radius: 999px;
      background: var(--cat-color, var(--muted));
      box-shadow: 0 0 0 1px var(--cat-border, var(--border));
    }

    .tournament-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      font-size: 9px;
      line-height: 1.18;
      font-weight: 500;
    }

    .tournament-progress-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      min-width: 0;
    }

    .tournament-progress-track {
      width: 100%;
      height: 3px;
      margin-top: 4px;
      overflow: hidden;
      border-radius: 999px;
      background: rgba(102, 120, 138, 0.15);
    }

    .tournament-progress-fill {
      height: 100%;
      border-radius: inherit;
      background: rgba(102, 120, 138, 0.58);
      transition: width 220ms ease;
    }

    .tournament-progress-value {
      color: var(--muted-soft);
      font-size: 7px;
      line-height: 1;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }

    .tournament-progress-item {
      min-width: 0;
      padding: 5px 6px;
      border: 1px solid var(--border-soft);
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.42);
    }

    .tournament-progress-item.is-complete {
      border-color: rgba(102, 120, 138, 0.26);
      background: rgba(248, 250, 252, 0.74);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.36);
    }

    :root[data-theme="dark"] .tournament-progress-item {
      background: rgba(255, 255, 255, 0.025);
    }

    :root[data-theme="dark"] .tournament-progress-item.is-complete {
      border-color: rgba(154, 172, 184, 0.3);
      background: rgba(255, 255, 255, 0.055);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.025);
    }

    .tournament-progress-item.is-complete .tournament-progress-fill {
      background: rgba(74, 85, 99, 0.72);
    }

    .tournament-progress-item.is-complete .tournament-progress-value {
      color: rgba(74, 85, 99, 0.82);
      letter-spacing: 0.01em;
    }

    :root[data-theme="dark"] .tournament-progress-item.is-complete .tournament-progress-value {
      color: rgba(214, 224, 230, 0.76);
    }

    .week-tournament-name {
      display: block;
      min-width: 0;
      padding: 0;
      overflow: hidden;
      background: transparent;
      border: 0;
      color: var(--cat-color, var(--muted));
      font-weight: 600;
      line-height: 1.1;
      text-decoration: none;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    :root[data-theme="dark"] .week-tournament-name {
      background: transparent;
      border-color: transparent;
    }

    .profile-empty {
      color: var(--muted);
      line-height: 1.15;
      font-size: 10px;
      padding: 1px 0;
    }

    .profile-head {
      display: flex;
      gap: 8px;
      align-items: center;
      margin-bottom: 8px;
    }

    .profile-flag {
      display: flex;
      align-items: center;
      padding-top: 2px;
    }

    .profile-flag .country-flag {
      width: 22px;
      height: 15px;
    }

    .profile-name {
      font-size: 16px;
      font-weight: 700;
      line-height: 1.25;
      letter-spacing: -0.02em;
    }

    .profile-meta {
      margin-top: 2px;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.08;
    }

    .profile-line {
      font-size: 9px;
      color: var(--muted);
      line-height: 1.14;
      margin-bottom: 4px;
    }

    .profile-line strong {
      color: var(--text);
    }

    .profile-section {
      margin-top: 9px;
    }

    .profile-section-title {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      font-size: 10px;
      font-weight: 700;
      margin-bottom: 3px;
      letter-spacing: -0.01em;
    }

    .profile-section-meta {
      color: var(--muted);
      font-size: 8px;
      font-weight: 500;
      white-space: nowrap;
    }

    .profile-overview {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
      align-items: stretch;
      margin: 8px 0 10px;
    }

    .profile-overview.single {
      grid-template-columns: 1fr;
    }

    .profile-overview-card {
      border: 1px solid var(--border-soft);
      border-radius: var(--radius-sm);
      padding: 10px;
      background: rgba(247, 250, 249, 0.58);
      min-width: 0;
    }

    :root[data-theme="dark"] .profile-overview-card {
      background: rgba(17, 27, 35, 0.52);
    }

    .cartel-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 12px;
      align-items: start;
      margin-top: 10px;
    }

    .cartel-grid .profile-section {
      min-width: 0;
      margin-top: 0;
    }

    .surface-chart {
      display: grid;
      grid-template-columns: 136px minmax(0, 1fr);
      gap: 16px;
      align-items: center;
      padding: 8px 0 2px;
    }

    .surface-donut {
      width: 128px;
      height: 128px;
      border-radius: 50%;
      background: conic-gradient(var(--border) 0 360deg);
      position: relative;
      box-shadow: 0 0 0 1px var(--border-soft) inset;
    }

    .surface-donut::after {
      content: "";
      position: absolute;
      inset: 33px;
      border-radius: 50%;
      background: var(--panel-solid);
      box-shadow: 0 0 0 1px var(--border-soft);
    }

    :root[data-theme="dark"] .surface-donut::after {
      background: var(--panel-solid);
    }

    .surface-legend {
      display: grid;
      grid-template-columns: 1fr;
      gap: 7px;
      min-width: 0;
    }

    .surface-legend-item {
      display: grid;
      grid-template-columns: 10px minmax(0, 1fr);
      gap: 6px;
      align-items: center;
      min-width: 0;
      font-size: 10px;
      line-height: 1.16;
      color: var(--muted);
    }

    .surface-legend-swatch {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--surface-color);
      box-shadow: 0 0 0 1px rgba(20, 36, 50, 0.08);
    }

    .surface-legend-label {
      white-space: normal;
    }

    .surface-legend-label strong {
      color: var(--text);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }

    .simulator {
      display: grid;
      gap: 8px;
    }

    .simulator-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
    }

    .simulator-field {
      display: grid;
      gap: 2px;
    }

    .simulator-field label {
      color: var(--muted);
      font-size: 9px;
      font-weight: 700;
    }

    .simulator-result {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      min-height: 20px;
      color: var(--muted);
      font-size: 10px;
      line-height: 1.1;
    }

    .simulator-pill {
      display: inline-flex;
      align-items: center;
      border-radius: 999px;
      padding: 2px 6px;
      background: rgba(8, 117, 109, 0.08);
      color: var(--green-dark);
      border: 1px solid rgba(8, 117, 109, 0.14);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    :root[data-theme="dark"] .simulator-pill {
      background: rgba(97, 198, 184, 0.12);
      border-color: rgba(97, 198, 184, 0.22);
    }

    .result-list {
      display: grid;
      gap: 2px;
    }

    .result-card {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 6px;
      min-height: 26px;
      border-left: 2px solid transparent;
      border-bottom: 1px solid var(--border-soft);
      padding: 3px 2px 3px 5px;
      font-size: 9px;
      line-height: 1.08;
    }

    .result-card.counting {
      border-left-color: var(--green-dark);
      background: linear-gradient(90deg, rgba(8, 117, 109, 0.06), transparent 34%);
    }

    .result-card.not-counting {
      opacity: 0.58;
    }

    :root[data-theme="dark"] .result-card {
      border-bottom-color: var(--border-soft);
    }

    :root[data-theme="dark"] .result-card.counting {
      border-left-color: var(--green-dark);
      background: linear-gradient(90deg, rgba(97, 198, 184, 0.1), transparent 34%);
    }

    :root[data-theme="dark"] .result-card.not-counting {
      background: transparent;
    }

    .result-main {
      display: flex;
      align-items: flex-start;
      gap: 5px;
      min-width: 0;
    }

    .result-title {
      font-weight: 600;
      line-height: 1.08;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .result-heading {
      display: flex;
      align-items: flex-start;
      gap: 4px;
    }

    .result-category-scope {
      display: contents;
    }

    .result-card.not-counting .result-title {
      font-weight: 500;
    }

    .result-points {
      font-weight: 700;
      color: var(--green-dark);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      text-align: right;
    }

    .result-meta {
      margin-top: 1px;
      color: var(--muted);
      font-size: 8px;
      line-height: 1.05;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .result-status-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      margin-top: 4px;
      background: var(--border);
      flex: 0 0 auto;
    }

    .result-card.counting .result-status-dot {
      background: var(--green-dark);
    }

    .result-status {
      float: right;
      color: var(--muted);
      text-transform: uppercase;
      font-size: 8px;
      font-weight: 700;
      border-radius: 999px;
      background: #edf4f2;
      padding: 1px 5px;
    }

    :root[data-theme="dark"] .result-status {
      background: rgba(255, 255, 255, 0.06);
    }

    .result-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      padding: 1px 3px;
      font-size: 8px;
      font-weight: 500;
      white-space: nowrap;
      color: color-mix(in srgb, var(--cat-color, var(--muted)) 72%, var(--muted));
      background: transparent;
      border: 1px solid color-mix(in srgb, var(--cat-border, var(--border)) 60%, transparent);
    }

    .result-card.not-counting .result-badge {
      color: var(--muted);
      background: transparent;
      border-color: var(--border-soft);
    }

    .summary-row {
      color: var(--muted);
      font-size: 9px;
      display: flex;
      gap: 5px;
      align-items: baseline;
      white-space: nowrap;
    }

    .summary-row strong {
      color: var(--text);
    }

    .table-hint {
      flex-basis: 100%;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      width: fit-content;
      max-width: 100%;
      color: var(--muted);
      font-size: 9.5px;
      line-height: 1.25;
      font-weight: 600;
      padding: 2px 0;
    }

    .table-hint::before {
      content: "";
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--green-dark);
      flex: 0 0 auto;
    }

    .table-scroll-hint {
      display: none;
    }

    :root[data-theme="dark"] .table-hint {
      color: var(--muted);
    }
input,
select,
button {
  font-family: Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
}

table,
th,
td,
.points,
.rank,
.rank-change,
.result-points {
  font-variant-numeric: tabular-nums;
}

.player-name,
.week-cell,
.tournament-list,
.profile-name,
.result-card {
  hyphens: auto;
}

td:nth-child(6),
td:nth-child(7) {
  white-space: nowrap;
  min-width: 126px;
}

body.official-ranking-view .live-only {
  display: none;
}

body.official-ranking-view .weekly-only {
  display: none;
}

body.official-ranking-view .ranking-card {
  max-width: 860px;
}

body.official-ranking-view .side {
  display: none;
}

    body.official-ranking-view .layout {
      grid-template-columns: minmax(0, 860px);
    }

    body.modal-open {
      overflow: hidden;
    }
    @media (max-width: 1200px) {
      .page {
        width: calc(100vw - 24px);
        width: calc(100dvw - 24px);
        padding-top: 26px;
      }

      .header {
        grid-template-columns: minmax(220px, 1fr) minmax(0, 1.8fr) auto;
        gap: 12px;
      }

      .top-controls {
        grid-column: 3;
        grid-row: 1;
        justify-self: end;
      }

      .primary-nav {
        grid-column: 2;
        grid-row: 1;
      }

      .header .primary-nav {
        gap: 8px;
        padding-left: 0;
        padding-right: 0;
      }

      .brand-lockup {
        grid-template-columns: 48px minmax(0, 1fr);
      }

      .brand-logo {
        width: 48px;
        height: 48px;
      }

      .filters {
        grid-template-columns: 1fr 1fr;
      }

      .layout {
        grid-template-columns: 1fr;
      }

      .ranking-card {
        overflow-x: auto;
      }

      table {
        min-width: 820px;
      }
    }

    @media (max-width: 720px) {
      .page {
        width: calc(100vw - 16px);
        width: calc(100dvw - 16px);
        padding-bottom: 58px;
      }

      .header {
        grid-template-columns: 1fr;
        gap: 14px;
      }

      .header .brand-lockup,
      .header .top-controls,
      .header .primary-nav {
        grid-column: auto;
        grid-row: auto;
      }

      .floating-report-button {
        right: 10px;
        bottom: 10px;
        padding: 8px 11px;
        font-size: 11px;
      }

      .filters {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 7px;
        padding: 8px;
      }

      .filters > .filter {
        min-width: 0;
      }

      .filters > .filter:nth-child(3) {
        grid-column: 1 / -1;
      }

      .top-controls {
        width: 100%;
        display: grid;
        grid-template-columns: 1fr 1fr;
      }

      .primary-nav {
        justify-content: flex-start;
        gap: 14px;
      }

      .primary-nav a {
        padding: 4px 0;
      }

      .brand-lockup {
        grid-template-columns: 42px minmax(0, 1fr);
        gap: 9px;
      }

      .brand-logo {
        width: 42px;
        height: 42px;
        border-radius: 10px;
      }

      .ranking-card-header {
        padding: 10px 10px 8px;
      }

      .ranking-card {
        overflow-x: hidden;
      }

      .table-hint,
      .table-scroll-hint {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-basis: 100%;
        width: fit-content;
        max-width: 100%;
        margin-left: 0;
        padding: 5px 10px 5px 8px;
        border: 1px solid color-mix(in srgb, var(--green-dark) 28%, transparent);
        border-radius: 999px;
        background: var(--green-soft);
        box-shadow: 0 3px 9px rgba(8, 117, 109, 0.12);
        color: var(--green-dark);
        font-size: 9.5px;
        line-height: 1.2;
        font-weight: 700;
      }

      .table-scroll-hint {
        margin-left: auto;
      }

      .table-scroll-hint[hidden] {
        display: none;
      }

      .table-scroll-hint::before {
        content: "↔";
        font-size: 13px;
        line-height: 0.8;
      }

      /* Fit every ranking column to the mobile viewport without scaling controls. */
      .table-scroll-hint { display: none !important; }
      /* Fit every ranking column to the mobile viewport without scaling controls. */
      .table-scroll-hint { display: none !important; }
      .table-scroll-wrap { width: 100%; min-width: 0; overflow: visible; }
      .table-scroll-wrap table { width: 100%; min-width: 0; table-layout: fixed; }
      .table-scroll-wrap th, .table-scroll-wrap td { min-width: 0 !important; padding: 5px 2px; white-space: normal; overflow-wrap: anywhere; }
      .table-scroll-wrap th { font-size: clamp(6px, 1.7vw, 8px); letter-spacing: 0; line-height: 1.2; vertical-align: bottom; }
      .table-scroll-wrap td { font-size: clamp(7px, 1.9vw, 9px); }
      .table-scroll-wrap th:nth-child(1), .table-scroll-wrap td:nth-child(1) { width: 7%; }
      .table-scroll-wrap th:nth-child(2), .table-scroll-wrap td:nth-child(2) { width: 23%; }
      .table-scroll-wrap th:nth-child(3), .table-scroll-wrap td:nth-child(3) { width: 7%; }
      .table-scroll-wrap th:nth-child(4), .table-scroll-wrap td:nth-child(4) { width: 18%; }
      .table-scroll-wrap th:nth-child(5), .table-scroll-wrap td:nth-child(5) { width: 15%; }
      .table-scroll-wrap th:nth-child(6), .table-scroll-wrap td:nth-child(6),
      .table-scroll-wrap th:nth-child(7), .table-scroll-wrap td:nth-child(7) { width: 15%; }
      .table-scroll-wrap .player-name { font-size: clamp(7px, 2vw, 10px); gap: 3px; align-items: flex-start; line-height: 1.25; }
      .table-scroll-wrap .player-name > span { min-width: 0; }
      .table-scroll-wrap .country-flag { width: 11px; height: 8px; margin-top: 2px; box-shadow: none; }
      .table-scroll-wrap .rank, .table-scroll-wrap .points { font-size: clamp(8px, 2.1vw, 10px); }
      .table-scroll-wrap .rank-change { display: block; width: fit-content; min-width: 0; margin: 2px 0 0; padding: 1px 2px; font-size: 6px; }
      .table-scroll-wrap .rank-meta { font-size: 6px; white-space: normal; }
      .table-scroll-wrap .points-main { gap: 2px; }
      .table-scroll-wrap .points-balance { font-size: 6px; padding: 1px 2px; min-height: 10px; }
      .table-scroll-wrap .week-tournament { flex-wrap: wrap; gap: 2px; }
      .table-scroll-wrap .week-tournament .tournament-name { font-size: 7px; overflow-wrap: anywhere; }
      .table-scroll-wrap .category-chip { font-size: 6px; padding: 1px 2px; }
      .table-scroll-wrap .week-sub { display: flex; flex-wrap: wrap; gap: 2px; font-size: 7px; }
      .table-scroll-wrap .week-result-item { font-size: 7px; }
      .table-scroll-wrap .journey-trigger { padding: 3px 0; max-width: 100%; }
      .table-scroll-wrap .projection-list { flex-direction: column; align-items: flex-start; gap: 2px; max-width: 100%; }
      .table-scroll-wrap .projection-item { max-width: 100%; min-height: 14px; padding: 2px; gap: 1px; flex-wrap: wrap; font-size: 7px; white-space: normal; }
      .table-scroll-wrap .projection-chip { font-size: 6px; }
      .table-scroll-wrap .projection-item .trophy { font-size: 8px; }
      .table-scroll-wrap .projection-points { font-size: 7px; overflow-wrap: anywhere; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(1), body.official-ranking-view .table-scroll-wrap td:nth-child(1) { width: 12%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(2), body.official-ranking-view .table-scroll-wrap td:nth-child(2) { width: 45%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(3), body.official-ranking-view .table-scroll-wrap td:nth-child(3) { width: 13%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(4), body.official-ranking-view .table-scroll-wrap td:nth-child(4) { width: 30%; }

      /* Keep headings and numeric content together instead of splitting words. */
      .table-scroll-wrap th { overflow-wrap: normal; word-break: normal; hyphens: none; padding-top: 9px; padding-bottom: 9px; }
      .table-scroll-wrap .sort-header { display: block; max-width: 100%; }
      .table-scroll-wrap .sort-indicator { display: none; }
      .table-scroll-wrap #yearHeaderLabel { white-space: nowrap; }
      .table-scroll-wrap #rankHeaderLabel { font-size: 0; }
      .table-scroll-wrap #rankHeaderLabel br { display: none; }
      .table-scroll-wrap #rankHeaderLabel::after { content: '#'; font-size: 9px; }
      .table-scroll-wrap #pointsHeaderLabel,
      .table-scroll-wrap #playingThisWeekHeader,
      .table-scroll-wrap #nextRoundHeader,
      .table-scroll-wrap #titleProjectionHeader { font-size: 0; }
      .table-scroll-wrap #playingThisWeekHeader br,
      .table-scroll-wrap #nextRoundHeader br,
      .table-scroll-wrap #titleProjectionHeader br { display: none; }
      .table-scroll-wrap #pointsHeaderLabel::after,
      .table-scroll-wrap #playingThisWeekHeader::after,
      .table-scroll-wrap #nextRoundHeader::after,
      .table-scroll-wrap #titleProjectionHeader::after { font-size: clamp(6px, 1.7vw, 8px); line-height: 1.3; }
      .table-scroll-wrap #pointsHeaderLabel::after { content: 'Pontos'; }
      .table-scroll-wrap #playingThisWeekHeader::after { content: 'Semana'; }
      .table-scroll-wrap #nextRoundHeader::after { content: 'Próxima'; }
      .table-scroll-wrap #titleProjectionHeader::after { content: 'Título'; }
      html[lang='en'] .table-scroll-wrap #pointsHeaderLabel::after { content: 'Points'; }
      html[lang='en'] .table-scroll-wrap #playingThisWeekHeader::after { content: 'This week'; }
      html[lang='en'] .table-scroll-wrap #nextRoundHeader::after { content: 'Next rd.'; }
      html[lang='en'] .table-scroll-wrap #titleProjectionHeader::after { content: 'Title'; }
      html[lang='es'] .table-scroll-wrap #pointsHeaderLabel::after { content: 'Puntos'; }
      html[lang='es'] .table-scroll-wrap #playingThisWeekHeader::after { content: 'Semana'; }
      html[lang='es'] .table-scroll-wrap #nextRoundHeader::after { content: 'Próxima'; }
      html[lang='es'] .table-scroll-wrap #titleProjectionHeader::after { content: 'Título'; }
      .table-scroll-wrap .points-cell { min-width: 0; width: 100%; }
      .table-scroll-wrap .points-main { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; }
      .table-scroll-wrap .points-main > .points { flex-basis: 100%; }
      .table-scroll-wrap .points-info-button { width: 14px; height: 14px; min-width: 14px; padding: 0; font-size: 8px; flex: 0 0 14px; }
      .table-scroll-wrap .points-balance { max-width: 100%; }
      .table-scroll-wrap .week-sub { gap: 3px; }
      .table-scroll-wrap .week-result-item { line-height: 1.25; }
      .table-scroll-wrap .week-result-item .trophy { font-size: 10px; }

      .table-scroll-wrap + .load-more-rows {
        margin-top: 8px;
      }

      .profile-modal {
        align-items: stretch;
        padding: 10px;
      }

      .profile-dialog {
        max-height: calc(100vh - 20px);
      }

      .profile-overview {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .cartel-grid {
        grid-template-columns: 1fr;
      }

      .simulator-card {
        grid-column: 1 / -1;
      }

      .simulator-grid,
      .surface-chart {
        grid-template-columns: 1fr;
      }

      .surface-chart {
        justify-items: center;
        gap: 8px;
      }

      .surface-donut {
        width: 82px;
        height: 82px;
      }

      .surface-donut::after {
        inset: 22px;
      }

      .surface-legend {
        gap: 5px;
      }

      .surface-legend-item {
        grid-template-columns: 8px minmax(0, 1fr);
        gap: 5px;
        font-size: 9px;
      }

      .surface-legend-swatch {
        width: 8px;
        height: 8px;
      }

    }
    @media (max-width: 1024px) and (hover: none) and (pointer: coarse) {
      .page {
        width: calc(100% - 12px);
        max-width: none;
        padding-bottom: 58px;
      }

      .header {
        grid-template-columns: 1fr;
        gap: 14px;
      }

      .header .brand-lockup,
      .header .top-controls,
      .header .primary-nav {
        grid-column: auto;
        grid-row: auto;
      }

      .floating-report-button {
        right: 10px;
        bottom: 10px;
        padding: 8px 11px;
        font-size: 11px;
      }

      .filters {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 7px;
        padding: 8px;
      }

      .filters > .filter {
        min-width: 0;
      }

      .filters > .filter:nth-child(3) {
        grid-column: 1 / -1;
      }

      .top-controls {
        width: 100%;
        display: grid;
        grid-template-columns: 1fr 1fr;
      }

      .primary-nav {
        justify-content: flex-start;
        gap: 14px;
      }

      .primary-nav a {
        padding: 4px 0;
      }

      .brand-lockup {
        grid-template-columns: 42px minmax(0, 1fr);
        gap: 9px;
      }

      .brand-logo {
        width: 42px;
        height: 42px;
        border-radius: 10px;
      }

      .ranking-card-header {
        padding: 10px 10px 8px;
      }

      .ranking-card {
        overflow-x: hidden;
      }

      .table-hint,
      .table-scroll-hint {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-basis: 100%;
        width: fit-content;
        max-width: 100%;
        margin-left: 0;
        padding: 5px 10px 5px 8px;
        border: 1px solid color-mix(in srgb, var(--green-dark) 28%, transparent);
        border-radius: 999px;
        background: var(--green-soft);
        box-shadow: 0 3px 9px rgba(8, 117, 109, 0.12);
        color: var(--green-dark);
        font-size: 9.5px;
        line-height: 1.2;
        font-weight: 700;
      }

      .table-scroll-hint {
        margin-left: auto;
      }

      .table-scroll-hint[hidden] {
        display: none;
      }

      .table-scroll-hint::before {
        content: "↔";
        font-size: 13px;
        line-height: 0.8;
      }

      .page > *, .layout > *, .header > * { min-width: 0; max-width: 100%; }
      .layout, body.official-ranking-view .layout { width: 100%; grid-template-columns: minmax(0, 1fr); }
      .ranking-card, body.official-ranking-view .ranking-card { width: 100%; max-width: none; min-width: 0; }
      .filters, .top-controls, .rollover-notice { width: 100%; min-width: 0; }
      .formula, .summary-row { white-space: normal; overflow-wrap: break-word; }
      .brand-lockup { min-width: 0; }
      h1 { font-size: clamp(24px, 5.5vw, 34px); overflow-wrap: break-word; }
      /* Fit every ranking column to the mobile viewport without scaling controls. */
      .table-scroll-hint { display: none !important; }
      .table-scroll-wrap { width: 100%; min-width: 0; overflow: visible; }
      .table-scroll-wrap table { width: 100%; min-width: 0; table-layout: fixed; }
      .table-scroll-wrap th, .table-scroll-wrap td { min-width: 0 !important; padding: 5px 2px; white-space: normal; overflow-wrap: anywhere; }
      .table-scroll-wrap th { font-size: clamp(6.5px, 1.8vw, 10px); letter-spacing: 0; line-height: 1.2; vertical-align: bottom; }
      .table-scroll-wrap td { font-size: clamp(8px, 2vw, 11px); }
      .table-scroll-wrap th:nth-child(1), .table-scroll-wrap td:nth-child(1) { width: 7%; }
      .table-scroll-wrap th:nth-child(2), .table-scroll-wrap td:nth-child(2) { width: 23%; }
      .table-scroll-wrap th:nth-child(3), .table-scroll-wrap td:nth-child(3) { width: 7%; }
      .table-scroll-wrap th:nth-child(4), .table-scroll-wrap td:nth-child(4) { width: 18%; }
      .table-scroll-wrap th:nth-child(5), .table-scroll-wrap td:nth-child(5) { width: 15%; }
      .table-scroll-wrap th:nth-child(6), .table-scroll-wrap td:nth-child(6),
      .table-scroll-wrap th:nth-child(7), .table-scroll-wrap td:nth-child(7) { width: 15%; }
      .table-scroll-wrap .player-name { font-size: clamp(8px, 2.15vw, 12px); gap: 3px; align-items: flex-start; line-height: 1.25; }
      .table-scroll-wrap .player-name > span { min-width: 0; }
      .table-scroll-wrap .country-flag { width: 11px; height: 8px; margin-top: 2px; box-shadow: none; }
      .table-scroll-wrap .rank, .table-scroll-wrap .points { font-size: clamp(8px, 2.15vw, 12px); }
      .table-scroll-wrap .rank-change { display: block; width: fit-content; min-width: 0; margin: 2px 0 0; padding: 1px 2px; font-size: 6px; }
      .table-scroll-wrap .rank-meta { font-size: 6px; white-space: normal; }
      .table-scroll-wrap .points-main { gap: 2px; }
      .table-scroll-wrap .points-balance { font-size: 6px; padding: 1px 2px; min-height: 10px; }
      .table-scroll-wrap .week-tournament { flex-wrap: wrap; gap: 2px; }
      .table-scroll-wrap .week-tournament .tournament-name { font-size: clamp(7px, 1.9vw, 11px); overflow-wrap: anywhere; }
      .table-scroll-wrap .category-chip { font-size: 6px; padding: 1px 2px; }
      .table-scroll-wrap .week-sub { display: flex; flex-wrap: wrap; gap: 2px; font-size: 7px; }
      .table-scroll-wrap .week-result-item { font-size: clamp(7px, 1.9vw, 10px); }
      .table-scroll-wrap .journey-trigger { padding: 3px 0; max-width: 100%; }
      .table-scroll-wrap .projection-list { flex-direction: column; align-items: flex-start; gap: 2px; max-width: 100%; }
      .table-scroll-wrap .projection-item { max-width: 100%; min-height: 14px; padding: 2px; gap: 1px; flex-wrap: wrap; font-size: 7px; white-space: normal; }
      .table-scroll-wrap .projection-chip { font-size: 6px; }
      .table-scroll-wrap .projection-item .trophy { font-size: 8px; }
      .table-scroll-wrap .projection-points { font-size: clamp(7px, 1.8vw, 10px); overflow-wrap: anywhere; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(1), body.official-ranking-view .table-scroll-wrap td:nth-child(1) { width: 12%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(2), body.official-ranking-view .table-scroll-wrap td:nth-child(2) { width: 45%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(3), body.official-ranking-view .table-scroll-wrap td:nth-child(3) { width: 13%; }
      body.official-ranking-view .table-scroll-wrap th:nth-child(4), body.official-ranking-view .table-scroll-wrap td:nth-child(4) { width: 30%; }

      /* Keep headings and numeric content together instead of splitting words. */
      .table-scroll-wrap th { overflow-wrap: normal; word-break: normal; hyphens: none; padding-top: 9px; padding-bottom: 9px; }
      .table-scroll-wrap .sort-header { display: block; max-width: 100%; }
      .table-scroll-wrap .sort-indicator { display: none; }
      .table-scroll-wrap #yearHeaderLabel { white-space: nowrap; }
      .table-scroll-wrap .year-cell { white-space: nowrap; font-size: clamp(7px, 1.8vw, 10px); }
      .table-scroll-wrap .player-name { hyphens: none; overflow-wrap: normal; }
      .table-scroll-wrap .projection-points { white-space: nowrap; }
      .table-scroll-wrap th::after { white-space: nowrap; }
      .table-scroll-wrap #rankHeaderLabel { font-size: 0; }
      .table-scroll-wrap #rankHeaderLabel br { display: none; }
      .table-scroll-wrap #rankHeaderLabel::after { content: '#'; font-size: 9px; }
      .table-scroll-wrap #pointsHeaderLabel,
      .table-scroll-wrap #playingThisWeekHeader,
      .table-scroll-wrap #nextRoundHeader,
      .table-scroll-wrap #titleProjectionHeader { font-size: 0; }
      .table-scroll-wrap #playingThisWeekHeader br,
      .table-scroll-wrap #nextRoundHeader br,
      .table-scroll-wrap #titleProjectionHeader br { display: none; }
      .table-scroll-wrap #pointsHeaderLabel::after,
      .table-scroll-wrap #playingThisWeekHeader::after,
      .table-scroll-wrap #nextRoundHeader::after,
      .table-scroll-wrap #titleProjectionHeader::after { font-size: clamp(6.5px, 1.8vw, 10px); line-height: 1.3; }
      .table-scroll-wrap #pointsHeaderLabel::after { content: 'Pontos'; }
      .table-scroll-wrap #playingThisWeekHeader::after { content: 'Semana'; }
      .table-scroll-wrap #nextRoundHeader::after { content: 'Próxima'; }
      .table-scroll-wrap #titleProjectionHeader::after { content: 'Título'; }
      html[lang='en'] .table-scroll-wrap #pointsHeaderLabel::after { content: 'Points'; }
      html[lang='en'] .table-scroll-wrap #playingThisWeekHeader::after { content: 'This week'; }
      html[lang='en'] .table-scroll-wrap #nextRoundHeader::after { content: 'Next rd.'; }
      html[lang='en'] .table-scroll-wrap #titleProjectionHeader::after { content: 'Title'; }
      html[lang='es'] .table-scroll-wrap #pointsHeaderLabel::after { content: 'Puntos'; }
      html[lang='es'] .table-scroll-wrap #playingThisWeekHeader::after { content: 'Semana'; }
      html[lang='es'] .table-scroll-wrap #nextRoundHeader::after { content: 'Próxima'; }
      html[lang='es'] .table-scroll-wrap #titleProjectionHeader::after { content: 'Título'; }
      .table-scroll-wrap .points-cell { min-width: 0; width: 100%; }
      .table-scroll-wrap .points-main { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; }
      .table-scroll-wrap .points-main > .points { flex-basis: 100%; }
      .table-scroll-wrap .points-info-button { width: 14px; height: 14px; min-width: 14px; padding: 0; font-size: 8px; flex: 0 0 14px; }
      .table-scroll-wrap .points-balance { max-width: 100%; }
      .table-scroll-wrap .week-sub { gap: 3px; }
      .table-scroll-wrap .week-result-item { line-height: 1.25; }
      .table-scroll-wrap .week-result-item .trophy { font-size: 10px; }

      .table-scroll-wrap + .load-more-rows {
        margin-top: 8px;
      }

      .profile-modal {
        align-items: stretch;
        padding: 10px;
      }

      .profile-dialog {
        max-height: calc(100vh - 20px);
      }

      .profile-overview {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .cartel-grid {
        grid-template-columns: 1fr;
      }

      .simulator-card {
        grid-column: 1 / -1;
      }

      .simulator-grid,
      .surface-chart {
        grid-template-columns: 1fr;
      }

      .surface-chart {
        justify-items: center;
        gap: 8px;
      }

      .surface-donut {
        width: 82px;
        height: 82px;
      }

      .surface-donut::after {
        inset: 22px;
      }

      .surface-legend {
        gap: 5px;
      }

      .surface-legend-item {
        grid-template-columns: 8px minmax(0, 1fr);
        gap: 5px;
        font-size: 9px;
      }

      .surface-legend-swatch {
        width: 8px;
        height: 8px;
      }

    }
    /* Fill the mobile visual viewport when zoomed out; desktop stays unchanged. */
    @media (max-width: 1024px) and (hover: none) and (pointer: coarse) {
      .page { width: calc(var(--mobile-layout-width, 100vw) - 12px); max-width: none; margin-left: 6px; margin-right: 6px; }
      .page > *, .header > *, .layout > * { min-width: 0; }
      .header, .top-controls, .filters, .layout, .rollover-notice, .ranking-card { width: 100%; max-width: none; }
      .layout, body.official-ranking-view .layout { grid-template-columns: minmax(0, 1fr); }
      body.official-ranking-view .ranking-card { max-width: none; }
      .top-controls { justify-self: stretch; }
      .ranking-card { container-type: inline-size; }
      .table-scroll-wrap table { width: 100%; min-width: 0; table-layout: fixed; }
      .table-scroll-wrap th, .table-scroll-wrap td { padding: 6px 3px; }
      .table-scroll-wrap th, .table-scroll-wrap th::after { font-size: clamp(7px, 1.8cqw, 10px); }
      .table-scroll-wrap td, .table-scroll-wrap .player-name { font-size: clamp(8px, 2.15cqw, 12px); line-height: 1.3; }
      .table-scroll-wrap .points, .table-scroll-wrap .rank { font-size: clamp(9px, 2.2cqw, 13px); }
      .table-scroll-wrap .year-cell { font-size: clamp(7px, 1.9cqw, 11px); white-space: nowrap; }
      .table-scroll-wrap .week-tournament .tournament-name, .table-scroll-wrap .week-result-item,
      .table-scroll-wrap .projection-item, .table-scroll-wrap .projection-points { font-size: clamp(7px, 1.85cqw, 11px); }
      .table-scroll-wrap .points-balance, .table-scroll-wrap .rank-change { font-size: clamp(6px, 1.5cqw, 9px); }
      .table-scroll-wrap .country-flag { width: clamp(11px, 2.8cqw, 16px); height: auto; }
      .table-scroll-wrap #pointsHeaderLabel, .table-scroll-wrap #playingThisWeekHeader,
      .table-scroll-wrap #nextRoundHeader, .table-scroll-wrap #titleProjectionHeader { font-size: 0; }
      .formula, .summary-row { white-space: normal; }
    }
    /* Consistent mobile row rhythm and readable projection chips. */
    @media (max-width: 1024px) and (hover: none) and (pointer: coarse) {
      .table-scroll-wrap td { vertical-align: middle; padding-top: 8px; padding-bottom: 8px; }
      .table-scroll-wrap td:first-child { padding-left: 5px; }
      .table-scroll-wrap .rank { display: block; line-height: 1.25; white-space: nowrap; }
      .table-scroll-wrap .rank-change { margin-top: 4px; line-height: 1.2; }
      .table-scroll-wrap .points-main { display: grid; grid-template-columns: max-content auto; justify-content: start; align-items: center; gap: 4px; }
      .table-scroll-wrap .points-main > .points { grid-column: 1 / -1; line-height: 1.25; white-space: nowrap; }
      .table-scroll-wrap .points-balance { justify-self: start; line-height: 1.2; }
      .table-scroll-wrap .week-tournament { align-items: center; gap: 3px; margin-bottom: 4px; }
      .table-scroll-wrap .week-tournament .tournament-name { font-size: clamp(7px, 1.65cqw, 10px); line-height: 1.3; }
      .table-scroll-wrap .category-chip { flex: 0 0 auto; line-height: 1.2; }
      .table-scroll-wrap .week-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 5px; line-height: 1.3; }
      .table-scroll-wrap .week-result-item { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
      .table-scroll-wrap .week-result-separator { display: none; }
      .table-scroll-wrap .projection-list { gap: 4px; width: 100%; }
      .table-scroll-wrap .projection-list > .journey-trigger { display: block; padding: 0; width: 100%; }
      .table-scroll-wrap .projection-item { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 3px; width: 100%; padding: 4px; border-radius: 7px; line-height: 1.2; font-size: clamp(7px, 1.6cqw, 10px); }
      .table-scroll-wrap .projection-main, .table-scroll-wrap .projection-chip { white-space: nowrap; line-height: 1.2; }
      .table-scroll-wrap .projection-points { flex-basis: 100%; font-size: clamp(7px, 1.7cqw, 10px); line-height: 1.2; white-space: nowrap; }
      .table-scroll-wrap .projection-item .trophy { font-size: 9px; line-height: 1; }
    }
    /* Mobile balances stay beside their ranking and points values. */
    @media (max-width: 1024px) and (hover: none) and (pointer: coarse) {
      .table-scroll-wrap th:nth-child(1), .table-scroll-wrap td:nth-child(1) { width: 10%; white-space: nowrap; }
      .table-scroll-wrap th:nth-child(2), .table-scroll-wrap td:nth-child(2) { width: 22%; }
      .table-scroll-wrap th:nth-child(4), .table-scroll-wrap td:nth-child(4) { width: 22%; }
      .table-scroll-wrap th:nth-child(6), .table-scroll-wrap td:nth-child(6),
      .table-scroll-wrap th:nth-child(7), .table-scroll-wrap td:nth-child(7) { width: 12%; }
      .table-scroll-wrap .rank { display: inline; font-size: clamp(8px, 1.9cqw, 12px); }
      .table-scroll-wrap .rank-change { display: inline-flex; vertical-align: middle; margin: 0 0 0 2px; padding: 1px 2px; font-size: clamp(5px, 1.2cqw, 8px); }
      .table-scroll-wrap .points-main { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
      .table-scroll-wrap .points-main > .points { flex-basis: auto; font-size: clamp(8px, 1.9cqw, 12px); }
      .table-scroll-wrap .points-balance { flex: 0 0 auto; font-size: clamp(5px, 1.2cqw, 8px); padding: 1px 2px; }
      .table-scroll-wrap .points-main { display: grid; grid-template-columns: max-content max-content; }
      .table-scroll-wrap .points-main > .points { grid-column: 1; }
      .table-scroll-wrap .points-balance { grid-column: 2; }
      .table-scroll-wrap .points-info-button { grid-column: 1 / -1; }
    }
    /* Reduce dense weekly rows without hiding any projection scenario. */
    @media (max-width: 1024px) and (hover: none) and (pointer: coarse) {
      .table-scroll-wrap td { padding-top: 5px; padding-bottom: 5px; }
      .table-scroll-wrap .projection-list { gap: 2px; }
      .table-scroll-wrap .projection-item { flex-wrap: nowrap; gap: 2px; padding: 2px 1px; min-height: 15px; border-radius: 4px; font-size: clamp(6px, 1.4cqw, 9px); line-height: 1.15; }
      .table-scroll-wrap .projection-points { flex: 0 1 auto; font-size: inherit; line-height: 1.15; }
      .table-scroll-wrap .projection-chip { font-size: clamp(5px, 1.25cqw, 8px); }
      .table-scroll-wrap .projection-main { font-size: inherit; }
      .table-scroll-wrap .projection-item-title .projection-main { display: none; }
      .table-scroll-wrap .week-tournament { margin-bottom: 2px; gap: 2px; }
      .table-scroll-wrap .week-sub { gap: 2px 4px; }
      .table-scroll-wrap .week-result-item { padding-top: 1px; padding-bottom: 1px; }
      .table-scroll-wrap .points-main { row-gap: 2px; }
      .ranking-card-header { padding-top: 6px; padding-bottom: 6px; }
      .header { margin-bottom: 10px; gap: 8px; }
      .filters { gap: 5px; padding: 7px; margin-bottom: 10px; }
      .filter > label { margin-bottom: 3px; }
    }
    .player-link {
      display: block;
      cursor: pointer;
      min-width: 0;
      text-align: left;
      font: inherit;
      color: inherit;
      background: transparent;
      border: 0;
      padding: 0;
      overflow-wrap: anywhere;
    }
    .player-link:focus-visible { outline: 2px solid var(--green-dark); }
    .favorites-tools {
      display: flex;
      width: 100%;
      align-items: center;
      gap: 8px;
    }
    .favorites-tools .table-hint { flex: 1; min-width: 0; }
    .favorite-toggle, .favorites-filter {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      border: 0;
      font: inherit;
      background: transparent;
      color: var(--muted);
      border-radius: 7px;
      padding: 0;
      touch-action: manipulation;
    }
    .favorite-toggle { flex: 0 0 24px; width: 24px; height: 24px; }
    .favorite-toggle svg, .favorites-filter svg { width: 15px; height: 15px; flex: none; }
    .favorite-toggle[aria-pressed="true"] { color: var(--yellow); }
    .favorite-toggle[aria-pressed="true"] svg, .favorites-filter[aria-pressed="true"] svg { fill: currentColor; }
    .favorite-toggle:focus-visible, .favorites-filter:focus-visible {
      outline: 2px solid var(--green-dark);
      outline-offset: -2px;
    }
    .favorites-filter {
      gap: 5px;
      min-height: 30px;
      padding: 3px 9px;
      background: var(--panel-solid);
      border: 1px solid var(--border);
      color: var(--green-dark);
      font-size: 11px;
      font-weight: 700;
    }
    .favorites-filter[aria-pressed="true"] { background: #08675c; border-color: #08675c; color: white; }
    .favorites-count { border-radius: 5px; padding: 1px 5px; background: var(--green-soft); color: var(--green-dark); }
    .favorites-filter[aria-pressed="true"] .favorites-count { background: #ffffff29; color: white; }
    .profile-head .favorite-toggle { margin-left: auto; flex-basis: 42px; height: 42px; }
    .profile-head .favorite-toggle svg { width: 23px; height: 23px; }
    .favorites-status { color: var(--muted); font-size: 11px; line-height: 1.45; }
    .favorites-status:empty { display: none; }
    .favorites-status button { font: inherit; font-weight: 700; color: var(--green-dark); border: 0; background: none; cursor: pointer; text-decoration: underline; }
    @media (hover: hover) {
      .favorite-toggle:hover { color: var(--yellow); background: var(--yellow-soft); }
      .favorites-filter:hover { border-color: var(--green-dark); }
    }
    @media (max-width: 760px) {
      .favorites-tools { gap: 5px; }
      .favorites-tools .table-hint { padding: 3px 0; background: none; border: none; box-shadow: none; }
      .favorites-tools .table-hint::before { display: none; }
      .favorites-filter { min-height: 35px; }
      body:not(.official-ranking-view) .table-scroll-wrap :is(th,td):nth-child(2) { width: 29%; }
      body:not(.official-ranking-view) .table-scroll-wrap :is(th,td):nth-child(4) { width: 15%; }
      .table-scroll-wrap td.player .player-name { flex-wrap: nowrap; align-items: center; gap: 3px; }
      .table-scroll-wrap td.player .player-link { flex: 1 1 auto; min-width: 0; min-height: 28px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .player-name .favorite-toggle { flex-basis: 24px; height: 28px; margin-inline: -4px; }
      .player-name .favorite-toggle svg { width: 11px; height: 11px; }
    }
  </style>
</head>
<body>
  <svg class="holiday-lights" aria-hidden="true">
    <defs>
      <radialGradient id="light-halo">
        <stop stop-color="#ffcf60" stop-opacity=".72"/>
        <stop offset="1" stop-color="#ffcf60" stop-opacity="0"/>
      </radialGradient>
      <g id="holiday-bulb">
        <circle cy="6" r="8" fill="url(#light-halo)"/>
        <ellipse cy="6" rx="3.4" ry="4.6" fill="currentColor"/>
        <ellipse cx="-1" cy="5" rx=".85" ry="1.6" fill="white" opacity=".8"/>
      </g>
      <pattern id="holiday-strand" width="264" height="28" patternUnits="userSpaceOnUse">
        <path d="M0 1Q132 25 264 1" fill="none" stroke="#478777" stroke-width="1.2"/>
        <path d="M22 5v3m44 2v3m44 0v3m44-3v3m44-6v3m44-8v3" stroke="#296858" stroke-width="4"/>
        <g class="bulbs">
          <use href="#holiday-bulb" transform="translate(22 6) rotate(12)" color="#df3949"/>
          <use href="#holiday-bulb" transform="translate(154 14)" color="#ffb324"/>
        </g>
        <g class="bulbs">
          <use href="#holiday-bulb" transform="translate(66 11) rotate(6)" color="#ffb324"/>
          <use href="#holiday-bulb" transform="translate(198 11) rotate(-6)" color="#df3949"/>
        </g>
        <g class="bulbs">
          <use href="#holiday-bulb" transform="translate(110 14)" color="#13aa88"/>
          <use href="#holiday-bulb" transform="translate(242 6) rotate(-12)" color="#13aa88"/>
        </g>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#holiday-strand)"/>
  </svg>
  <div class="page">
    <header class="header">
      <div class="brand-lockup">
        <div class="brand-mark">
          <img class="brand-logo" src="favicon.png" alt="" width="52" height="52" />
          <svg class="holiday-hat" viewBox="0 0 52 34" aria-hidden="true">
            <path fill="#e9a629" d="M41 9q.5 5 5 5-4.5.5-5 5-.5-4.5-5-5 4.5 0 5-5M34 4q.5 3 3 3-2.5.5-3 3-.5-2.5-3-3 2.5 0 3-3"/>
            <path fill="#d52e40" d="M4 19Q5 1 16 3Q25 4 32 21L10 27 12 11Z"/>
            <path fill="#ae1931" d="M5 18Q9 9 16 9Q12 13 15 23L10 26 12 13Z"/>
            <g fill="#fff" stroke="#c5d9d7" stroke-width=".9">
              <circle cx="5" cy="18" r="4.2"/>
              <path d="M9 24Q17 16 30 17C34 17 35 23 31 23Q21 22 13 29C9 32 6 27 9 24Z"/>
            </g>
          </svg>
          <script>
            // Holiday season in Brasilia time, through January 6 inclusive.
            const holidayNow = Date.now();
            if (holidayNow >= Date.parse("2026-12-16T00:00:00-03:00") &&
                holidayNow < Date.parse("2027-01-07T00:00:00-03:00")) {
              document.documentElement.classList.add("is-christmas");
            }
          </script>
        </div>
        <div>
          <h1>ITF Juniors Live Ranking</h1>
          <div class="creator">
            <span id="creatorLabel">Criado por</span>
            <a href="https://x.com/InfoTenisBrasil" target="_blank">X @InfoTenisBrasil</a>
            <span class="beta">BETA TEST</span>
          </div>
        </div>
      </div>

      <aside class="support-invite" aria-labelledby="supportInviteTitle">
        <svg class="holiday-holly" viewBox="0 0 42 28" aria-hidden="true">
          <path fill="#08765a" d="M24 13Q19 5 15 3Q14 7 8 4Q8 9 1 10Q7 12 6 17Q12 14 14 19Q17 15 24 13Z"/>
          <path fill="#14936b" d="M26 13Q26 7 31 1Q32 6 38 4Q35 10 41 12Q36 14 37 19Q32 17 31 23Q27 20 26 13Z"/>
          <path fill="none" stroke="#91d9a9" stroke-linecap="round" d="M8 10Q17 10 24 14M27 15L34 8"/>
          <circle fill="#b01f38" cx="26" cy="17" r="4.7"/>
          <circle fill="#df3042" cx="21" cy="13" r="4.6"/>
          <circle fill="#ef4350" cx="28" cy="10" r="4.4"/>
          <path fill="none" stroke="#ffbdb3" stroke-linecap="round" stroke-width="1.6" d="M19 12l1-1M26 9l1-1"/>
        </svg>
        <strong id="supportInviteTitle" data-support-label="title">O site é, e sempre será gratuito.</strong>
        <small data-support-label="description">O ranking te ajudou a acompanhar um atleta? Com US$ 1 você já ajuda a manter o site no ar.</small>
        <div class="support-invite-actions">
          <a class="support-invite-cta" target="_blank" rel="noopener" href="https://buy.stripe.com/00w9ASbeCbR7ejR5dNgw006" data-support-label="one">Doar US$ 1</a>
          <a class="support-invite-cta" target="_blank" rel="noopener" href="https://buy.stripe.com/00w3cu6Ym2gxdfN5dNgw005" data-support-label="five">Doar US$ 5</a>
          <a class="support-invite-cta" target="_blank" rel="noopener" href="https://buy.stripe.com/4gMeVc6Ym7AR7Vt49Jgw000" data-support-label="other">Outro valor</a>
          <a class="support-invite-cta" target="_blank" rel="noopener" href="https://buy.stripe.com/14AdR8aay9IZcbJ9u3gw004" data-support-label="monthly">US$ 5 por mês</a>
          <a class="support-invite-cta" target="_blank" rel="noopener" href="https://buy.stripe.com/14AeVcfuS2gx4JhbCbgw007" data-support-label="monthlyOne">US$ 1 por mês</a>
        </div>
      </aside>
      <div class="top-controls">
        <div class="mini-control">
          <label id="themeLabel">Tema</label>
          <label class="toggle-button theme-toggle" for="themeToggle">
            <input id="themeToggle" type="checkbox" />
            <span class="toggle-track"></span>
            <span id="darkModeLabel">Escuro</span>
          </label>
        </div>

        <div class="mini-control">
          <label id="languageLabel">Idioma</label>
          <div class="segmented-control language-toggle" role="group" aria-label="Idioma">
            <button type="button" class="active" data-language-option="pt-BR" aria-label="Português do Brasil" title="Português do Brasil">
              <svg class="language-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
                <rect width="24" height="16" fill="#009b3a" />
                <path d="M12 1.5 22 8 12 14.5 2 8Z" fill="#ffdf00" />
                <circle cx="12" cy="8" r="4" fill="#002776" />
                <path d="M8.5 6.8c2.7-.8 5.5-.4 7.6 1" fill="none" stroke="#fff" stroke-width=".75" />
              </svg><span>PT-BR</span>
            </button>
            <button type="button" data-language-option="en" aria-label="English" title="English">
              <svg class="language-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
                <rect width="24" height="16" fill="#012169" />
                <path d="M0 0 24 16M24 0 0 16" stroke="#fff" stroke-width="4" />
                <path d="M0 0 24 16M24 0 0 16" stroke="#c8102e" stroke-width="1.5" />
                <path d="M12 0v16M0 8h24" stroke="#fff" stroke-width="6" />
                <path d="M12 0v16M0 8h24" stroke="#c8102e" stroke-width="3" />
              </svg><span>EN</span>
            </button>
            <button type="button" data-language-option="es" aria-label="Español" title="Español">
              <svg class="language-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
                <rect width="24" height="16" fill="#aa151b" />
                <rect y="4" width="24" height="8" fill="#f1bf00" />
              </svg><span>ES</span>
            </button>
          </div>
        </div>
      </div>

    </header>

    <section class="filters">
      <div class="filter">
        <label id="athleteSearchLabel">Buscar atleta</label>
        <input id="searchInput" type="text" placeholder="Nome do atleta" />
      </div>

      <div class="filter country-filter" id="countryFilterBox">
        <label id="countrySearchLabel">Buscar país</label>
        <div class="country-input-wrap">
          <input id="countrySearchInput" type="text" placeholder="Digite e selecione o país" autocomplete="off" />
          <button class="country-clear" id="countryClearButton" type="button" aria-label="Limpar país">×</button>
        </div>
        <div class="country-suggestions" id="countrySuggestions" role="listbox" aria-label="Sugestões de país"></div>
      </div>

      <div class="filter">
        <label id="rankingModeLabel">Ranking</label>
        <div class="segmented-control ranking-mode-control" role="group" aria-label="Tipo de ranking">
          <button type="button" class="active" data-ranking-mode-option="ALL">Completo</button>
          <button type="button" data-ranking-mode-option="TURNOVER" id="turnoverRankingButton">Virada</button>
          <button type="button" data-ranking-mode-option="2010_PLUS">2010+</button>
          <button type="button" data-ranking-mode-option="2011_PLUS">2011+</button>
        </div>
        <select id="generationRankingFilter" class="visually-hidden" aria-label="Tipo de ranking">
          <option value="ALL" selected>Completo</option>
          <option value="TURNOVER">Virada</option>
          <option value="2010_PLUS">2010+</option>
          <option value="2011_PLUS">2011+</option>
        </select>
      </div>

      <div class="filter">
        <label id="categoryLabel">Categoria</label>
        <div class="segmented-control" role="group" aria-label="Filtrar categoria">
          <button type="button" class="active" data-gender-option="M">Masculino</button>
          <button type="button" data-gender-option="F">Feminino</button>
        </div>
        <select id="genderFilter" class="visually-hidden" aria-label="Categoria">
          <option value="M" selected>Masculino</option>
          <option value="F">Feminino</option>
        </select>
      </div>

      <div class="filter toggle-filter weekly-only">
        <label id="weeklyFilterLabel">Filtro semanal</label>
        <label class="toggle-button" for="playingOnlyFilter">
          <input id="playingOnlyFilter" type="checkbox" />
          <span class="toggle-track"></span>
          <span id="playingLabel">Jogando</span>
        </label>
      </div>

      <div class="filter">
        <label id="sortLabel">Ordenar por</label>
        <select id="sortFilter">
          <option value="RANK" selected>Ranking ao vivo</option>
          <option value="OFFICIAL_RANK">Ranking oficial</option>
        </select>
      </div>

      <div class="filter">
        <label id="updatedAtLabel">Última atualização (UTC-3)</label>
        <input value="${escapeHtml(formatDateTime(calculatedAt))}" disabled />
      </div>
    </section>

    ${rankingDate === "2026-12-21" && !tournamentGroups.length ? `
    <aside class="holiday-break">
      <div lang="pt-BR"><strong>🎄 Feliz Natal! Não há torneios nesta semana.</strong>
        Voltamos em <b>28/12</b> com o <b>ranking de 2027 atualizado</b>.</div>
      <div lang="en"><strong>🎄 Merry Christmas! No tournaments this week.</strong>
        We’ll be back on <b>December 28</b> with the <b>updated 2027 rankings</b>.</div>
      <div lang="es"><strong>🎄 ¡Feliz Navidad! No hay torneos esta semana.</strong>
        Volvemos el <b>28/12</b> con el <b>ranking de 2027 actualizado</b>.</div>
    </aside>` : ""}
    ${rolloverNotice ? `
    <section class="rollover-notice" id="rolloverNotice" aria-live="polite">
      <strong id="rolloverNoticeTitle">Semana encerrada, aguardando ranking oficial da ITF.</strong>
      <span id="rolloverNoticeText">${escapeHtml(rolloverNoticeText)}</span>
    </section>
    ` : ""}

    <main class="layout">
      <section class="ranking-card">
        <div class="ranking-card-header">
          <span class="formula weekly-only" id="formulaLabel">Pontos = ∑ 6 melhores resultados de simples + ∑ 25% dos 6 melhores resultados de duplas</span>
          <span class="summary-row">
            <span id="visibleSummary">Carregando...</span>
            <span id="rankingContext">Base oficial: ${escapeHtml(rankingDate || "não informado")}</span>
          </span>
          <div class="favorites-tools">
            <button type="button" id="favoritesFilter" class="favorites-filter" aria-pressed="false" aria-controls="rankingBody">
              <span id="favoritesLabel">Mostrar Favoritos</span><span id="favoritesCount" class="favorites-count">0</span>
            </button>
            <span class="table-hint" id="tableHint"></span>
          </div>
          <div class="favorites-status" id="favoritesStatus" role="status"></div>
          <span class="table-scroll-hint" id="tableScrollHint">Deslize para a direita para ver todos os dados.</span>
        </div>

        <div class="table-scroll-wrap" id="tableScrollWrap">
          <table>
          <thead>
            <tr>
              <th>
                <button class="sort-header active" type="button" data-sort-header="RANK" onclick="setTableSort('RANK')">
                  <span id="rankHeaderLabel">Ranking<br />ao vivo</span>
                  <span class="sort-indicator" data-sort-indicator="RANK">↑</span>
                </button>
              </th>
              <th>
                <button class="sort-header" type="button" data-sort-header="PLAYER" onclick="setTableSort('PLAYER')">
                  <span id="playerHeaderLabel">Atleta</span>
                  <span class="sort-indicator" data-sort-indicator="PLAYER">↕</span>
                </button>
              </th>
              <th>
                <button class="sort-header" type="button" data-sort-header="YEAR" onclick="setTableSort('YEAR')">
                  <span id="yearHeaderLabel">Ano</span>
                  <span class="sort-indicator" data-sort-indicator="YEAR">↕</span>
                </button>
              </th>
              <th id="pointsHeaderLabel">Pontos ao vivo</th>
              <th class="live-only" id="playingThisWeekHeader">Jogando esta<br />semana</th>
              <th class="live-only" id="nextRoundHeader">Projeção<br />próx. rodada</th>
              <th class="live-only" id="titleProjectionHeader">Projeção<br />título</th>
            </tr>
          </thead>
          <tbody id="rankingBody"></tbody>
          </table>
        </div>
        <button class="load-more-rows" id="loadMoreRows" type="button" hidden>Mostrar mais</button>
      </section>

      <aside class="side">
        <section class="side-card">
          <h3 id="weekTournamentsTitle">Torneios da semana</h3>
          <div id="weekTournaments"></div>
        </section>
      </aside>
    </main>

    <footer class="site-footer">
      <a href="./">Ranking</a>
      <a href="metodologia.html">Como funciona</a>
      <a href="sobre.html">Sobre</a>
      <a href="perguntas-frequentes.html">Perguntas frequentes</a>
      <a href="contato.html">Contato</a>
      <a href="privacidade.html">Privacidade</a>
      <a href="termos.html">Termos de Uso</a>
      <button class="cookie-preferences-trigger" type="button" data-open-cookie-preferences>Preferências de cookies</button>
      <span>Site independente, sem afiliação oficial com a ITF.</span>
    </footer>

    <a class="floating-report-button" href="https://x.com/messages/compose?recipient_id=1880677588231917568" target="_blank" rel="noopener" aria-label="Reportar erro ou bug por mensagem direta no X">⚑ Reportar erro ou bug</a>

    <dialog id="journeyDialog" aria-labelledby="journeyTitle"><button type="button" class="journey-close" onclick="document.getElementById('journeyDialog').close()" aria-label="Fechar / Close">×</button><div id="journeyContent"></div></dialog>
    <div class="profile-modal" id="profileModal" aria-hidden="true" onclick="closeProfileModal()">
      <section class="side-card profile-dialog" id="profileCard" role="dialog" aria-modal="true" aria-labelledby="profileDialogTitle" onclick="event.stopPropagation()">
        <div class="profile-dialog-header">
          <h3 id="profileDialogTitle">Pontuações do atleta</h3>
          <button class="modal-close-button" type="button" aria-label="Fechar" onclick="closeProfileModal()">×</button>
        </div>
        <div class="profile-empty" id="profileEmptyText">
          Clique em um atleta da tabela para ver o resumo de pontuação.
        </div>
      </section>
    </div>
  </div>

  ${buildCookieConsentMarkup()}

  <script>
    const rankingPayload = ${dataJson};
    const rankingData = (${unpackRanking.toString()})(rankingPayload);
    rankingPayload.rows = null;
    const rowsByGender = {M:[], F:[]};
    for (const row of rankingData) rowsByGender[row.gender]?.push(row);
    const searchNames = new Map();
    function matchesAthlete(row, search) {
      if (!searchNames.has(row.player_id)) searchNames.set(row.player_id, normalizeSearchText(row.player_name));
      return searchNames.get(row.player_id).includes(search);
    }
    const detailFiles = ${JSON.stringify(detailAssets.map(asset => asset.fileName))};
    const publicRankLimitPerGender = ${PUBLIC_RANK_LIMIT_PER_GENDER};
    const brazilRankLimitPerGender = ${RADAR_LIMIT_PER_GENDER};
    const tournamentGroups = ${tournamentGroupsJson};
    const pointsByCategory = ${pointsByCategoryJson};
    const rolloverNotice = ${rolloverNoticeJson};
    const holidayBreak = document.querySelector(".holiday-break");
    if (holidayBreak && Date.now() >= Date.parse("2026-12-28T00:00:00-03:00")) holidayBreak.remove();
    const officialRankingDate = ${JSON.stringify(rankingDate || "não informado")};
    const generatedAt = ${JSON.stringify(calculatedAt)};

    const searchInput = document.getElementById("searchInput");
    const countryFilterBox = document.getElementById("countryFilterBox");
    const countrySearchInput = document.getElementById("countrySearchInput");
    const countrySuggestions = document.getElementById("countrySuggestions");
    const countryClearButton = document.getElementById("countryClearButton");
    const generationRankingFilter = document.getElementById("generationRankingFilter");
    const rankingModeButtons = Array.from(document.querySelectorAll("[data-ranking-mode-option]"));
    const turnoverRankingButton = document.getElementById("turnoverRankingButton");
    const languageButtons = Array.from(document.querySelectorAll("[data-language-option]"));
    const themeToggle = document.getElementById("themeToggle");
    const genderFilter = document.getElementById("genderFilter");
    const genderButtons = Array.from(document.querySelectorAll("[data-gender-option]"));
    const sortFilter = document.getElementById("sortFilter");
    const playingOnlyFilter = document.getElementById("playingOnlyFilter");
    const rankingBody = document.getElementById("rankingBody");
    const tableScrollWrap = document.getElementById("tableScrollWrap");
    const tableScrollHint = document.getElementById("tableScrollHint");
    const loadMoreRowsButton = document.getElementById("loadMoreRows");
    const visibleSummary = document.getElementById("visibleSummary");
    const weekTournaments = document.getElementById("weekTournaments");
    const profileModal = document.getElementById("profileModal");
    const profileCard = document.getElementById("profileCard");

    let selectedPlayerId = "";
    let expandedPointsPlayerId = "";
    let selectedCountry = null;
    let sortColumn = "RANK";
    let sortDirection = "asc";
    let currentLanguage = readPreference("itf-live-language", "pt-BR");
    const INITIAL_ROWS = 50;
    const TABLE_ROW_BATCH_SIZE = 100;
    let visibleRowLimit = INITIAL_ROWS;
    window.registerRankingDetails = payload => {
      window.__rankingPlayerDetails = Object.assign(window.__rankingPlayerDetails || {},
        (${unpackDetails.toString()})(payload));
    };
    const detailChunkPromises = new Map();

    const translations = {
      "pt-BR": {
        createdBy: "Criado por",
        theme: "Tema",
        dark: "Escuro",
        language: "Idioma",
        athleteSearch: "Buscar atleta",
        athletePlaceholder: "Nome do atleta",
        countrySearch: "Buscar país",
        countryPlaceholder: "Digite e selecione o país",
        clearCountry: "Limpar país",
        countrySuggestions: "Sugestões de país",
        noCountryResults: "Nenhum país encontrado",
        ranking: "Ranking",
        rankingType: "Tipo de ranking",
        fullRanking: "Completo",
        turnoverBase: "Virada",
        turnover: "Virada de ano",
        turnoverTitle: "Ranking sem atletas nascidos em ",
        brazilTop1500Summary: "Brasileiros Top ${RADAR_LIMIT_PER_GENDER}",
        category: "Categoria",
        filterCategory: "Filtrar categoria",
        boys: "Masculino",
        girls: "Feminino",
        sortBy: "Ordenar por",
        liveRanking: "Ranking ao vivo",
        officialRanking: "Ranking oficial",
        weeklyFilter: "Filtro semanal",
        playing: "Jogando",
        updatedAt: "Última atualização (UTC-3)",
        formula: "Pontos = ∑ 6 melhores resultados de simples + ∑ 25% dos 6 melhores resultados de duplas",
        loading: "Carregando...",
        officialBase: "Base oficial",
        officialItfRanking: "Ranking oficial ITF",
        liveRankHeader: "Ranking<br />ao vivo",
        officialRankHeader: "Ranking<br />oficial",
        athlete: "Atleta",
        year: "Ano",
        livePoints: "Pontos ao vivo",
        officialPoints: "Pontuação oficial",
        playingThisWeek: "Jogando esta<br />semana",
        nextRoundProjection: "Projeção<br />próx. rodada",
        titleProjection: "Projeção<br />título",
        weekTournaments: "Torneios da semana",
        noWeekTournaments: officialRankingDate === "2026-12-21" ? "Não há torneios programados de 21 a 27 de dezembro." : "Ainda não há torneios coletados para esta semana. A atualização automática continua.",
        surfaceColors: "Legenda das cores dos pisos",
        matchesCompleted: "jogos concluídos",
        athletePoints: "Pontuações do atleta",
        close: "Fechar",
        totalOnly: "Total oficial de 28/12. Histórico por torneio e projeção ao vivo indisponíveis.",
        officialTotal: "Oficial",
        profileEmpty: "Clique em um atleta da tabela para ver o resumo de pontuação.",
        tableHint: "Clique em um atleta para abrir o painel com os detalhes.",
        tableScrollHint: "Deslize para a direita para ver todos os dados.",
        noResult: "Sem resultado registrado.",
        counting: "Contando",
        notCounting: "Não contando",
        tournament: "Torneio",
        surfacePoints: "Pontos por piso",
        noSurface: "Sem piso identificado nos resultados que contam.",
        categoryPoints: "Pontos por nível",
        noCategoryPoints: "Sem categoria identificada nos resultados que contam.",
        clay: "Saibro",
        grass: "Grama",
        hard: "Hard",
        carpet: "Carpet",
        other: "Outros",
        champion: "Campeão",
        final: "Final",
        semi: "Semi",
        quarter: "Quartas",
        weekSimulator: "Simulador da semana",
        singles: "Simples",
        doubles: "Duplas",
        rolloverNoticeTitle: "Semana encerrada, aguardando ranking oficial da ITF.",
        rolloverNoticeText: "Os resultados até {{weekEnd}} já estão considerados nesta projeção; a nova semana começa automaticamente assim que a ITF publicar a base oficial de {{expectedRankingDate}}.",
        selectRound: "Selecione uma rodada para simular.",
        live: "ao vivo",
        official: "oficial",
        playerShown: "atleta exibido",
        playersShown: "jogadores exibidos",
        favorites: "Mostrar Favoritos",
        favoriteAdd: "Adicionar aos favoritos",
        favoriteRemove: "Remover dos favoritos",
        favoriteEmpty: "Toque na estrela ao lado do atleta para salvar aqui.",
        favoriteHint: "Salvos neste navegador. Toque na estrela para remover.",
        favoriteFiltered: "Nenhum favorito com estes filtros.",
        favoriteClear: "Limpar filtros",
        favoriteCategory: "Sem favoritos nesta categoria.",
        favoriteUnavailable: "Fora da cobertura atual",
        favoriteTemporary: "Os favoritos só ficarão salvos nesta aba.",
        showMore: "Mostrar mais",
        positionsShort: "pos.",
        pointsShort: "pts",
        showPointDetails: "Ver detalhes dos pontos",
        hidePointDetails: "Ocultar detalhes dos pontos",
        entering: "Entrando",
        dropping: "Caindo",
        weekTournament: "Torneio da semana",
      },
      en: {
        createdBy: "Created by",
        theme: "Theme",
        dark: "Dark",
        language: "Language",
        athleteSearch: "Search player",
        athletePlaceholder: "Player name",
        countrySearch: "Search country",
        countryPlaceholder: "Type and select a country",
        clearCountry: "Clear country",
        countrySuggestions: "Country suggestions",
        noCountryResults: "No country found",
        ranking: "Ranking",
        rankingType: "Ranking type",
        fullRanking: "Full",
        turnoverBase: "Turnover",
        turnover: "Year-end turnover",
        turnoverTitle: "Ranking without players born in ",
        brazilTop1500Summary: "Brazilian Top ${RADAR_LIMIT_PER_GENDER} players",
        category: "Category",
        filterCategory: "Filter category",
        boys: "Boys",
        girls: "Girls",
        sortBy: "Sort by",
        liveRanking: "Live ranking",
        officialRanking: "Official ranking",
        weeklyFilter: "Weekly filter",
        playing: "Playing",
        updatedAt: "Last update (UTC-3)",
        formula: "Points = ∑ best 6 singles results + ∑ 25% of best 6 doubles results",
        loading: "Loading...",
        officialBase: "Official base",
        officialItfRanking: "Official ITF ranking",
        liveRankHeader: "Live<br />ranking",
        officialRankHeader: "Official<br />ranking",
        athlete: "Player",
        year: "Year",
        livePoints: "Live points",
        officialPoints: "Official points",
        playingThisWeek: "Playing this<br />week",
        nextRoundProjection: "Next round<br />projection",
        titleProjection: "Title<br />projection",
        weekTournaments: "This week's tournaments",
        noWeekTournaments: officialRankingDate === "2026-12-21" ? "No tournaments are scheduled for December 21–27." : "No tournaments have been collected for this week yet. Automatic updates continue.",
        surfaceColors: "Court surface color legend",
        matchesCompleted: "matches completed",
        athletePoints: "Player points",
        close: "Close",
        totalOnly: "Official total as of December 28. Tournament breakdown and live projection unavailable.",
        officialTotal: "Official",
        profileEmpty: "Click a player in the table to see the points summary.",
        tableHint: "Click a player to open the details panel.",
        tableScrollHint: "Swipe right to see all data.",
        noResult: "No result recorded.",
        counting: "Counting",
        notCounting: "Not counting",
        tournament: "Tournament",
        surfacePoints: "Points by surface",
        noSurface: "No surface identified in counting results.",
        categoryPoints: "Points by level",
        noCategoryPoints: "No level identified in counting results.",
        clay: "Clay",
        grass: "Grass",
        hard: "Hard",
        carpet: "Carpet",
        other: "Other",
        champion: "Champion",
        final: "Final",
        semi: "Semi",
        quarter: "Quarterfinals",
        weekSimulator: "Week simulator",
        singles: "Singles",
        doubles: "Doubles",
        rolloverNoticeTitle: "Week complete, waiting for the official ITF ranking.",
        rolloverNoticeText: "Results through {{weekEnd}} are already included in this projection; the new week starts automatically once the ITF publishes the official {{expectedRankingDate}} base.",
        selectRound: "Select a round to simulate.",
        live: "live",
        official: "official",
        playerShown: "player shown",
        playersShown: "players shown",
        favorites: "Show Favorites",
        favoriteAdd: "Add to favorites",
        favoriteRemove: "Remove from favorites",
        favoriteEmpty: "Tap the star next to a player to save them here.",
        favoriteHint: "Saved in this browser. Tap a star to remove a player.",
        favoriteFiltered: "No favorites match these filters.",
        favoriteClear: "Clear filters",
        favoriteCategory: "No favorites in this category.",
        favoriteUnavailable: "Outside current coverage",
        favoriteTemporary: "Favorites will only be saved in this tab.",
        showMore: "Show more",
        positionsShort: "pos.",
        pointsShort: "pts",
        showPointDetails: "Show point details",
        hidePointDetails: "Hide point details",
        entering: "Adding",
        dropping: "Dropping",
        weekTournament: "This week's tournament",
      },
      es: {
        createdBy: "Creado por",
        theme: "Tema",
        dark: "Oscuro",
        language: "Idioma",
        athleteSearch: "Buscar jugador",
        athletePlaceholder: "Nombre del jugador",
        countrySearch: "Buscar país",
        countryPlaceholder: "Escribe y selecciona un país",
        clearCountry: "Limpiar país",
        countrySuggestions: "Sugerencias de país",
        noCountryResults: "No se encontró ningún país",
        ranking: "Ranking",
        rankingType: "Tipo de ranking",
        fullRanking: "Completo",
        turnoverBase: "Cambio de año",
        turnover: "Cambio de año",
        turnoverTitle: "Ranking sin jugadores nacidos en ",
        brazilTop1500Summary: "Brasileños Top ${RADAR_LIMIT_PER_GENDER}",
        category: "Categoría",
        filterCategory: "Filtrar categoría",
        boys: "Masculino",
        girls: "Femenino",
        sortBy: "Ordenar por",
        liveRanking: "Ranking en vivo",
        officialRanking: "Ranking oficial",
        weeklyFilter: "Filtro semanal",
        playing: "Jugando",
        updatedAt: "Última actualización (UTC-3)",
        formula: "Puntos = ∑ mejores 6 resultados de singles + ∑ 25% de los mejores 6 resultados de dobles",
        loading: "Cargando...",
        officialBase: "Base oficial",
        officialItfRanking: "Ranking oficial ITF",
        liveRankHeader: "Ranking<br />en vivo",
        officialRankHeader: "Ranking<br />oficial",
        athlete: "Jugador",
        year: "Año",
        livePoints: "Puntos en vivo",
        officialPoints: "Puntos oficiales",
        playingThisWeek: "Jugando esta<br />semana",
        nextRoundProjection: "Proyección<br />próx. ronda",
        titleProjection: "Proyección<br />título",
        weekTournaments: "Torneos de la semana",
        noWeekTournaments: officialRankingDate === "2026-12-21" ? "No hay torneos programados del 21 al 27 de diciembre." : "Aún no se han recopilado torneos para esta semana. Las actualizaciones automáticas continúan.",
        surfaceColors: "Leyenda de colores de superficies",
        matchesCompleted: "partidos finalizados",
        athletePoints: "Puntos del jugador",
        close: "Cerrar",
        totalOnly: "Total oficial del 28/12. Historial por torneo y proyección en vivo no disponibles.",
        officialTotal: "Oficial",
        profileEmpty: "Haz clic en un jugador de la tabla para ver el resumen de puntos.",
        tableHint: "Haz clic en un jugador para abrir el panel de detalles.",
        tableScrollHint: "Desliza hacia la derecha para ver todos los datos.",
        noResult: "No hay resultado registrado.",
        counting: "Contando",
        notCounting: "No contando",
        tournament: "Torneo",
        surfacePoints: "Puntos por superficie",
        noSurface: "No se identificó superficie en los resultados que cuentan.",
        categoryPoints: "Puntos por nivel",
        noCategoryPoints: "No se identificó nivel en los resultados que cuentan.",
        clay: "Arcilla",
        grass: "Césped",
        hard: "Dura",
        carpet: "Carpeta",
        other: "Otros",
        champion: "Campeón",
        final: "Final",
        semi: "Semi",
        quarter: "Cuartos",
        weekSimulator: "Simulador semanal",
        singles: "Singles",
        doubles: "Dobles",
        rolloverNoticeTitle: "Semana finalizada, esperando el ranking oficial de la ITF.",
        rolloverNoticeText: "Los resultados hasta {{weekEnd}} ya están incluidos en esta proyección; la nueva semana empieza automáticamente cuando la ITF publique la base oficial de {{expectedRankingDate}}.",
        selectRound: "Selecciona una ronda para simular.",
        live: "en vivo",
        official: "oficial",
        playerShown: "jugador mostrado",
        playersShown: "jugadores mostrados",
        favorites: "Mostrar Favoritos",
        favoriteAdd: "Añadir a favoritos",
        favoriteRemove: "Quitar de favoritos",
        favoriteEmpty: "Toca la estrella junto al nombre para guardarlo aquí.",
        favoriteHint: "Guardados en este navegador. Toca la estrella para quitar un favorito.",
        favoriteFiltered: "Ningún favorito coincide con estos filtros.",
        favoriteClear: "Borrar filtros",
        favoriteCategory: "No hay favoritos en esta categoría.",
        favoriteUnavailable: "Fuera de la cobertura actual",
        favoriteTemporary: "Los favoritos solo se guardarán en esta pestaña.",
        showMore: "Mostrar más",
        positionsShort: "pos.",
        pointsShort: "pts",
        showPointDetails: "Ver detalles de puntos",
        hidePointDetails: "Ocultar detalles de puntos",
        entering: "Sumando",
        dropping: "Cayendo",
        weekTournament: "Torneo de la semana",
      },
    };

    function t(key) {
      return translations[currentLanguage]?.[key] || translations["pt-BR"][key] || key;
    }

    const countryOptions = [...rankingData.reduce((map, row) => {
      const code = String(row.country || "").trim().toUpperCase();
      if (!code) return map;

      const current = map.get(code) || {
        code,
        name: row.country_name || code,
        iso2: row.country_iso2 || "",
        count: 0,
      };

      current.name = current.name || row.country_name || code;
      current.iso2 = current.iso2 || row.country_iso2 || "";
      current.count += 1;
      map.set(code, current);
      return map;
    }, new Map()).values()].sort((a, b) => {
      if (a.code === "BRA" && b.code !== "BRA") return -1;
      if (b.code === "BRA" && a.code !== "BRA") return 1;

      return normalizeSearchText(a.name).localeCompare(normalizeSearchText(b.name), "pt-BR");
    });

    const tournamentSurfaceMap = new Map();
    for (const group of tournamentGroups) {
      for (const item of group.items || []) {
        const surfaceKey = item.surfaceKey || getSurfaceKeyClient(item.surface, item.surfaceCode);
        const names = [
          item.name,
          item.displayName,
          getTournamentDisplayNameClient(item.name, group.category),
        ].filter(Boolean);

        for (const name of names) {
          tournamentSurfaceMap.set(
            getTournamentSurfaceLookupKey(name, group.category),
            surfaceKey
          );
        }
      }
    }

    function applyTheme(theme) {
      const normalizedTheme = theme === "dark" ? "dark" : "light";

      document.documentElement.dataset.theme = normalizedTheme;
      themeToggle.checked = normalizedTheme === "dark";
      savePreference("itf-live-theme", normalizedTheme);
    }

    function escapeHtmlClient(value) {
      return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
    }

    function normalizeSearchText(value) {
      return String(value ?? "")
        .normalize("NFD")
        .replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase()
        .trim();
    }

    function includesSearch(value, search) {
      if (!search) return true;
      return normalizeSearchText(value).includes(search);
    }

    function setText(id, value) {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    }

    function setHtml(id, value) {
      const element = document.getElementById(id);
      if (element) element.innerHTML = value;
    }

    const dateFormats = new Map();
    function formatIsoDateForLanguage(value) {
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(value || ""))) {
        return value || "";
      }
      const [year, month, day] = value.split("-").map(Number);
      const locale = currentLanguage === "en" ? "en-US" : currentLanguage === "es" ? "es-ES" : "pt-BR";
      if (!dateFormats.has(locale)) dateFormats.set(locale, new Intl.DateTimeFormat(locale, { timeZone: "UTC" }));
      return dateFormats.get(locale).format(Date.UTC(year, month - 1, day));
    }

    function updateRolloverNotice() {
      if (!rolloverNotice) return;
      const weekEnd = formatIsoDateForLanguage(rolloverNotice.weekEnd);
      const expectedRankingDate = formatIsoDateForLanguage(rolloverNotice.expectedRankingDate);
      const text = t("rolloverNoticeText")
        .replaceAll("{{weekEnd}}", weekEnd)
        .replaceAll("{{expectedRankingDate}}", expectedRankingDate);
      setText("rolloverNoticeTitle", t("rolloverNoticeTitle"));
      setText("rolloverNoticeText", text);
    }

    const supportLabels = {
      "pt-BR": {
        "title": "O site é, e sempre será gratuito.",
        "description": "O ranking te ajudou a acompanhar um atleta? Com US$ 1 você já ajuda a manter o site no ar.",
        "one": "Doar US$ 1",
        "five": "Doar US$ 5",
        "other": "Outro valor",
        "monthly": "US$ 5 por mês",
        "monthlyOne": "US$ 1 por mês"
      },
      "en": {
        "title": "The site is free and always will be.",
        "description": "Did the ranking help you follow a player? Even US$1 helps keep the site running.",
        "one": "Tip US$1",
        "five": "Tip US$5",
        "other": "Other amount",
        "monthly": "US$5 per month",
        "monthlyOne": "US$1 per month"
      },
      "es": {
        "title": "El sitio es y siempre será gratuito.",
        "description": "¿El ranking te ayudó a seguir a un jugador? Con solo US$1 ya ayudas a mantener el sitio.",
        "one": "Donar US$1",
        "five": "Donar US$5",
        "other": "Otro importe",
        "monthly": "US$5 al mes",
        "monthlyOne": "US$1 al mes"
      }
    };

    function applyLanguage(language) {
      currentLanguage = ["pt-BR", "en", "es"].includes(language) ? language : "pt-BR";
      savePreference("itf-live-language", currentLanguage);
      document.documentElement.lang = currentLanguage;
      document.querySelectorAll("[data-support-label]").forEach((element) => {
        element.textContent = supportLabels[currentLanguage][element.dataset.supportLabel];
      });
      document.querySelectorAll(".support-invite-cta").forEach((link) => {
        const checkout = new URL(link.href);
        checkout.searchParams.set("locale", currentLanguage);
        link.href = checkout.href;
      });

      languageButtons.forEach((button) => {
        const active = button.getAttribute("data-language-option") === currentLanguage;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });

      setText("creatorLabel", t("createdBy"));
      setText("themeLabel", t("theme"));
      setText("darkModeLabel", t("dark"));
      setText("languageLabel", t("language"));
      setText("athleteSearchLabel", t("athleteSearch"));
      setText("countrySearchLabel", t("countrySearch"));
      setText("rankingModeLabel", t("ranking"));
      setText("categoryLabel", t("category"));
      setText("sortLabel", t("sortBy"));
      setText("weeklyFilterLabel", t("weeklyFilter"));
      setText("playingLabel", t("playing"));
      setText("updatedAtLabel", t("updatedAt"));
      setText("formulaLabel", t("formula"));
      setText("tableScrollHint", t("tableScrollHint"));
      setHtml("playingThisWeekHeader", t("playingThisWeek"));
      setHtml("nextRoundHeader", t("nextRoundProjection"));
      setHtml("titleProjectionHeader", t("titleProjection"));
      setText("weekTournamentsTitle", t("weekTournaments"));
      setText("profileDialogTitle", t("athletePoints"));
      setText("profileEmptyText", t("profileEmpty"));
      updateRolloverNotice();

      searchInput.placeholder = t("athletePlaceholder");
      countrySearchInput.placeholder = t("countryPlaceholder");
      countryClearButton.setAttribute("aria-label", t("clearCountry"));
      countrySuggestions.setAttribute("aria-label", t("countrySuggestions"));
      document.querySelector("[aria-label='Tipo de ranking']")?.setAttribute("aria-label", t("rankingType"));
      document.querySelector("[aria-label='Filtrar categoria']")?.setAttribute("aria-label", t("filterCategory"));

      Array.from(genderFilter.options).forEach((option) => {
        option.textContent = option.value === "M" ? t("boys") : t("girls");
      });
      Array.from(sortFilter.options).forEach((option) => {
        option.textContent = option.value === "OFFICIAL_RANK" ? t("officialRanking") : t("liveRanking");
      });

      populateGenerationRankingFilter();
      updateSortHeaders();
      renderCountrySuggestionsIfOpen();
      if (selectedPlayerId) {
        const row = rankingData.find((item) => item.player_id === selectedPlayerId);
        if (row?.point_cartel) {
          renderProfile(row);
        } else if (row) {
          renderProfileLoading(row);
        } else {
          renderProfile(null);
        }
      } else {
        renderProfile(null);
      }
      renderTable();
    }

    function renderCountrySuggestionsIfOpen() {
      if (countryFilterBox.classList.contains("suggestions-open")) {
        renderCountrySuggestions();
      }
    }

    function getCountryDisplayName(country) {
      if (!country) return "";
      if (country.code === "BRA") return "Brasil (Top ${RADAR_LIMIT_PER_GENDER})";

      return country.name && country.name !== country.code
        ? country.code + " - " + country.name
        : country.code;
    }

    function getCountrySuggestions(query) {
      const search = normalizeSearchText(query);
      if (!search) return countryOptions.slice(0, 12);

      return countryOptions
        .filter((country) =>
          includesSearch(country.code, search) ||
          includesSearch(country.name, search)
        )
        .slice(0, 12);
    }

    function setCountrySuggestionsOpen(open) {
      countryFilterBox.classList.toggle("suggestions-open", open);
    }

    function renderCountrySuggestions() {
      const suggestions = getCountrySuggestions(countrySearchInput.value);

      if (!suggestions.length) {
        countrySuggestions.innerHTML = '<div class="country-no-results">' + t("noCountryResults") + '</div>';
        setCountrySuggestionsOpen(true);
        return;
      }

      countrySuggestions.innerHTML = suggestions.map((country) => {
        const label = escapeHtmlClient(getCountryDisplayName(country) || country.name || country.code);
        const code = escapeHtmlClient(country.code);

        return \`
          <button class="country-suggestion" type="button" role="option" data-country-code="\${code}">
            <span>\${label}</span>
            <span class="country-suggestion-code">\${code}</span>
          </button>
        \`;
      }).join("");
      setCountrySuggestionsOpen(true);
    }

    function selectCountry(country) {
      selectedCountry = country || null;
      countrySearchInput.value = getCountryDisplayName(selectedCountry);
      countryFilterBox.classList.toggle("has-country", Boolean(selectedCountry));
      setCountrySuggestionsOpen(false);
      selectedPlayerId = "";
      renderProfile(null);
      renderTable();
    }

    function clearCountrySelection() {
      selectedCountry = null;
      countrySearchInput.value = "";
      countryFilterBox.classList.remove("has-country");
      setCountrySuggestionsOpen(false);
      selectedPlayerId = "";
      renderProfile(null);
      renderTable();
    }

    function handleCountryInput() {
      if (selectedCountry) {
        selectedCountry = null;
        countryFilterBox.classList.remove("has-country");
        selectedPlayerId = "";
        renderProfile(null);
        renderTable();
      }

      renderCountrySuggestions();
    }

    function getCategoryClass(category) {
      const key = String(category || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");

      return key ? "cat-" + key : "";
    }

    function getSurfaceKeyClient(surface, surfaceCode) {
      const code = String(surfaceCode || "").trim().toUpperCase();
      const text = normalizeSearchText(surface);

      if (code === "C" || text.includes("clay") || text.includes("saibro")) return "clay";
      if (code === "G" || text.includes("grass") || text.includes("grama")) return "grass";
      if (code === "H" || text.includes("hard") || text.includes("duro")) return "hard";
      if (code === "A" || text.includes("carpet") || text.includes("carpete")) return "carpet";

      return "";
    }

    function getSurfaceClass(surfaceKey) {
      return surfaceKey ? "surface-" + surfaceKey : "";
    }

    function getSurfaceLabel(surfaceKey) {
      if (surfaceKey === "clay") return t("clay");
      if (surfaceKey === "grass") return t("grass");
      if (surfaceKey === "hard") return t("hard");
      if (surfaceKey === "carpet") return t("carpet");
      return t("other");
    }

    function getSurfaceColor(surfaceKey) {
      if (surfaceKey === "clay") return "#e87822";
      if (surfaceKey === "grass") return "#2f9b57";
      if (surfaceKey === "hard") return "#2569a8";
      if (surfaceKey === "carpet") return "#8a56c5";
      return "#8a56c5";
    }

    function getCategoryColor(category) {
      const key = String(category || "").toUpperCase();
      if (key === "JGS") return "#8a56c5";
      if (key === "J500") return "#2569a8";
      if (key === "J300") return "#08756d";
      if (key === "J200") return "#2f9b57";
      if (key === "J100") return "#e87822";
      if (key === "J60") return "#c2410c";
      if (key === "J30") return "#64748b";
      return "#8a56c5";
    }

    function getTournamentSurfaceLookupKey(tournament, category) {
      return [
        normalizeSearchText(getTournamentDisplayNameClient(tournament, category)),
        normalizeSearchText(category),
      ].join("|");
    }

    function getCategoryChipHtml(category) {
      if (!category) return "";

      const className = [
        "category-chip",
        getCategoryClass(category),
      ].filter(Boolean).join(" ");

      return '<span class="' + className + '">' +
             escapeHtmlClient(category) +
             '</span>';
    }

    function getTournamentDisplayNameClient(name, category) {
      const text = String(name || "").trim();
      const categoryText = String(category || "").trim();

      if (!text || !categoryText) return text;

      const prefix = categoryText.toLowerCase() + " ";
      return text.toLowerCase().startsWith(prefix)
        ? text.slice(categoryText.length).trimStart()
        : text;
    }

    const numberFormats = new Map();
    function formatNumberClient(value) {
      const n = Number(value || 0);

      const locale = currentLanguage === "en"
        ? "en-US"
        : currentLanguage === "es"
          ? "es-ES"
          : "pt-BR";

      const minimumFractionDigits = n % 1 === 0 ? 0 : 2;
      const key = locale + minimumFractionDigits;
      if (!numberFormats.has(key)) {
        numberFormats.set(key, new Intl.NumberFormat(locale, { minimumFractionDigits, maximumFractionDigits: 2 }));
      }
      return numberFormats.get(key).format(n);
    }

    function formatRankClient(value) {
      const n = Number(value || 0);
      return n ? "#" + n : "NR";
    }

    function getAvailableBirthYears() {
      return [...new Set(
        rankingData
          .map((row) => Number(row.birth_year || 0))
          .filter((year) => year > 0)
      )].sort((a, b) => a - b);
    }

    function getOutgoingBirthYear() {
      if (officialRankingDate === "2026-12-28") return 2009;
      const calculatedAt = generatedAt ? new Date(generatedAt) : new Date();
      const currentYear = Number.isNaN(calculatedAt.getTime())
        ? new Date().getFullYear()
        : calculatedAt.getFullYear();
      const expectedOutgoingYear = currentYear - 18;
      const years = getAvailableBirthYears();

      return years.includes(expectedOutgoingYear)
        ? expectedOutgoingYear
        : years[0] || expectedOutgoingYear;
    }

    function populateGenerationRankingFilter() {
      const selectedValue = generationRankingFilter.value || "ALL";
      const outgoingYear = getOutgoingBirthYear();
      const turnoverLabel = t("turnover") + " (" + (outgoingYear + 1) + "+)";

      generationRankingFilter.innerHTML =
        '<option value="ALL">' + t("fullRanking") + '</option>' +
        '<option value="TURNOVER">' + turnoverLabel + '</option>' +
        '<option value="2010_PLUS">' + (outgoingYear + 2) + '+</option>' +
        '<option value="2011_PLUS">' + (outgoingYear + 3) + '+</option>';
      generationRankingFilter.value = selectedValue;

      if (turnoverRankingButton) {
        turnoverRankingButton.textContent = (outgoingYear + 1) + "+";
        turnoverRankingButton.title = t("turnoverTitle") + outgoingYear;
      }

      const fullRankingButton = rankingModeButtons.find((button) =>
        button.getAttribute("data-ranking-mode-option") === "ALL"
      );
      if (fullRankingButton) fullRankingButton.textContent = t("fullRanking");

      const ranking2010Button = rankingModeButtons.find((button) =>
        button.getAttribute("data-ranking-mode-option") === "2010_PLUS"
      );
      if (ranking2010Button) ranking2010Button.textContent = (outgoingYear + 2) + "+";

      const ranking2011Button = rankingModeButtons.find((button) =>
        button.getAttribute("data-ranking-mode-option") === "2011_PLUS"
      );
      if (ranking2011Button) ranking2011Button.textContent = (outgoingYear + 3) + "+";
    }

    function getGenerationMinimumYear() {
      const value = generationRankingFilter.value;

      if (value === "TURNOVER") return getOutgoingBirthYear() + 1;
      if (value === "2010_PLUS") return getOutgoingBirthYear() + 2;
      if (value === "2011_PLUS") return getOutgoingBirthYear() + 3;

      return 0;
    }

    function isGenerationRankingActive() {
      return generationRankingFilter.value !== "ALL";
    }

    function isBrazilCountryFilterActive() {
      return selectedCountry && selectedCountry.code === "BRA";
    }

    function isTrackedBrazilPlayer(row) {
      const liveRank = Number(row.live_rank || 0);
      const officialRank = Number(row.official_rank || 0);

      return (
        (liveRank > 0 && liveRank <= brazilRankLimitPerGender) ||
        (officialRank > 0 && officialRank <= brazilRankLimitPerGender)
      );
    }

    function getGenerationLabel() {
      const selectedOption = generationRankingFilter.options[generationRankingFilter.selectedIndex];
      return selectedOption ? selectedOption.textContent : t("fullRanking");
    }

    function getFlagHtml(row) {
      const iso2 = String(row.country_iso2 || "").toLowerCase();

      if (!iso2) return "";

      const country = escapeHtmlClient(row.country || "");
      const countryName = escapeHtmlClient(row.country_name || row.country || "");

      return '<img class="country-flag" src="https://flagcdn.com/24x18/' + iso2 + '.png" alt="' + country + '" title="' + countryName + '" loading="lazy" />';
    }

    function formatChange(value) {
      const n = Number(value || 0);

      if (!n) return "0";
      if (n > 0) return "+" + n;
      return String(n);
    }

    function movementClass(value) {
      const n = Number(value || 0);

      if (n > 0) return "up";
      if (n < 0) return "down";
      return "same";
    }

    function statusTags(row) {
      return "";
    }

    function getBalanceClass(value) {
      const n = Number(value || 0);
      if (n > 0) return "green";
      if (n < 0) return "red";
      return "gray";
    }

    function getBalanceSign(value) {
      const n = Number(value || 0);
      if (n > 0) return "+";
      return "";
    }

    function getPointsHtml(row) {
      const balance = Number(row.points_change_vs_official || 0);
      const balanceClass = getBalanceClass(balance);
      const balanceSign = getBalanceSign(balance);
      const balanceTone = balanceClass === 'green'
        ? 'positive'
        : balanceClass === 'red'
          ? 'negative'
          : 'neutral';
      const isExpanded = expandedPointsPlayerId === row.player_id;
      const liveDetails = row.point_details?.live || [];
      const dropDetails = row.point_details?.drops || [];
      const hasDetails =
        liveDetails.length ||
        dropDetails.length;
      const buttonLabel = "i";
      const buttonTitle = isExpanded ? t("hidePointDetails") : t("showPointDetails");
      const buttonClass = isExpanded ? "points-info-button active" : "points-info-button";
      if (row.total_only) return '<span title="' + t("totalOnly") + '">' +
        formatNumberClient(row.live_points) + ' <small>' + t("officialTotal") + '</small></span>';

      return '<div class="points-cell">' +
             '<div class="points-main">' +
             '<span class="points">' + formatNumberClient(row.live_points) + '</span>' +
             '<span class="points-balance ' + balanceTone + '">' +
             balanceSign + formatNumberClient(balance) +
             '</span>' +
             (hasDetails
               ? '<button class="' + buttonClass + '" type="button" title="' + buttonTitle + '" aria-label="' + buttonTitle + '" onclick="togglePointsInfo(event, \\'' + escapeHtmlClient(row.player_id) + '\\')">' + buttonLabel + '</button>'
               : '') +
             '</div>' +
             '</div>';
    }

    function getPointDetailLineHtml(item, sign, className) {
      const impact = Number(item.impact_points || 0);
      const yearText = item.year ? ' ' + escapeHtmlClient(item.year) : '';
      const eventText = item.event ? ' · ' + escapeHtmlClient(item.event) : '';
      const categoryClass = getCategoryClass(item.category);

      return '<div class="points-detail-line ' + categoryClass + '">' +
             '<span class="points-detail-impact ' + className + '">' + sign + formatNumberClient(impact) + '</span>' +
             (item.category ? ' ' + getCategoryChipHtml(item.category) : '') +
             ' · <span class="tournament-name">' + escapeHtmlClient(item.tournament || t("tournament")) + '</span>' +
             yearText +
             eventText +
             '</div>';
    }

    function getPointsDetailSectionHtml(title, items, sign, className) {
      if (!items.length) return "";

      return '<div class="points-detail-section">' +
             '<div class="points-detail-title">' + title + '</div>' +
             items.map((item) => getPointDetailLineHtml(item, sign, className)).join("") +
             '</div>';
    }

    function getPointsDetailHtml(row) {
      const liveDetails = row.point_details?.live || [];
      const dropDetails = row.point_details?.drops || [];

      return '<div class="points-detail">' +
             getPointsDetailSectionHtml(t("entering"), liveDetails, "+", "up") +
             getPointsDetailSectionHtml(t("dropping"), dropDetails, "-", "down") +
             '</div>';
    }

    function getWeekRoundDisplay(round) {
      const text = String(round || "").trim();
      const upper = text.toUpperCase();

      if (/^Q[1-3]$/.test(upper) || upper === "Q") return upper;
      if (upper === "WR" || upper === "WINNER" || upper === "CHAMPION") return "W";
      if (upper === "RU" || upper === "RUNNER-UP" || upper === "RUNNER UP") return "F";
      if (upper === "FINAL" || upper === "FINALS" || upper === "FINAL ROUND") return "F";
      if (upper === "SEMI-FINAL" || upper === "SEMI-FINALS" || upper === "SEMIFINAL" || upper === "SEMIFINALS") return "SF";
      if (upper === "QUARTER-FINAL" || upper === "QUARTER-FINALS" || upper === "QUARTERFINAL" || upper === "QUARTERFINALS") return "QF";

      const match = upper.match(/\\b(R128|R64|R32|R16|QF|SF|F|W)\\b/);
      return match ? match[1] : text;
    }

    const journeyDialog = document.getElementById('journeyDialog');
    let journeyRequest = 0;
    function journeyText(pt, en, es) { return currentLanguage === 'en' ? en : currentLanguage === 'es' ? es : pt; }
    document.addEventListener('click', async (event) => {
      const trigger = event.target.closest('[data-journey-player]');
      if (!trigger) return;
      event.stopPropagation();
      const row = rankingData.find(r => r.player_id === trigger.dataset.journeyPlayer);
      if (!row) return;
      const request = ++journeyRequest;
      const content = document.getElementById('journeyContent');
      const mode = trigger.dataset.journeyMode;
      const heading = '<h2 id="journeyTitle">' + journeyText('Jogos da semana', 'This week’s matches', 'Partidos de la semana') + '</h2><strong class="journey-athlete">' + escapeHtmlClient(row.player_name) + '</strong>';
      content.innerHTML = heading + '<p>' + journeyText('Carregando…', 'Loading…', 'Cargando…') + '</p>';
      journeyDialog.showModal();
      try {
        await loadPlayerDetails(row);
        if (request !== journeyRequest || !journeyDialog.open) return;
        const games = window.__rankingPlayerDetails?.[row.player_id]?.games || [];
        const types = trigger.dataset.journeyEvent === 'combined' ? ['singles', 'doubles'] : [trigger.dataset.journeyEvent];
        const playerLine = (player, winner = false) => '<span class="journey-inline-player">' + getFlagHtml({ country_iso2: player.iso2, country: player.country }) + '<span class="journey-player-text">' + (winner ? '<strong>' : '<span>') + escapeHtmlClient(player.name) + (winner ? '</strong>' : '</span>') + (player.rank ? ' <span class="journey-inline-rank" title="' + journeyText('Ranking oficial ITF Junior', 'Official ITF Junior ranking', 'Ranking oficial ITF Junior') + '">(#' + escapeHtmlClient(player.rank) + ')</span>' : '') + '</span></span>';
        const teamHtml = (players, fallback, winner = false) => players?.length ? players.map(player => playerLine(player, winner)).join('<span class="journey-pair-divider"> / </span>') : (winner ? '<strong>' + escapeHtmlClient(fallback) + '</strong>' : escapeHtmlClient(fallback));
        const roundLabel = g => {
          const raw = String(g.round || '').trim();
          const short = getWeekRoundDisplay(raw).toUpperCase();
          const labels = {
            F: ['Final', 'Final', 'Final'], SF: ['Semifinal', 'Semifinal', 'Semifinal'],
            QF: ['Quartas de final', 'Quarterfinal', 'Cuartos de final'],
            R16: ['Oitavas de final', 'Round of 16', 'Octavos de final'],
            R32: ['Rodada de 32', 'Round of 32', 'Ronda de 32'],
            R64: ['Rodada de 64', 'Round of 64', 'Ronda de 64'],
            R128: ['Rodada de 128', 'Round of 128', 'Ronda de 128'],
            W: ['Final', 'Final', 'Final'],
          };
          const numbered = raw.match(/^(\\d+)(?:st|nd|rd|th)?\\s*(?:round|rodada)$/i);
          let label = labels[short] ? journeyText(...labels[short]) : numbered ? journeyText(numbered[1] + 'ª rodada', 'Round ' + numbered[1], numbered[1] + 'ª ronda') : raw;
          if (/round.?robin/i.test(raw)) label = journeyText('Fase de grupos', 'Group stage', 'Fase de grupos');
          return label + (g.qualifying ? ' · Qualifying' : '');
        };
        const card = g => {
          const pending = journeyText('Adversário a definir', 'Opponent to be determined', 'Rival por definir');
          const status = g.status === 'BYE' ? 'Bye' : g.status === 'WO' || g.status === 'W/O' ? 'W/O' : g.status === 'RET' ? journeyText('Desistência', 'Retired', 'Retiro') : g.status || '';
          const own = teamHtml(g.team, row.player_name, g.result === 'win' && g.status !== 'BYE');
          const other = teamHtml(g.opponents, g.opponent || (g.status === 'BYE' ? 'Bye' : pending), g.result === 'loss');
          let score = g.score || '';
          if (g.result === 'loss') score = score.replace(/(\\d+)[–-](\\d+)/g, '$2–$1');
          score = score.replace(/[–-]/g, '/').split(' ').filter(Boolean).join(' - ');
          return '<div class="journey-game"><div class="journey-meta"><span>' + escapeHtmlClient(g.tournament) + '</span><span class="journey-round">' + escapeHtmlClient(roundLabel(g)) + '</span></div><div class="journey-match-line">' +
            '<div class="journey-match-side">' + (g.result === 'loss' ? other : own) + '</div><span class="journey-connector">vs</span><div class="journey-match-side">' + (g.result === 'loss' ? own : other) + '</div><div class="journey-match-footer">' +
            (score ? ' <strong class="journey-inline-score">(' + escapeHtmlClient(score) + ')</strong>' : '') + (status ? ' <span class="journey-inline-rank">' + escapeHtmlClient(status) + '</span>' : '') + '</div></div></div>';
        };
        content.innerHTML = heading + types.map(type => {
          const list = games.filter(g => g.event === type);
          const history = [...list].reverse();
          return '<section class="journey-event"><h3>' + (type === 'singles' ? journeyText('Simples', 'Singles', 'Individual') : journeyText('Duplas', 'Doubles', 'Dobles')) + '</h3><div class="journey-order">' + journeyText('Mais recente → primeira rodada', 'Latest → first round', 'Más reciente → primera ronda') + '</div><div class="journey-timeline">' + (history.length ? history.map((game, index) => '<div class="journey-stage">' + (!game.result && game.status !== 'BYE' ? '<span class="journey-stage-label">' + journeyText('A disputar', 'Upcoming', 'Por disputar') + '</span>' : index === 0 ? '<span class="journey-stage-label">' + journeyText('Último resultado', 'Latest result', 'Último resultado') + '</span>' : '') + card(game) + '</div>').join('') : '<p>' + journeyText('Nenhum jogo disponível.', 'No matches available.', 'No hay partidos disponibles.') + '</p>') + '</div></section>';
        }).join('') + (mode === 'next' ? '<div class="journey-projection"><span>' + journeyText('Pontos se vencer', 'Points with a win', 'Puntos si gana') + '</span><strong>' + escapeHtmlClient(formatNumberClient(row.next_round_scenarios.find(s => s.eventType === trigger.dataset.journeyEvent)?.projectedTotal)) + '</strong></div>' : '');
      } catch { content.innerHTML = heading + '<p>' + journeyText('Não foi possível carregar. Feche e tente novamente.', 'Could not load. Close and try again.', 'No se pudo cargar. Cierra e inténtalo de nuevo.') + '</p>'; }
    }, true);
    journeyDialog.addEventListener('click', e => { if (e.target === journeyDialog && (e.clientX < journeyDialog.getBoundingClientRect().left || e.clientX > journeyDialog.getBoundingClientRect().right || e.clientY < journeyDialog.getBoundingClientRect().top || e.clientY > journeyDialog.getBoundingClientRect().bottom)) journeyDialog.close(); });

    function getWeekRoundHtml(round) {
      const display = getWeekRoundDisplay(round);
      if (display.toUpperCase() === "W") return '<span class="trophy">🏆</span>';
      return escapeHtmlClient(display);
    }

    function getWeekResultHtml(label, summary, row, eventType) {
      if (!summary) return "";

      const eliminated = summary.includes("❌");
      const round = summary
        .replace(/^Simples:\\s*/i, "")
        .replace(/^Duplas:\\s*/i, "")
        .replace(/❌/g, "")
        .trim();
      const isTitle = round.toUpperCase() === "W";
      const className = [
        "week-result-item",
        eliminated ? "eliminated" : "",
        isTitle ? "title" : "",
      ].filter(Boolean).join(" ");

      return '<button type="button" class="journey-trigger ' + className + '" data-journey-player="' + escapeHtmlClient(row.player_id) + '" data-journey-event="' + eventType + '" data-journey-mode="last">' +
             label + ' <strong>' + getWeekRoundHtml(round || "-") + '</strong>' +
             (eliminated ? ' <span class="out">×</span>' : '') +
             '</button>';
    }

    function getPlayingHtml(row) {
      if (!row.playing_this_week) {
        return '<span class="dash">-</span>';
      }

      const p = row.playing_this_week;
      const categoryClass = getCategoryClass(p.category);
      const tournamentName = getTournamentDisplayNameClient(
        p.tournament || t("weekTournament"),
        p.category
      );
      const resultChips = [
        getWeekResultHtml("🎾", p.singlesSummary, row, "singles"),
        getWeekResultHtml("👥", p.doublesSummary, row, "doubles"),
      ].filter(Boolean).join('<span class="week-result-separator">·</span>');

      return \`
        <div class="week-tournament \${categoryClass}">
          \${getCategoryChipHtml(p.category)}
          <strong class="tournament-name">\${escapeHtmlClient(tournamentName)}</strong>
        </div>
        \${resultChips ? '<div class="week-sub ' + categoryClass + '">' + resultChips + '</div>' : ''}
      \`;
    }

    function getNextRoundHtml(row) {
      if (!row.next_round_scenarios || !row.next_round_scenarios.length) {
        return '<span class="dash">-</span>';
      }

      return getProjectionListHtml(row, row.next_round_scenarios, true);
    }

    function getScenarioEventLabel(scenario) {
      if (scenario.eventType === "singles") return "🎾";
      if (scenario.eventType === "doubles") return "👥";
      if (scenario.eventType === "combined") return "🎾+👥";
      return "";
    }

    function getProjectionRoundHtml(round) {
      const text = escapeHtmlClient(round);
      const parts = text.split("/");

      if (parts.some((part) => part.toUpperCase() === "W")) {
        return '<span class="trophy">🏆</span>';
      }

      return parts
        .map((part) => part.toUpperCase() === "W" ? '<span class="trophy">🏆</span>' : part)
        .join("/");
    }

    function isTitleProjection(round) {
      return String(round || "")
        .split("/")
        .some((part) => part.toUpperCase() === "W");
    }

    function getProjectionItemHtml(scenario) {
      const eventLabel = getScenarioEventLabel(scenario);
      const roundHtml = getProjectionRoundHtml(scenario.targetRound);
      const pointsHtml = formatNumberClient(scenario.projectedTotal);
      const isTitle = isTitleProjection(scenario.targetRound);

      if (isTitle) {
        return \`
            <div class="projection-item projection-item-title">
              <span class="projection-main">\${roundHtml}</span>
              <span class="projection-chip">\${eventLabel}</span>
              <span class="projection-points">\${pointsHtml}</span>
            </div>
          \`;
      }

      return \`
            <div class="projection-item">
              <span class="projection-chip">\${eventLabel}</span>
              <span class="projection-main">\${roundHtml}</span>
              <span class="projection-points">\${pointsHtml}</span>
            </div>
          \`;
    }

    function getProjectionListHtml(row, scenarios, interactive = false) {
      const categoryClass = row.playing_this_week
        ? getCategoryClass(row.playing_this_week.category)
        : "";

      return '<div class="projection-list ' + categoryClass + '">' +
        scenarios
          .map((scenario) => interactive ? '<button type="button" class="journey-trigger" data-journey-player="' + escapeHtmlClient(row.player_id) + '" data-journey-event="' + scenario.eventType + '" data-journey-mode="next">' + getProjectionItemHtml(scenario).replace(/<div/g, '<span').replaceAll('</div>', '</span>') + '</button>' : getProjectionItemHtml(scenario))
          .join("") +
        '</div>';
    }

    function getTitleHtml(row) {
      if (!row.title_scenarios || !row.title_scenarios.length) {
        return '<span class="dash">-</span>';
      }

      return getProjectionListHtml(row, row.title_scenarios);
    }

    const favoriteKey = "jlr-favorites-v1";
    const favoritesFilter = document.getElementById("favoritesFilter");
    const favoritesStatus = document.getElementById("favoritesStatus");
    const starIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 3.06 6.2 6.84 1-4.95 4.82 1.17 6.81L12 17.61l-6.12 3.22 1.17-6.81L2.1 9.2l6.84-1Z"/></svg>';
    favoritesFilter.insertAdjacentHTML("afterbegin", starIcon);
    let favoritesOnly = false;
    let temporaryFavorites = false;
    let favorites = readFavorites();

    function readFavorites() {
      try {
        const ids = JSON.parse(readPreference(favoriteKey, "[]"));
        if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === "string" && id));
      } catch { /* Ignore unreadable browser data. */ }
      return new Set();
    }

    function favoriteButton(row) {
      const active = favorites.has(row.player_id);
      const label = escapeHtmlClient(t(active ? "favoriteRemove" : "favoriteAdd") + " · " + row.player_name);
      return '<button type="button" class="favorite-toggle" data-favorite="' + escapeHtmlClient(row.player_id) +
        '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + active +
        '" onclick="toggleFavorite(event)">' + starIcon + '</button>';
    }

    function availableFavorite(row) {
      return favorites.has(row.player_id) && (Number(row.live_rank) <= publicRankLimitPerGender ||
        (row.country === "BRA" && isTrackedBrazilPlayer(row)));
    }

    function updateFavorites(visible) {
      favoritesFilter.setAttribute("aria-pressed", String(favoritesOnly));
      setText("favoritesLabel", t("favorites"));
      setText("favoritesCount", String(favorites.size));
      setText("tableHint", t(!favoritesOnly ? "tableHint" : favorites.size ? "favoriteHint" : "favoriteEmpty"));
      favoritesStatus.replaceChildren();
      if (temporaryFavorites) {
        setText("tableHint", t("favoriteTemporary"));
      }
      if (!favoritesOnly) return;

      let available = 0;
      for (const button of genderButtons) {
        const gender = button.dataset.genderOption;
        const count = rowsByGender[gender].filter(availableFavorite).length;
        available += count;
        button.textContent += " (" + count + ")";
        if (gender !== genderFilter.value || visible || !favorites.size) continue;
        favoritesStatus.append(t(count ? "favoriteFiltered" : "favoriteCategory") + " ");
        if (count) {
          const clear = document.createElement("button");
          clear.type = "button";
          clear.textContent = t("favoriteClear");
          clear.onclick = () => {
            searchInput.value = "";
            playingOnlyFilter.checked = false;
            generationRankingFilter.value = "ALL";
            clearCountrySelection();
            favoritesFilter.focus();
          };
          favoritesStatus.append(clear);
        }
      }
      if (favorites.size > available) favoritesStatus.append(t("favoriteUnavailable") + " (" + (favorites.size - available) + ")");
    }

    function refreshFavorites() {
      // Only rebuild the list when membership affects the displayed rows.
      if (favoritesOnly) renderTable({ preserveLimit: true });
      else updateFavorites();
      const scope = favoritesOnly ? profileCard : document;
      for (const button of scope.querySelectorAll(".favorite-toggle")) {
        const id = button.dataset.favorite;
        const active = favorites.has(id);
        if (button.getAttribute("aria-pressed") === String(active)) continue;
        const row = rankingData.find(item => item.player_id === id);
        if (row) button.outerHTML = favoriteButton(row);
      }
    }

    function toggleFavorite(event) {
      event.stopPropagation();
      const button = event.currentTarget;
      const id = button.dataset.favorite;
      const inProfile = profileCard.contains(button);
      if (!temporaryFavorites) favorites = readFavorites();
      if (favorites.has(id)) favorites.delete(id);
      else favorites.add(id);
      temporaryFavorites = !savePreference(favoriteKey, JSON.stringify([...favorites]));
      refreshFavorites();
      const next = inProfile ? profileCard.querySelector(".favorite-toggle")
        : Array.from(rankingBody.querySelectorAll(".favorite-toggle")).find(el => el.dataset.favorite === id);
      (next || favoritesFilter).focus({ preventScroll: true });
    }

    favoritesFilter.addEventListener("click", () => {
      favoritesOnly = !favoritesOnly;
      if (favoritesOnly && !rowsByGender[genderFilter.value].some(availableFavorite)) {
        const other = genderFilter.value === "M" ? "F" : "M";
        if (rowsByGender[other].some(availableFavorite)) genderFilter.value = other;
      }
      renderTable();
    });
    window.addEventListener("storage", event => {
      if ((event.key === favoriteKey || event.key === null) && !temporaryFavorites) {
        favorites = readFavorites();
        refreshFavorites();
      }
    });

    function makeRowFilter() {
      const gender = genderFilter.value;
      const athleteSearch = normalizeSearchText(searchInput.value);
      const minimumBirthYear = getGenerationMinimumYear();
      const playingOnly = playingOnlyFilter.checked;

      const limitRanks = !isBrazilCountryFilterActive() && !isGenerationRankingActive();
      return function passesFilters(row) {
        if (row.gender !== gender) return false;
        if (favoritesOnly && !availableFavorite(row)) return false;
        if (
          !favoritesOnly && limitRanks &&
          Number(row.live_rank || 0) > publicRankLimitPerGender
        ) {
          return false;
        }

        if (minimumBirthYear && Number(row.birth_year || 0) < minimumBirthYear) {
          return false;
        }

        if (playingOnly && !row.playing_this_week) {
          return false;
        }

        if (athleteSearch && !matchesAthlete(row, athleteSearch)) {
          return false;
        }

        if (
          selectedCountry &&
          String(row.country || "").toUpperCase() !== selectedCountry.code
        ) {
          return false;
        }

        if (isBrazilCountryFilterActive() && !isTrackedBrazilPlayer(row)) {
          return false;
        }

        return true;
      };
    }

    function getRankBasis(row) {
      return sortColumn === "OFFICIAL_RANK"
        ? Number(row.official_rank || 0)
        : Number(row.live_rank || 0);
    }

    function withGenerationRanks(rows) {
      if (!isGenerationRankingActive()) return rows;

      const rankValue = (value) => {
        const n = Number(value || 0);
        return n > 0 ? n : Number.MAX_SAFE_INTEGER;
      };
      const gender = genderFilter.value;
      const minimumBirthYear = getGenerationMinimumYear();
      const eligibleRows = rankingData.filter((row) =>
        row.gender === gender &&
        (!minimumBirthYear || Number(row.birth_year || 0) >= minimumBirthYear)
      );

      const byLive = [...eligibleRows].sort((a, b) =>
        rankValue(a.live_rank) - rankValue(b.live_rank)
      );
      const byOfficial = [...eligibleRows].sort((a, b) =>
        rankValue(a.official_rank) - rankValue(b.official_rank)
      );
      const liveRanks = new Map();
      const officialRanks = new Map();

      byLive.forEach((row, index) => liveRanks.set(row.player_id, index + 1));
      byOfficial.forEach((row, index) => officialRanks.set(row.player_id, index + 1));

      return rows.map((row) => ({
        ...row,
        generation_live_rank: liveRanks.get(row.player_id),
        generation_official_rank: officialRanks.get(row.player_id),
      }));
    }

    function getDisplayRank(row) {
      if (!isGenerationRankingActive()) return getRankBasis(row);

      return sortColumn === "OFFICIAL_RANK"
        ? Number(row.generation_official_rank || 0)
        : Number(row.generation_live_rank || 0);
    }

    function passesDisplayLimit(row) {
      if (favoritesOnly) return availableFavorite(row);
      if (isBrazilCountryFilterActive()) return true;
      if (!isGenerationRankingActive()) return true;

      // Generation rank is used for ordering the filtered table, but the
      // public cutoff remains based on the player's global ranking.
      const rank = getRankBasis(row);

      return rank > 0 && rank <= publicRankLimitPerGender;
    }

    function sortRows(rows) {
      const rankValue = (value) => {
        const n = Number(value || 0);
        return n > 0 ? n : Number.MAX_SAFE_INTEGER;
      };

      return [...rows].sort((a, b) => {
        let result = 0;

        if (sortColumn === "OFFICIAL_RANK") {
          if (isGenerationRankingActive()) {
            result = rankValue(a.generation_official_rank) - rankValue(b.generation_official_rank);
          } else {
            result = rankValue(a.official_rank) - rankValue(b.official_rank);
          }
        } else if (sortColumn === "RANK" && isGenerationRankingActive()) {
          result = rankValue(a.generation_live_rank) - rankValue(b.generation_live_rank);
        } else if (sortColumn === "PLAYER") {
          result = normalizeSearchText(a.player_name).localeCompare(
            normalizeSearchText(b.player_name),
            "pt-BR"
          );
        } else if (sortColumn === "YEAR") {
          result = rankValue(a.birth_year) - rankValue(b.birth_year);
        } else {
          result = rankValue(a.live_rank) - rankValue(b.live_rank);
        }

        if (result === 0) {
          result = rankValue(a.live_rank) - rankValue(b.live_rank);
        }

        return sortDirection === "desc" ? -result : result;
      });
    }

    function updateSortHeaders() {
      document.querySelectorAll("[data-sort-header]").forEach((button) => {
        const key = button.getAttribute("data-sort-header");
        button.classList.toggle("active", key === sortColumn || (key === "RANK" && sortColumn === "OFFICIAL_RANK"));
      });

      document.querySelectorAll("[data-sort-indicator]").forEach((indicator) => {
        const key = indicator.getAttribute("data-sort-indicator");
        const active = key === sortColumn || (key === "RANK" && sortColumn === "OFFICIAL_RANK");
        indicator.textContent = active
          ? (sortDirection === "asc" ? "↑" : "↓")
          : "↕";
      });

      const rankHeaderLabel = document.getElementById("rankHeaderLabel");
      if (rankHeaderLabel) {
        rankHeaderLabel.innerHTML = sortColumn === "OFFICIAL_RANK"
          ? t("officialRankHeader")
          : t("liveRankHeader");
      }

      const playerHeaderLabel = document.getElementById("playerHeaderLabel");
      if (playerHeaderLabel) {
        playerHeaderLabel.textContent = t("athlete");
      }

      const pointsHeaderLabel = document.getElementById("pointsHeaderLabel");
      if (pointsHeaderLabel) {
        pointsHeaderLabel.textContent = sortColumn === "OFFICIAL_RANK"
          ? t("officialPoints")
          : t("livePoints");
      }

      setText("yearHeaderLabel", t("year"));

      const rankingContext = document.getElementById("rankingContext");
      if (rankingContext) {
        rankingContext.textContent = sortColumn === "OFFICIAL_RANK"
          ? t("officialItfRanking") + ": " + officialRankingDate
          : t("officialBase") + ": " + officialRankingDate;
        if (officialRankingDate === "2026-12-28") {
          rankingContext.textContent += " · " + ({
            "pt-BR": "Projeção 2027: nascidos em 2009 ou depois, entre os atletas acompanhados",
            en: "2027 projection: tracked players born in 2009 or later",
            es: "Proyección 2027: jugadores seguidos nacidos en 2009 o después"
          })[currentLanguage];
        }
      }
    }

    function updateGenderControl() {
      genderButtons.forEach((button) => {
        button.textContent = t(button.dataset.genderOption === "M" ? "boys" : "girls");
        const active = button.getAttribute("data-gender-option") === genderFilter.value;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }

    function updateRankingModeControl() {
      rankingModeButtons.forEach((button) => {
        const active = button.getAttribute("data-ranking-mode-option") === generationRankingFilter.value;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }

    function setTableSort(column) {
      if (sortColumn === column) {
        sortDirection = sortDirection === "asc" ? "desc" : "asc";
      } else {
        sortColumn = column;
        sortDirection = "asc";
      }

      if (Array.from(sortFilter.options).some((option) => option.value === sortColumn)) {
        sortFilter.value = sortColumn;
      }

      renderTable();
    }

    function renderTournaments() {
      const surfaceLegendHtml = ["clay", "hard", "grass", "carpet"].map((surfaceKey) =>
        '<span class="tournament-color-legend-item surface-' + surfaceKey + '">' +
          '<span class="tournament-color-dot" aria-hidden="true"></span>' +
          '<span>' + escapeHtmlClient(getSurfaceLabel(surfaceKey)) + '</span>' +
        '</span>'
      ).join("");
      const groupsHtml = tournamentGroups.map((group) => {
        const categoryClass = getCategoryClass(group.category);

        return \`
          <div class="tournament-group \${categoryClass}">
            <div class="tournament-category-head">\${getCategoryChipHtml(group.category)}</div>
            <div class="tournament-list">
              \${group.items.map((item) => {
                const surfaceKey = item.surfaceKey || getSurfaceKeyClient(item.surface, item.surfaceCode);
                const className = ["week-tournament-name", getSurfaceClass(surfaceKey)].filter(Boolean).join(" ");
                const isComplete = item.totalMatches > 0 && item.progressPercent >= 100;
                const nameHtml = item.tournamentLink
                  ? '<a class="' + className + '" title="' + escapeHtmlClient(item.name) + '" href="' + escapeHtmlClient(item.tournamentLink) + '" target="_blank" rel="noopener noreferrer">' + escapeHtmlClient(item.displayName || item.name) + '</a>'
                  : '<span class="' + className + '" title="' + escapeHtmlClient(item.name) + '">' + escapeHtmlClient(item.displayName || item.name) + '</span>';
                const matchDetail = item.totalMatches
                  ? item.completedMatches + '/' + item.totalMatches + ' ' + t("matchesCompleted")
                  : t("loading");
                const progressLabel = isComplete ? "✓ 100%" : item.progressPercent + "%";

                return \`
                  <div class="tournament-progress-item \${isComplete ? "is-complete" : ""}" title="\${escapeHtmlClient(matchDetail)}">
                    <div class="tournament-progress-head">
                      \${nameHtml}
                      <span class="tournament-progress-value">\${progressLabel}</span>
                    </div>
                    <div class="tournament-progress-track" role="progressbar" aria-label="\${escapeHtmlClient(item.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="\${item.progressPercent}">
                      <div class="tournament-progress-fill" style="width: \${item.progressPercent}%"></div>
                    </div>
                  </div>
                \`;
              }).join("")}
            </div>
          </div>
        \`;
      }).join("");

      weekTournaments.innerHTML = groupsHtml
        ? '<div class="tournament-color-legend" aria-label="' + escapeHtmlClient(t("surfaceColors")) + '">' + surfaceLegendHtml + '</div>' + groupsHtml
        : '<span class="small">' + escapeHtmlClient(t("noWeekTournaments")) + '</span>';
    }

    function renderResultCards(results) {
      if (!results.length) {
        return '<div class="profile-empty">' + t("noResult") + '</div>';
      }

      return results.map((item) => {
        const cardClass = item.counting ? "counting" : "not-counting";
        const source = item.source ? ' · ' + escapeHtmlClient(item.source) : '';
        const categoryClass = getCategoryClass(item.category);
        const details = [
          item.date,
          getWeekRoundDisplay(item.round),
        ].filter(Boolean).map(escapeHtmlClient).join(" · ");

        return \`
          <div class="result-card \${cardClass}">
            <div class="result-main">
              <span class="result-status-dot" title="\${item.counting ? t("counting") : t("notCounting")}"></span>
              <div class="result-category-scope \${categoryClass}">
                <div class="result-heading">
                  \${getCategoryChipHtml(item.category)}
                  <div>
                    <div class="result-title tournament-name">\${escapeHtmlClient(item.tournament || t("tournament"))}</div>
                    <div class="result-meta">\${details}\${source}</div>
                  </div>
                </div>
              </div>
            </div>
            <div class="result-points">\${formatNumberClient(item.points)} \${t("pointsShort")}</div>
          </div>
        \`;
      }).join("");
    }

    function getRankingContribution(item) {
      const points = Number(item.points || 0);

      return item.eventType === "doubles"
        ? Number((points * 0.25).toFixed(2))
        : points;
    }

    function getSurfaceBreakdown(row) {
      const totals = new Map();
      const allResults = [
        ...(row.point_cartel?.singles || []),
        ...(row.point_cartel?.doubles || []),
      ];

      for (const item of allResults) {
        if (!item.counting) continue;

        const value = getRankingContribution(item);
        if (value <= 0) continue;

        const surfaceKey = item.surfaceKey || getSurfaceKeyClient(item.surface, item.surfaceCode) || "other";
        totals.set(surfaceKey, Number(((totals.get(surfaceKey) || 0) + value).toFixed(2)));
      }

      return [...totals.entries()]
        .map(([surfaceKey, points]) => ({
          surfaceKey,
          points,
          label: getSurfaceLabel(surfaceKey),
          color: getSurfaceColor(surfaceKey),
        }))
        .sort((a, b) => b.points - a.points);
    }

    function renderSurfaceChart(row) {
      const items = getSurfaceBreakdown(row);
      const total = items.reduce((sum, item) => sum + item.points, 0);

      if (!items.length || total <= 0) {
        return \`
          <div class="profile-overview-card chart-card">
            <div class="profile-section-title">
              <span>\${t("surfacePoints")}</span>
            </div>
            <div class="profile-empty">\${t("noSurface")}</div>
          </div>
        \`;
      }

      let cursor = 0;
      const gradient = items.map((item) => {
        const start = cursor;
        const end = cursor + (item.points / total) * 360;
        cursor = end;

        return item.color + " " + start.toFixed(2) + "deg " + end.toFixed(2) + "deg";
      }).join(", ");

      return \`
        <div class="profile-overview-card chart-card">
          <div class="profile-section-title">
            <span>\${t("surfacePoints")}</span>
          </div>
          <div class="surface-chart">
            <div class="surface-donut" style="background: conic-gradient(\${gradient});"></div>
            <div class="surface-legend">
              \${items.map((item) => \`
                <div class="surface-legend-item" style="--surface-color: \${item.color};">
                  <span class="surface-legend-swatch"></span>
                  <span class="surface-legend-label">\${escapeHtmlClient(item.label)} <strong>\${formatNumberClient(item.points)}</strong> · \${formatNumberClient((item.points / total) * 100)}%</span>
                </div>
              \`).join("")}
            </div>
          </div>
        </div>
      \`;
    }

    function getCategoryBreakdown(row) {
      const totals = new Map();
      const allResults = [
        ...(row.point_cartel?.singles || []),
        ...(row.point_cartel?.doubles || []),
      ];

      for (const item of allResults) {
        if (!item.counting) continue;

        const value = getRankingContribution(item);
        if (value <= 0) continue;

        const category = String(item.category || "").trim().toUpperCase() || t("other");
        totals.set(category, Number(((totals.get(category) || 0) + value).toFixed(2)));
      }

      const categoryOrder = ["JGS", "J500", "J300", "J200", "J100", "J60", "J30"];

      return [...totals.entries()]
        .map(([category, points]) => ({
          category,
          points,
          label: category,
          color: getCategoryColor(category),
          order: categoryOrder.includes(category) ? categoryOrder.indexOf(category) : 99,
        }))
        .sort((a, b) => b.points - a.points || a.order - b.order);
    }

    function renderCategoryChart(row) {
      const items = getCategoryBreakdown(row);
      const total = items.reduce((sum, item) => sum + item.points, 0);

      if (!items.length || total <= 0) {
        return \`
          <div class="profile-overview-card chart-card">
            <div class="profile-section-title">
              <span>\${t("categoryPoints")}</span>
            </div>
            <div class="profile-empty">\${t("noCategoryPoints")}</div>
          </div>
        \`;
      }

      let cursor = 0;
      const gradient = items.map((item) => {
        const start = cursor;
        const end = cursor + (item.points / total) * 360;
        cursor = end;

        return item.color + " " + start.toFixed(2) + "deg " + end.toFixed(2) + "deg";
      }).join(", ");

      return \`
        <div class="profile-overview-card chart-card">
          <div class="profile-section-title">
            <span>\${t("categoryPoints")}</span>
          </div>
          <div class="surface-chart">
            <div class="surface-donut" style="background: conic-gradient(\${gradient});"></div>
            <div class="surface-legend">
              \${items.map((item) => \`
                <div class="surface-legend-item" style="--surface-color: \${item.color};">
                  <span class="surface-legend-swatch"></span>
                  <span class="surface-legend-label">\${escapeHtmlClient(item.label)} <strong>\${formatNumberClient(item.points)}</strong> · \${formatNumberClient((item.points / total) * 100)}%</span>
                </div>
              \`).join("")}
            </div>
          </div>
        </div>
      \`;
    }

    function getRoundLabel(round) {
      if (round === "W") return t("champion");
      if (round === "F") return t("final");
      if (round === "SF") return t("semi");
      if (round === "QF") return t("quarter");
      return round;
    }

    function getSimulationRoundOptions(eventType, category) {
      const categoryPoints =
        pointsByCategory[eventType]?.[category] ||
        pointsByCategory[eventType]?.JGS ||
        {};

      return ["R128", "R64", "R32", "R16", "QF", "SF", "F", "W"]
        .filter((round) => Number(categoryPoints[round] || 0) > 0)
        .map((round) => ({
          round,
          points: Number(categoryPoints[round] || 0),
        }));
    }

    function getSimulatedEventDelta(row, eventType, targetRound) {
      if (!targetRound) return 0;

      const category = row.playing_this_week?.category || "";
      const targetRawPoints = Number(
        pointsByCategory[eventType]?.[category]?.[targetRound] ||
        pointsByCategory[eventType]?.JGS?.[targetRound] ||
        0
      );
      const multiplier = eventType === "doubles" ? 0.25 : 1;
      const tournament = normalizeSearchText(row.playing_this_week?.tournament || "");
      const currentResults = (row.point_cartel?.[eventType] || []).filter((item) => {
        const sameTournament = normalizeSearchText(item.tournament) === tournament;
        const sameCategory = String(item.category || "") === category;

        return !(sameTournament && sameCategory && item.source === "LIVE");
      });
      const currentRawTopSix = (row.point_cartel?.[eventType] || [])
        .map((item) => Number(item.points || 0))
        .sort((a, b) => b - a)
        .slice(0, 6)
        .reduce((sum, points) => sum + points, 0);
      const projectedRawTopSix = [
        ...currentResults.map((item) => Number(item.points || 0)),
        targetRawPoints,
      ]
        .sort((a, b) => b - a)
        .slice(0, 6)
        .reduce((sum, points) => sum + points, 0);

      return Number(((projectedRawTopSix - currentRawTopSix) * multiplier).toFixed(2));
    }

    function getProjectedRankForPoints(row, projectedPoints) {
      const minimumBirthYear = getGenerationMinimumYear();

      return 1 + rankingData.filter((item) => {
        if (item.gender !== row.gender) return false;
        if (item.player_id === row.player_id) return false;
        if (isGenerationRankingActive() && Number(item.birth_year || 0) < minimumBirthYear) return false;

        return Number(item.live_points || 0) > projectedPoints;
      }).length;
    }

    function renderSimulatorOptions(options) {
      return '<option value="">-</option>' +
        options
          .map((item) => '<option value="' + item.round + '">' + getRoundLabel(item.round) + ' · ' + formatNumberClient(item.points) + '</option>')
          .join("");
    }

    function renderPointSimulator(row) {
      if (!row.playing_this_week) return "";

      const p = row.playing_this_week;
      const singlesOptions = p.singlesSummary && p.singlesProjectionEligible
        ? getSimulationRoundOptions("singles", p.category)
        : [];
      const doublesOptions = p.doublesSummary && p.doublesProjectionEligible
        ? getSimulationRoundOptions("doubles", p.category)
        : [];

      if (!singlesOptions.length && !doublesOptions.length) return "";

      return \`
        <div class="profile-overview-card simulator-card">
          <div class="profile-section-title">
            <span>\${t("weekSimulator")}</span>
            <span class="profile-section-meta">\${escapeHtmlClient(getTournamentDisplayNameClient(p.tournament, p.category))}</span>
          </div>
          <div class="simulator">
            <div class="simulator-grid">
              <div class="simulator-field">
                <label for="singlesSimulatorSelect">\${t("singles")}</label>
                <select id="singlesSimulatorSelect" \${singlesOptions.length ? "" : "disabled"} onchange="updatePointSimulator()">
                  \${renderSimulatorOptions(singlesOptions)}
                </select>
              </div>
              <div class="simulator-field">
                <label for="doublesSimulatorSelect">\${t("doubles")}</label>
                <select id="doublesSimulatorSelect" \${doublesOptions.length ? "" : "disabled"} onchange="updatePointSimulator()">
                  \${renderSimulatorOptions(doublesOptions)}
                </select>
              </div>
            </div>
            <div class="simulator-result" id="simulatorResult">
              \${t("selectRound")}
            </div>
          </div>
        </div>
      \`;
    }

    function updatePointSimulator() {
      const row = rankingData.find((item) => item.player_id === selectedPlayerId);
      const resultEl = document.getElementById("simulatorResult");
      const singlesSelect = document.getElementById("singlesSimulatorSelect");
      const doublesSelect = document.getElementById("doublesSimulatorSelect");

      if (!row || !resultEl || !singlesSelect || !doublesSelect) return;

      const singlesRound = singlesSelect.value;
      const doublesRound = doublesSelect.value;

      if (!singlesRound && !doublesRound) {
        resultEl.textContent = t("selectRound");
        return;
      }

      const delta =
        getSimulatedEventDelta(row, "singles", singlesRound) +
        getSimulatedEventDelta(row, "doubles", doublesRound);
      const projectedPoints = Number((Number(row.live_points || 0) + delta).toFixed(2));
      const projectedRank = getProjectedRankForPoints(row, projectedPoints);
      const rankGain = Number(row.live_rank || 0) - projectedRank;

      resultEl.innerHTML =
        '<span class="simulator-pill">' + formatNumberClient(projectedPoints) + ' ' + t("pointsShort") + '</span>' +
        '<span class="simulator-pill">' + formatRankClient(projectedRank) + '</span>' +
        '<span>' + (delta >= 0 ? '+' : '') + formatNumberClient(delta) + ' ' + t("pointsShort") +
        (rankGain > 0 ? ' · +' + rankGain + ' ' + t("positionsShort") : '') +
        '</span>';
    }

    function renderCartelSection(title, results) {
      const counting = results.filter((item) => item.counting);
      const total = results.length;

      return \`
        <div class="profile-section">
          <div class="profile-section-title">
            <span>\${title}</span>
            <span class="profile-section-meta">\${counting.length}/\${total}</span>
          </div>
          <div class="result-list">\${renderResultCards(results)}</div>
        </div>
      \`;
    }

    function inflatePointCartelItem(item, eventType) {
      return {
        eventType,
        tournament: item[0] || "",
        category: item[1] || "",
        round: item[2] || "",
        date: item[3] || "",
        points: Number(item[4] || 0),
        surface: item[5] || "",
        surfaceCode: item[6] || "",
        surfaceKey: item[7] || "",
        source: item[8] || "",
        counting: Boolean(item[9]),
      };
    }

    function inflatePointCartel(packed = {}) {
      return {
        singles: (packed.s || []).map((item) => inflatePointCartelItem(item, "singles")),
        doubles: (packed.d || []).map((item) => inflatePointCartelItem(item, "doubles")),
      };
    }

    async function loadPlayerDetails(row) {
      if (!row || row.point_cartel) return row;

      const chunkIndex = Number(row.details_chunk);
      const cached = window.__rankingPlayerDetails?.[row.player_id];
      if (cached) {
        row.point_cartel = inflatePointCartel(cached);
        return row;
      }

      if (!detailChunkPromises.has(chunkIndex)) {
        const fileName = detailFiles[chunkIndex];
        const promise = new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = fileName;
          script.async = true;
          script.onload = resolve;
          script.onerror = () => reject(new Error("Não foi possível carregar " + fileName));
          document.head.appendChild(script);
        }).catch((error) => {
          detailChunkPromises.delete(chunkIndex);
          throw error;
        });
        detailChunkPromises.set(chunkIndex, promise);
      }

      await detailChunkPromises.get(chunkIndex);
      row.point_cartel = inflatePointCartel(
        window.__rankingPlayerDetails?.[row.player_id] || {}
      );
      return row;
    }

    function openProfileModal() {
      profileModal.classList.add("open");
      profileModal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modal-open");
    }

    function renderProfileLoading(row) {
      const flag = getFlagHtml(row);
      profileCard.innerHTML = \`
        <div class="profile-dialog-header">
          <h3 id="profileDialogTitle">\${t("athletePoints")}</h3>
          <button class="modal-close-button" type="button" aria-label="\${t("close")}" onclick="closeProfileModal()">×</button>
        </div>
        <div class="profile-head">
          <div class="profile-flag">\${flag}</div>
          <div>
            <div class="profile-name">\${escapeHtmlClient(row.player_name)}</div>
            <div class="profile-meta">\${formatNumberClient(row.live_points)} \${t("pointsShort")} \${t(row.total_only ? "officialTotal" : "live")}</div>
          </div>
          \${favoriteButton(row)}
        </div>
        <div class="profile-empty">\${t("loading")}</div>
      \`;
      openProfileModal();
    }

    function renderProfile(row) {
      if (!row) {
        profileModal.classList.remove("open");
        profileModal.setAttribute("aria-hidden", "true");
        document.body.classList.remove("modal-open");
        profileCard.innerHTML = \`
          <div class="profile-dialog-header">
            <h3 id="profileDialogTitle">\${t("athletePoints")}</h3>
            <button class="modal-close-button" type="button" aria-label="\${t("close")}" onclick="closeProfileModal()">×</button>
          </div>
          <div class="profile-empty">
            \${t("profileEmpty")}
          </div>
        \`;
        return;
      }

      const flag = getFlagHtml(row);
      const tags = statusTags(row);
      const simulatorHtml = row.total_only ? "" : renderPointSimulator(row);

      profileCard.innerHTML = \`
        <div class="profile-dialog-header">
          <h3 id="profileDialogTitle">\${t("athletePoints")}</h3>
          <button class="modal-close-button" type="button" aria-label="\${t("close")}" onclick="closeProfileModal()">×</button>
        </div>

        <div class="profile-head">
          <div class="profile-flag">\${flag}</div>
          <div>
            <div class="profile-name">\${escapeHtmlClient(row.player_name)}</div>
            <div class="profile-meta">\${formatNumberClient(row.live_points)} \${t("pointsShort")} \${t(row.total_only ? "officialTotal" : "live")}</div>
          </div>
          \${favoriteButton(row)}
        </div>

        \${tags ? '<div class="profile-line">' + tags + '</div>' : ''}

        \${row.total_only ? '<div class="profile-line">' + t("totalOnly") + '</div>' : \`
        <div class="profile-overview">
          \${renderSurfaceChart(row)}
          \${renderCategoryChart(row)}
          \${simulatorHtml}
        </div>
        <div class="cartel-grid">
          \${renderCartelSection(t("singles"), row.point_cartel?.singles || [])}
          \${renderCartelSection(t("doubles"), row.point_cartel?.doubles || [])}
        </div>
        \`}
      \`;
      openProfileModal();
    }

    function getRankingCellHtml(row) {
      if (sortColumn === "OFFICIAL_RANK") {
        const officialRank = isGenerationRankingActive()
          ? Number(row.generation_official_rank || 0)
          : Number(row.official_rank || 0);

        if (isGenerationRankingActive()) {
          return '<span class="rank">' + (officialRank ? officialRank : "NR") + '</span>' +
                 '<div class="rank-meta">' + t("official") + ' ' + formatRankClient(row.official_rank) + '</div>';
        }

        return '<span class="rank">' + (officialRank ? officialRank : "NR") + '</span>';
      }

      if (isGenerationRankingActive()) {
        return '<span class="rank">' + row.generation_live_rank + '</span>' +
               '<div class="rank-meta">' + t("live") + ' ' + formatRankClient(row.live_rank) + '</div>';
      }

      const moveClass = movementClass(row.rank_change_vs_official);

      return '<span class="rank">' + row.live_rank + '</span>' +
             '<span class="rank-change ' + moveClass + '">' + formatChange(row.rank_change_vs_official) + '</span>';
    }

    function getOfficialPointsHtml(row) {
      return '<span class="points">' + formatNumberClient(row.official_points) + '</span>';
    }

    function renderTable({ preserveLimit = false, appendFrom = 0 } = {}) {
      if (!preserveLimit) visibleRowLimit = INITIAL_ROWS;

      const rows = sortRows(
        withGenerationRanks((rowsByGender[genderFilter.value] || rankingData).filter(makeRowFilter()))
          .filter(passesDisplayLimit)
      );
      const renderedRows = rows.slice(0, visibleRowLimit);
      updateSortHeaders();
      updateGenderControl();
      updateFavorites(rows.length);
      updateRankingModeControl();
      document.body.classList.toggle("official-ranking-view", sortColumn === "OFFICIAL_RANK");

      const summaryLocale = currentLanguage === "en"
        ? "en-US"
        : currentLanguage === "es"
          ? "es-ES"
          : "pt-BR";
      const visibleCount = renderedRows.length < rows.length
        ? renderedRows.length.toLocaleString(summaryLocale) + ' de ' + rows.length.toLocaleString(summaryLocale)
        : rows.length.toLocaleString(summaryLocale);
      visibleSummary.innerHTML = '<strong>' + visibleCount + '</strong> ' + t(rows.length === 1 ? "playerShown" : "playersShown") +
        (isBrazilCountryFilterActive()
          ? ' · ' + escapeHtmlClient(t("brazilTop1500Summary"))
          : selectedCountry
            ? ' · ' + escapeHtmlClient(selectedCountry.code)
            : '') +
        (isGenerationRankingActive() ? ' · ' + escapeHtmlClient(getGenerationLabel()) : '');

      if (selectedPlayerId && !profileModal.classList.contains("open") && !rows.some((row) => row.player_id === selectedPlayerId)) {
        selectedPlayerId = "";
        renderProfile(null);
      }

      const markup = renderedRows.slice(appendFrom).map((row) => {
        const selected = selectedPlayerId === row.player_id ? "selected" : "";
        const flag = getFlagHtml(row);
        const pointsCell = sortColumn === "OFFICIAL_RANK"
          ? getOfficialPointsHtml(row)
          : getPointsHtml(row);
        const liveOnlyCells = sortColumn === "OFFICIAL_RANK"
          ? ""
          : \`
            <td class="week-cell live-only">
              \${getPlayingHtml(row)}
            </td>

            <td class="live-only">
              \${getNextRoundHtml(row)}
            </td>

            <td class="live-only">
              \${getTitleHtml(row)}
            </td>
          \`;

        const rowHtml = \`
          <tr class="\${selected}" data-player-id="\${escapeHtmlClient(row.player_id)}" onclick="selectPlayer('\${escapeHtmlClient(row.player_id)}')">
            <td>
              \${getRankingCellHtml(row)}
            </td>

            <td class="player">
              <div class="player-name">\${favoriteButton(row)}\${flag}<button type="button" class="player-link">\${escapeHtmlClient(row.player_name)}</button></div>
            </td>

            <td>\${escapeHtmlClient(row.birth_year || "-")}</td>

            <td>
              \${pointsCell}
            </td>

            \${liveOnlyCells}
          </tr>
        \`;
        if (sortColumn === "OFFICIAL_RANK" || expandedPointsPlayerId !== row.player_id) return rowHtml;

        return rowHtml + \`
          <tr class="points-detail-row">
            <td colspan="7">\${getPointsDetailHtml(row)}</td>
          </tr>
        \`;
      }).join("");

      if (appendFrom) rankingBody.insertAdjacentHTML("beforeend", markup);
      else rankingBody.innerHTML = markup;
      const remainingRows = Math.max(0, rows.length - renderedRows.length);
      loadMoreRowsButton.hidden = remainingRows === 0;
      loadMoreRowsButton.textContent = t("showMore") +
        (remainingRows ? " (" + Math.min(TABLE_ROW_BATCH_SIZE, remainingRows) + ")" : "");
      updateTableScrollHint();
    }

    function updateTableScrollHint() {
      if (!tableScrollWrap || !tableScrollHint) return;
      tableScrollHint.hidden = tableScrollWrap.scrollWidth <= tableScrollWrap.clientWidth + 1;
    }

    function loadMoreRows() {
      const appendFrom = visibleRowLimit;
      visibleRowLimit += TABLE_ROW_BATCH_SIZE;
      renderTable({ preserveLimit: true, appendFrom });
    }

    function updateSelectedRow() {
      rankingBody.querySelectorAll("tr.selected").forEach((row) => row.classList.remove("selected"));
      if (!selectedPlayerId) return;

      const selectedRow = Array.from(rankingBody.rows).find(
        (row) => row.dataset.playerId === selectedPlayerId
      );
      selectedRow?.classList.add("selected");
    }

    async function selectPlayer(playerId) {
      selectedPlayerId = playerId;
      const row = rankingData.find((item) => item.player_id === playerId);
      if (!row) return;

      updateSelectedRow();
      renderProfileLoading(row);
      try {
        await loadPlayerDetails(row);
        if (selectedPlayerId === playerId) renderProfile(row);
      } catch (error) {
        console.error(error);
        row.point_cartel = { singles: [], doubles: [] };
        if (selectedPlayerId === playerId) renderProfile(row);
      }
    }

    function closeProfileModal() {
      selectedPlayerId = "";
      renderProfile(null);
      updateSelectedRow();
    }

    function togglePointsInfo(event, playerId) {
      event.stopPropagation();
      expandedPointsPlayerId = expandedPointsPlayerId === playerId ? "" : playerId;
      const updateButton = (button, active) => {
        button.classList.toggle("active", active);
        button.title = t(active ? "hidePointDetails" : "showPointDetails");
        button.setAttribute("aria-label", button.title);
      };
      const previous = rankingBody.querySelector(".points-info-button.active");
      if (previous) updateButton(previous, false);
      rankingBody.querySelector(".points-detail-row")?.remove();
      if (expandedPointsPlayerId) {
        const button = event.currentTarget;
        updateButton(button, true);
        const row = rankingData.find(item => item.player_id === playerId);
        button.closest("tr").insertAdjacentHTML("afterend",
          '<tr class="points-detail-row"><td colspan="7">' + getPointsDetailHtml(row) + '</td></tr>');
      }
      updateTableScrollHint();
    }

    window.toggleFavorite = toggleFavorite;
    window.selectPlayer = selectPlayer;
    window.togglePointsInfo = togglePointsInfo;
    window.closeProfileModal = closeProfileModal;
    window.setTableSort = setTableSort;
    window.updatePointSimulator = updatePointSimulator;

    loadMoreRowsButton.addEventListener("click", loadMoreRows);
    new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !loadMoreRowsButton.hidden) {
        loadMoreRows();
      }
    }, { rootMargin: "300px" }).observe(loadMoreRowsButton);
    searchInput.addEventListener("input", renderTable);
    countrySearchInput.addEventListener("input", handleCountryInput);
    countrySearchInput.addEventListener("focus", renderCountrySuggestions);
    countrySearchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        const firstMatch = getCountrySuggestions(countrySearchInput.value)[0];
        if (firstMatch) {
          event.preventDefault();
          selectCountry(firstMatch);
        }
      } else if (event.key === "Escape") {
        setCountrySuggestionsOpen(false);
      }
    });
    countrySuggestions.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    countrySuggestions.addEventListener("click", (event) => {
      const button = event.target.closest("[data-country-code]");
      if (!button) return;

      const country = countryOptions.find((item) => item.code === button.dataset.countryCode);
      if (country) selectCountry(country);
    });
    countrySearchInput.addEventListener("blur", () => {
      setTimeout(() => setCountrySuggestionsOpen(false), 120);
    });
    countryClearButton.addEventListener("click", clearCountrySelection);
    generationRankingFilter.addEventListener("change", () => {
      selectedPlayerId = "";
      renderProfile(null);
      renderTable();
    });
    rankingModeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        generationRankingFilter.value = button.getAttribute("data-ranking-mode-option");
        generationRankingFilter.dispatchEvent(new Event("change"));
      });
    });
    themeToggle.addEventListener("change", () => {
      applyTheme(themeToggle.checked ? "dark" : "light");
    });
    languageButtons.forEach((button) => {
      button.addEventListener("click", () => {
        applyLanguage(button.getAttribute("data-language-option"));
      });
    });
    playingOnlyFilter.addEventListener("change", renderTable);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && profileModal.classList.contains("open")) {
        closeProfileModal();
      }
    });
    genderFilter.addEventListener("change", () => {
      selectedPlayerId = "";
      renderProfile(null);
      renderTable();
    });
    genderButtons.forEach((button) => {
      button.addEventListener("click", () => {
        genderFilter.value = button.getAttribute("data-gender-option");
        genderFilter.dispatchEvent(new Event("change"));
      });
    });
    sortFilter.addEventListener("change", () => {
      sortColumn = sortFilter.value;
      sortDirection = "asc";
      renderTable();
    });
    window.addEventListener("resize", updateTableScrollHint);

    renderTournaments();
    applyTheme(document.documentElement.dataset.theme);
    // Pinch zoom changes the visual viewport, not necessarily the CSS layout viewport.
    // Expand only on zoom-out; leave zoom-in available for reading and accessibility.
    const mobileLayoutQuery = window.matchMedia('(max-width: 1024px) and (hover: none) and (pointer: coarse)');
    function syncMobileLayoutWidth() {
      const root = document.documentElement;
      const viewport = window.visualViewport;
      if (!mobileLayoutQuery.matches || !viewport || viewport.scale >= 0.99) {
        root.style.removeProperty('--mobile-layout-width');
        return;
      }
      root.style.setProperty('--mobile-layout-width', Math.max(root.clientWidth, viewport.width) + 'px');
    }
    window.visualViewport?.addEventListener('resize', syncMobileLayoutWidth);
    window.addEventListener('resize', syncMobileLayoutWidth);
    mobileLayoutQuery.addEventListener('change', syncMobileLayoutWidth);
    syncMobileLayoutWidth();

    applyLanguage(currentLanguage);
  </script>
  ${buildCookieConsentScript({ loadAdsense: true })}
</body>
</html>`;

  return { html, detailAssets };
}

async function main() {
  await ensureDirs();

  console.log("");
  console.log("Lendo live_ranking_with_drops.csv...");
  const rows = await readCsv(LIVE_RANKING_FILE);

  console.log("Lendo week_tournaments.csv...");
  const weekTournaments = await readCsv(WEEK_TOURNAMENTS_FILE);

  console.log("Lendo week_player_results.csv...");
  const weekPlayerResults = await readCsv(WEEK_PLAYER_RESULTS_FILE);

  console.log("Lendo week_matches.csv...");
  const weekMatches = await readCsv(WEEK_MATCHES_FILE);

  console.log("Lendo week_live_ledger_rows.csv...");
  const weekLiveLedgerRows = await readCsv(WEEK_LIVE_LEDGER_ROWS_FILE);

  console.log("Lendo live_dropped_points.csv...");
  const droppedRows = await readCsv(DROPPED_POINTS_FILE);

  console.log("Lendo live_combined_ledger_with_drops.csv...");
  const combinedLedgerRows = await readCsv(LIVE_COMBINED_LEDGER_FILE);
  if (rows[0]?.ranking_date === "2026-12-28" && existsSync(historyFile)) {
    const players = JSON.parse(await fs.readFile(new URL("../data/config/season_2027_supplement.json", import.meta.url), "utf8"));
    integrate(players, JSON.parse(await fs.readFile(historyFile, "utf8")), rows,
      weekLiveLedgerRows, combinedLedgerRows, droppedRows);
  }

  const weekParticipationMap = buildWeekParticipationMap(
    weekPlayerResults,
    weekLiveLedgerRows,
    weekMatches
  );

  const pointDetailsMap = buildPointDetailsMap(
    weekLiveLedgerRows,
    droppedRows,
    rows,
    weekTournaments
  );
  const pointCartelMap = buildPointCartelMap(combinedLedgerRows);

  const { html, detailAssets } = buildHtml(
    rows,
    weekTournaments,
    weekMatches,
    weekParticipationMap,
    pointDetailsMap,
    pointCartelMap
  );

  // Parse generated inline JavaScript before publishing, without executing it.
  const { Script } = await import("node:vm");
  for (const [, source] of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
    new Script(source, { filename: "index.html" });
  }
  const filenames = new Set(detailAssets.map(asset => asset.fileName));
  const existing = await fs.readdir(OUT_DIR_EXPORTS);
  const staleDetailFiles = existing.filter(name =>
    name.startsWith(PLAYER_DETAILS_FILE_PREFIX) && name.endsWith(".js") && !filenames.has(name)
  );
  // Keep matching immutable chunks and repair truncated files before switching the index.
  const oldNames = new Set(existing);
  for (let i = 0; i < detailAssets.length; i += 16) {
    await Promise.all(detailAssets.slice(i, i + 16).map(async ({ fileName, body }) => {
      const target = path.join(OUT_DIR_EXPORTS, fileName);
      if (oldNames.has(fileName) && await fs.readFile(target, "utf8") === body) return;
      await fs.writeFile(target, body);
    }));
  }

  await Promise.all([
    fs.writeFile(HTML_OUTPUT_FILE, buildLegacyRedirectPage(), "utf8"),
    fs.writeFile(INDEX_OUTPUT_FILE, html, "utf8"),
    fs.writeFile(CNAME_OUTPUT_FILE, `${CUSTOM_DOMAIN}\n`, "utf8"),
    fs.writeFile(
      ROBOTS_OUTPUT_FILE,
      `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
      "utf8"
    ),
    fs.writeFile(SITEMAP_OUTPUT_FILE, buildSitemap(), "utf8"),
    fs.writeFile(NOT_FOUND_OUTPUT_FILE, buildNotFoundPage(), "utf8"),
    fs.writeFile(
      ADS_TXT_OUTPUT_FILE,
      "google.com, pub-5423465092890611, DIRECT, f08c47fec0942fa0\n",
      "utf8"
    ),
    fs.copyFile(FAVICON_SOURCE_FILE, FAVICON_OUTPUT_FILE),
    ...STATIC_PAGES.map((page) =>
      fs.writeFile(
        path.join(OUT_DIR_EXPORTS, page.fileName),
        buildStaticPage(page),
        "utf8"
      )
    ),
  ]);

  console.log("");
  await Promise.all(staleDetailFiles.map(name => fs.unlink(path.join(OUT_DIR_EXPORTS, name))));
  console.log("HTML gerado:");
  console.log(path.relative(process.cwd(), HTML_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), INDEX_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), CNAME_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), FAVICON_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), ROBOTS_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), SITEMAP_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), NOT_FOUND_OUTPUT_FILE));
  console.log(path.relative(process.cwd(), ADS_TXT_OUTPUT_FILE));
  for (const page of STATIC_PAGES) {
    console.log(path.relative(process.cwd(), path.join(OUT_DIR_EXPORTS, page.fileName)));
  }
  console.log("");
  console.log("Para abrir no navegador:");
  console.log(`file:///${INDEX_OUTPUT_FILE.replaceAll("\\\\", "/")}`);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error("");
    console.error("Erro fatal:");
    console.error(err);
    process.exit(1);
  });
}
