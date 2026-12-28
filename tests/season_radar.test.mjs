import test from "node:test";
import assert from "node:assert/strict";
import {completeRadar} from "../scripts/lib/season_radar.mjs";

test("season radar ranks eligible players per category without editing the baseline", () => {
  const rows = ["M","F"].map(gender => ({gender, player_id:gender+"1",player_name:"Athlete",
    ranking_date:"2026-12-28",birth_year:"2009",live_points:10,official_rank:1,live_rank:1}));
  const extra = rows.map(r => ({...r,player_id:r.gender+"2",official_rank:2501,live_points:11}));
  const result = completeRadar(rows,extra,2);
  assert.deepEqual(result.map(r=>r.player_id),["F2","F1","M2","M1"]);
  assert.deepEqual(result.map(r=>r.live_rank),[1,2,1,2]);
  assert.equal(rows[0].live_rank,1);
  assert.throws(()=>completeRadar(rows,rows,2));
  assert.throws(()=>completeRadar(rows,extra.slice(1),2));
  assert.throws(()=>completeRadar(rows,extra.map(r=>({...r,birth_year:2008})),2));
});
