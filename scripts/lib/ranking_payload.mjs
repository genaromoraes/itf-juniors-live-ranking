/** Shared by the inline browser script and the offline reconciliation reader. */
export function unpackRanking(payload) {
  if (Array.isArray(payload)) return payload; // archived HTML
  const { keys, rows } = payload;
  return rows.map(values => {
    const row = {};
    for (let i = 0; i < keys.length; i++) row[keys[i]] = values[i];
    return row;
  });
}

export function packRanking(data) {
  const keys = Object.keys(data[0] || {});
  return { keys, rows: data.map(row => keys.map(key => row[key])) };
}

// Tournament attributes repeat across singles, doubles and opponents.
// Keep the dictionary local to each file so a single request opens a profile.
export function packDetails(chunk) {
  const ids = new Map();
  const tournaments = [];
  function pack([name, category, round, date, points, surface, code, key, source, counting]) {
    const fields = [name, category, date, surface, code, key];
    const signature = JSON.stringify(fields);
    if (!ids.has(signature)) {
      ids.set(signature, tournaments.length);
      tournaments.push(fields);
    }
    return [ids.get(signature), round, points, source, counting];
  }
  const players = {};
  for (const [id, player] of Object.entries(chunk)) {
    players[id] = { ...player, s: player.s.map(pack), d: player.d.map(pack) };
  }
  return [tournaments, players];
}

export function unpackDetails([tournaments, players]) {
  function unpack([index, round, points, source, counting]) {
    const [name, category, date, surface, code, key] = tournaments[index];
    return [name, category, round, date, points, surface, code, key, source, counting];
  }
  for (const player of Object.values(players)) {
    player.s = player.s.map(unpack);
    player.d = player.d.map(unpack);
  }
  return players;
}
