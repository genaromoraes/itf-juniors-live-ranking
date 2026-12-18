import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import {
  EXTERNAL_CANDIDATE_COLUMNS,
  STATUS_BLOCKED,
  STATUS_FETCHED,
  STATUS_FETCH_ERROR,
  STATUS_FETCH_REQUIRED,
  cleanText,
  getUnresolvedPublicCandidates,
  readCsv,
  writeCsv,
} from "./lib/external_candidates.mjs";
import {
  LEDGER_COLUMNS,
  buildRankingPointsUrl,
  detectBlockedHtml,
  extractLedgerRowsFromRankingPoints,
  fetchCandidateBreakdown,
  readCachedBreakdown,
  saveRawBreakdown,
  toNumber,
} from "./lib/player_breakdown.mjs";

const CLEAN_DIR = path.resolve("data", "clean");
const RAW_DIR = path.resolve("data/raw/external_candidate_breakdowns");
const CANDIDATES_FILE = path.join(CLEAN_DIR, "external_candidates.csv");
const LEDGER_FILE = path.join(CLEAN_DIR, "external_candidate_ledger.csv");
const ERRORS_FILE = path.join(CLEAN_DIR, "external_candidate_errors.csv");
const RANKING_PAGE =
  "https://www.world.tennis/en/rankings/world-tennis-tour-junior-rankings/";

const IS_CI = process.env.CI === "true";
const REQUEST_TIMEOUT_MS = 30000;
const DELAY_MS = toNumber(process.env.ITF_CANDIDATE_DELAY_MS) || 5000;
const DEFAULT_LIMIT = toNumber(process.env.ITF_CANDIDATE_MAX_PER_RUN) || 10;

const ERROR_COLUMNS = [
  "player_id",
  "player_name",
  "candidate_status",
  "error_message",
  "updated_at",
];

function getArg(name, fallback = "") {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function getLimit() {
  if (hasFlag("require-complete")) return Number.MAX_SAFE_INTEGER;
  const limit = toNumber(getArg("limit"));
  return limit > 0 ? limit : DEFAULT_LIMIT;
}

function getRankingDate(candidates) {
  return (
    cleanText(candidates.find((row) => cleanText(row.ranking_date))?.ranking_date) ||
    new Date().toISOString().slice(0, 10)
  );
}

async function readCsvIfExists(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    return parse(content, { columns: true, skip_empty_lines: true, bom: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

async function writeLedger(rows) {
  await fs.mkdir(path.dirname(LEDGER_FILE), { recursive: true });
  await fs.writeFile(
    LEDGER_FILE,
    stringify(rows, { header: true, columns: LEDGER_COLUMNS }),
    "utf8"
  );
}

async function writeErrors(rows) {
  await fs.mkdir(path.dirname(ERRORS_FILE), { recursive: true });
  await fs.writeFile(
    ERRORS_FILE,
    stringify(rows, { header: true, columns: ERROR_COLUMNS }),
    "utf8"
  );
}

function removeRowsForPlayer(rows, playerId) {
  return rows.filter((row) => cleanText(row.player_id) !== cleanText(playerId));
}

function updateCandidate(candidates, playerId, patch) {
  const index = candidates.findIndex(
    (row) => cleanText(row.player_id) === cleanText(playerId)
  );
  if (index >= 0) {
    candidates[index] = {
      ...candidates[index],
      ...patch,
      updated_at: new Date().toISOString(),
    };
  }
}

function candidateToPlayer(candidate) {
  return {
    player_id: cleanText(candidate.player_id),
    player_name: cleanText(candidate.player_name),
    gender: cleanText(candidate.gender),
    country: cleanText(candidate.country),
    country_name: "",
    birth_year: "",
    current_rank: cleanText(candidate.official_rank),
    current_points: cleanText(candidate.official_points),
  };
}

async function getBreakdown(page, candidate, rankingDate, force) {
  const player = candidateToPlayer(candidate);
  const url = buildRankingPointsUrl(player.player_id);

  if (!force) {
    const cached = await readCachedBreakdown({
      rawDir: RAW_DIR,
      rankingDate,
      player,
    });
    if (cached) {
      if (!Array.isArray(cached.json?.countable)) {
        throw new Error("Resposta em cache sem a estrutura oficial countable.");
      }
      const rows = extractLedgerRowsFromRankingPoints(cached.json, player, cached.sourceUrl, {
        status: "confirmed_external_candidate_breakdown",
      });
      return {
        fromCache: true,
        rawFile: cached.rawFile,
        rows,
        rowCount: rows.length,
      };
    }
  }

  const result = await fetchCandidateBreakdown(page, url, REQUEST_TIMEOUT_MS);

  if (!result.ok || !result.json) {
    const error = new Error(
      `HTTP ${result.status}. Content-Type: ${result.contentType}. Text: ${result.textStart}`
    );
    error.isBlocked = detectBlockedHtml(result) || result.status === 403 || result.status === 429;
    throw error;
  }

  if (!Array.isArray(result.json?.countable)) {
    throw new Error("Resposta sem a estrutura oficial countable.");
  }

  const rawFile = await saveRawBreakdown({
    rawDir: RAW_DIR,
    rankingDate,
    player,
    sourceUrl: url,
    json: result.json,
  });

  const rows = extractLedgerRowsFromRankingPoints(result.json, player, url, {
    status: "confirmed_external_candidate_breakdown",
  });

  return {
    fromCache: false,
    rawFile,
    rows,
    rowCount: rows.length,
  };
}

function getQueueStatuses() {
  const statuses = new Set([STATUS_FETCH_REQUIRED]);
  if (hasFlag("require-complete")) {
    statuses.add(STATUS_FETCH_ERROR);
    statuses.add(STATUS_BLOCKED);
  }
  if (hasFlag("retry-errors") || hasFlag("retry-all")) statuses.add(STATUS_FETCH_ERROR);
  if (hasFlag("retry-blocked") || hasFlag("retry-all")) statuses.add(STATUS_BLOCKED);
  return statuses;
}

async function main() {
  const limit = getLimit();
  const force = hasFlag("force");
  const candidates = await readCsv(CANDIDATES_FILE);
  let ledgerRows = await readCsvIfExists(LEDGER_FILE);
  let errorRows = await readCsvIfExists(ERRORS_FILE);
  const fallbackRankingDate = getRankingDate(candidates);
  if (!candidates.some((row) => cleanText(row.ranking_date))) {
    console.warn(
      `Aviso: nenhum ranking_date em external_candidates.csv; usando fallback ${fallbackRankingDate}.`
    );
  }
  const queueStatuses = getQueueStatuses();
  const queue = candidates
    .filter((row) => queueStatuses.has(cleanText(row.candidate_status)))
    .slice(0, limit);

  console.log(`Candidatos na fila (${[...queueStatuses].join(", ")}): ${queue.length}`);
  console.log(
    `Limite desta execucao: ${limit === Number.MAX_SAFE_INTEGER ? "fila completa" : limit}`
  );
  console.log(`Delay entre jogadores: ${DELAY_MS / 1000}s`);

  if (!queue.length) {
    await writeLedger(ledgerRows);
    await writeErrors(errorRows);
    const unresolved = getUnresolvedPublicCandidates(candidates);
    if (hasFlag("require-complete") && unresolved.length > 0) {
      throw new Error(
        `${unresolved.length} candidato(s) capaz(es) de entrar no ranking publico continuam pendentes.`
      );
    }
    return;
  }

  const browser = await chromium.launch({ channel: process.env.ITF_BROWSER_CHANNEL || undefined, headless: IS_CI ? true : false });
  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    locale: "en-US",
  });
  const page = await context.newPage();

  try {
    await page.goto(RANKING_PAGE, {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await page.waitForTimeout(3000);

    for (const candidate of queue) {
      console.log(`Buscando candidato externo: ${candidate.player_name} (${candidate.player_id})`);

      try {
        const rankingDate = cleanText(candidate.ranking_date) || fallbackRankingDate;
        const result = await getBreakdown(page, candidate, rankingDate, force);
        ledgerRows = removeRowsForPlayer(ledgerRows, candidate.player_id);
        ledgerRows.push(...result.rows);
        updateCandidate(candidates, candidate.player_id, {
          candidate_status: STATUS_FETCHED,
          breakdown_required: "false",
          breakdown_fetched: "true",
          breakdown_row_count: String(result.rowCount),
          breakdown_cache_file: path.relative(process.cwd(), result.rawFile),
          reason: "breakdown_fetched",
        });
        console.log(`OK: ${result.rows.length} linhas ${result.fromCache ? "(cache)" : ""}`);
      } catch (err) {
        const status = err.isBlocked ? STATUS_BLOCKED : STATUS_FETCH_ERROR;
        updateCandidate(candidates, candidate.player_id, {
          candidate_status: status,
          breakdown_required: "true",
          breakdown_fetched: "false",
          breakdown_row_count: "",
          reason: err.isBlocked ? "blocked_by_itf" : "breakdown_fetch_error",
        });
        errorRows.push({
          player_id: candidate.player_id,
          player_name: candidate.player_name,
          candidate_status: status,
          error_message: err.message,
          updated_at: new Date().toISOString(),
        });
        console.log(`ERRO: ${err.message}`);
        if (err.isBlocked) break;
      }

      await writeCsv(CANDIDATES_FILE, candidates, EXTERNAL_CANDIDATE_COLUMNS);
      await writeLedger(ledgerRows);
      await writeErrors(errorRows);
      await page.waitForTimeout(DELAY_MS);
    }
  } finally {
    await browser.close();
  }

  await writeCsv(CANDIDATES_FILE, candidates, EXTERNAL_CANDIDATE_COLUMNS);
  await writeLedger(ledgerRows);
  await writeErrors(errorRows);

  const unresolved = getUnresolvedPublicCandidates(candidates);
  if (hasFlag("require-complete") && unresolved.length > 0) {
    const sample = unresolved
      .slice(0, 5)
      .map((row) => `${row.player_name || row.player_id} (${row.candidate_status})`)
      .join(", ");
    throw new Error(
      `${unresolved.length} candidato(s) capaz(es) de entrar no ranking publico continuam pendentes: ${sample}`
    );
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
