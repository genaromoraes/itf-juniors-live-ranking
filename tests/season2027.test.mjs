import test from "node:test";
import assert from "node:assert/strict";
import { projectSeasonRows } from "../scripts/09_generate_live_ranking_html.mjs";

test("2027 projection excludes outgoing juniors, preserving ties and official ranks", () => {
  const rows = ["M","F"].flatMap(gender => [1,2,2,4].map(rank => ({
    gender, birth_year: rank === 1 ? "2008" : "2009", ranking_date: "2026-12-28",
    live_rank: String(rank), official_rank: String(rank)
  })));
  const copy = structuredClone(rows);
  const projected = projectSeasonRows(rows);
  assert.deepEqual(projected.map(r => r.live_rank), [1,1,3,1,1,3]);
  assert.ok(projected.every(r => r.birth_year === "2009" && r.rank_change_vs_official === 1));
  assert.deepEqual(rows, copy);
  const old = rows.map(r => ({...r,ranking_date:"2026-12-21"}));
  assert.deepEqual(projectSeasonRows(old), old);
});
