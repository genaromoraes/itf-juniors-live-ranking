import test from "node:test";
import assert from "node:assert/strict";
import { isCalendarBreak } from "../scripts/lib/calendar_break.mjs";

test("only the confirmed December break accepts an empty calendar", () => {
  const date = "2026-12-21";
  const row = { week_start: date, week_end: "2026-12-27" };
  assert.ok(isCalendarBreak(date, [row], [], [], []));
  assert.ok(!isCalendarBreak("2026-12-14", [row], [], [], []));
  for (const rows of [[], [row, row], [{...row, tournament_key:"J30"}], [{...row, week_end:date}]]) {
    assert.ok(!isCalendarBreak(date, rows, [], [], []));
  }
  for (const args of [[[{}], [], []], [[], [{}], []], [[], [], [{}]]]) {
    assert.ok(!isCalendarBreak(date, [row], ...args));
  }
});
