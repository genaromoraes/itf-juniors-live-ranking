import test from 'node:test';
import assert from 'node:assert/strict';
import {date,integrate} from '../scripts/lib/season_history.mjs';

test('supplement requires verified histories, combines singles, doubles and weekly results',()=>{
 const p={player_id:'123',gender:'M',birth_year:'2009',ranking_date:date,player_name:'Test',official_rank:2600,official_points_for_comparison:12};
 const record={id:'123',date,countable:['Singles','Doubles'].map((title,i)=>({title,countablePoints:{pointsBreakdown:[{
 tournamentName:'J30 Example',category:'J30',drawType:'M',startDate:'01 Sep 2026',round:'QF',points:i?8:10}]}}))};
 const rows=[],ledger=[];
 assert.throws(()=>integrate([p],[],rows,[],ledger,[]));
 assert.throws(()=>integrate([{...p,official_points_for_comparison:15}],[record],rows,[],ledger,[]));
 integrate([p],[record],rows,[{...p,event_type:'singles',tournament_name:'J60 Test',start_date:'2026-12-28',points:5}],ledger,[]);
 assert.equal(ledger.length,3);
 assert.equal(rows[0].live_points,17);
 assert.equal(rows[0].points_change_vs_official,5);
});
