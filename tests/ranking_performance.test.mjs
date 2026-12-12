import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { parseRankingCsv } from "../scripts/lib/ranking_csv.mjs";
import { packDetails, unpackDetails, packRanking, unpackRanking } from "../scripts/lib/ranking_payload.mjs";
import { buildWeekJourneys } from "../scripts/lib/week_journeys.mjs";

const reference = text => parse(text, { columns: true, skip_empty_lines: true });

test("ranking CSV matches the reference parser across quoting and line endings", () => {
  const values = ["", "São Paulo", "李", "A,B", 'a"b', '"', "\n", "\r\n", " ", '{"x":"y"}'];
  for (const newline of ["\n", "\r\n"]) {
    const records = values.flatMap(a => values.map(b => [a, b, a + b]));
    const csv = stringify([["id", "raw_json", "name"], ...records], {
      record_delimiter: newline, quoted_match: /[\r\n]/,
    });
    for (const text of [csv, csv.trimEnd(), csv + newline]) {
      const expected = reference(text);
      assert.deepEqual(parseRankingCsv(text), expected);
      const projected = expected.map(({ id, name }) => ({ id, name }));
      assert.deepEqual(parseRankingCsv(text, { omitRaw: true }), projected);
      assert.deepEqual(parseRankingCsv(text, { columns: ["id", "name"] }), projected);
    }
  }
});

test("unusual headers fall back and broken rows fail even in skipped fields", () => {
  for (const text of ["", "a,b", '"a",b\nx,y', "a,a\nx,y", "a,b\r1,2"]) {
    assert.deepEqual(parseRankingCsv(text), reference(text));
  }
  for (const record of ['1,"x', '1,a"b', '1,"x"text', '1,2,3', "1"]) {
    assert.throws(() => parseRankingCsv("id,raw_json\n" + record, { omitRaw: true }));
  }
});

test("packed ranking round-trips nested data and still accepts archived rankings", () => {
  const rows = [0, 1].map(i => ({
    player_id: String(i), live_rank: i + 1, live_points: 10.25, playing_this_week: i ? "" : { name: "João" },
    point_details: { drops: [], live: [{ points: 0 }] },
  }));
  assert.deepEqual(unpackRanking(JSON.parse(JSON.stringify(packRanking(rows)))), rows);
  assert.deepEqual(unpackRanking(rows), rows);
  assert.deepEqual(unpackRanking(packRanking([])), []);
});

test("filtered journeys retain unranked doubles partners and opponents", () => {
  const matches = [{ tournament_name: "J60", team1_player_ids: "1|2", team2_player_ids: "3|4",
    team1_names: "A/B", team2_names: "C/D", score: "6-3", match_type_code: "D" }];
  const rankings = [{ player_id: "3", official_rank: "42" }];
  const all = buildWeekJourneys(matches, rankings);
  const selected = buildWeekJourneys(matches, rankings, { rankedOnly: true });
  assert.deepEqual([...selected.keys()], ["3"]);
  assert.deepEqual(selected.get("3"), all.get("3"));
  assert.equal(selected.get("3")[0].opponents.length, 2);
});

test("a chunk shares tournament data without merging surfaces, results or games", () => {
  const item = ["J60 São Paulo", "J60", "F", "2026-06-29", 36, "Clay", "C", "clay", "", 1];
  const another = [...item];
  another[2] = "QF";
  another[4] = 10;
  another[9] = 0;
  const hard = [...another];
  hard.splice(5, 3, "Hard", "H", "hard");
  const chunk = {
    a: { s: [item], d: [another], games: [{ score: "6-4" }] },
    b: { s: [hard], d: [] },
  };
  const packed = packDetails(chunk);
  assert.equal(packed[0].length, 2);
  assert.deepEqual(unpackDetails(JSON.parse(JSON.stringify(packed))), chunk);
});
