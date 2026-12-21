export function isCalendarBreak(date, tournaments, matches, results, errors) {
  const [row] = tournaments;
  return date === "2026-12-21" && tournaments.length === 1 &&
    row.week_start === date && row.week_end === "2026-12-27" &&
    !row.tournament_key && !row.tournament_name && !row.tournament_id &&
    !matches.length && !results.length && !errors.length;
}
