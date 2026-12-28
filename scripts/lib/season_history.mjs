import { buildRankingPointsUrl } from './player_breakdown.mjs';
import { validateRadarBreakdown } from './radar_base.mjs';
import { mergeLedgersWithDrops, buildTrackedRankingRows } from '../08_calculate_live_ranking_with_drops.mjs';

export const date = '2026-12-28';
export const historyFile = new URL('../../data/config/season_2027_history.json',import.meta.url);
export function checkHistory(player, record) {
  if (!record || record.id !== player.player_id || record.date !== date ||
      player.ranking_date !== date || Number(player.birth_year)<2009 ||
      !/^\d+$/.test(record.id)) throw Error('Identidade ou data incorreta');
  return validateRadarBreakdown({
    player:{...player,official_points:player.official_points_for_comparison},
    json:{countable:record.countable},sourceUrl:buildRankingPointsUrl(record.id),
    rankingDate:date,collectedAt:record.at
  });
}
export function integrate(players, records, rows, live, combined, drops) {
  const byId = new Map(records.map(r=>[r.id,r]));
  if (records.length!==players.length || byId.size!==players.length) throw Error('Históricos incompletos');
  const ids=new Set(players.map(p=>p.player_id));
  const base=players.flatMap(p=>checkHistory(p,byId.get(p.player_id)));
  const {activeRows,droppedRows}=mergeLedgersWithDrops(base,live.filter(r=>ids.has(r.player_id)),'2027-01-03');
  for(const [target,source] of [[combined,activeRows],[drops,droppedRows]]){
    const keep=target.filter(r=>!ids.has(r.player_id));
    target.length=0;
    for(const r of keep) target.push(r);
    for(const r of source) target.push(r);
  }
  // Rank both groups together with the same category tie-break vectors.
  const playersRows=[...rows.filter(r=>!ids.has(r.player_id)),...players];
  const snapshotMap=new Map(playersRows.map(p=>[p.player_id,{...p,official_points:p.official_points_for_comparison}]));
  const calculated=buildTrackedRankingRows({playersRows,snapshotMap,activeRows:combined,droppedRows:drops});
  rows.length=0;
  for(const r of calculated) rows.push(r);
}
