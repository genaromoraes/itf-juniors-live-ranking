export function completeRadar(rows, supplement, limit = 2500) {
  const ids = new Set();
  const combined = [];
  for (const r of [...rows, ...supplement]) {
    const id = String(r.player_id || "");
    if (!id || ids.has(id) || !["M","F"].includes(r.gender) ||
        r.ranking_date !== "2026-12-28" || !(Number(r.birth_year) >= 2009) ||
        !r.player_name || !(Number(r.live_points) >= 0) || r.live_points === "") {
      throw new Error("Invalid or duplicate season player: " + id);
    }
    ids.add(id);
    combined.push({...r});
  }
  return ["F","M"].flatMap(gender => {
    const group = combined.filter(r => r.gender === gender);
    if (group.length !== limit) throw new Error("Incomplete season radar: " + gender + " " + group.length);
    group.sort((a,b) => b.live_points - a.live_points ||
      (a.live_rank || Infinity) - (b.live_rank || Infinity) ||
      a.official_rank - b.official_rank);
    return group.map((r,i) => ({...r,live_rank:i+1,
      rank_change_vs_official:r.official_rank ? Number(r.official_rank)-i-1 : ""}));
  });
}
