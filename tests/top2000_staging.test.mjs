import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {stringify} from 'csv-stringify/sync';
import {readCsv} from '../scripts/lib/official_ledger_validation.mjs';
import {stagingLimits} from '../scripts/lib/ranking_limits.mjs';

test('Top 2000 staging isolates profiles and refuses incomplete histories', async t=>{
  assert.throws(()=>stagingLimits('typo'));
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ranking-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const inventory=path.join(dir,'inventory');
  const base=path.join(dir,'base');
  await fs.mkdir(inventory);
  const rows=await readCsv('data/clean/rankings_snapshot.csv');
  const initial=rows.length;
  const run=(script,...args)=>spawnSync(process.execPath,['scripts/'+script+'.mjs',...args],{encoding:'utf8'});
  const prepare=(profile='top2000')=>run('30_prepare_radar_base','--profile='+profile,'--input-dir='+inventory);
  const save=()=>fs.writeFile(path.join(inventory,'rankings_universe.csv'),stringify(rows,{header:true}));
  await save();
  await fs.writeFile(path.join(inventory,'points_audit.csv'),'player_id,source\n');
  await fs.writeFile(path.join(inventory,'recovered_ledger.csv'),'player_id,points\n');
  assert.match(prepare().stderr,/extend past 2500/);
  for(const gender of ['M','F']){
    const count=rows.filter(r=>r.gender===gender).length;
    for(let rank=count+1;rank<=2501;rank++) rows.push({...rows[0],gender,rank,player_id:'test-'+gender+rank,official_points:1});
  }
  const original=rows[0].official_points;
  rows[0].official_points='-1';
  await save();
  assert.match(prepare().stderr,/prefix mismatch/);
  rows[0].official_points=original;
  await save();
  const result=prepare();
  assert.equal(result.status,0,result.stderr);
  const manifest=JSON.parse(await fs.readFile(path.join(base,'manifest.json')));
  assert.deepEqual(manifest.counts,{M:2500,F:2500});
  assert.equal(manifest.public_limit_per_gender,2000);
  assert.equal(manifest.additional_players,5000-initial);
  assert.match(prepare().stdout,/preserving the queue/);
  assert.match(prepare('legacy').stderr,/profile mismatch/);
  if(initial===5000){
    const complete=run('32_validate_radar_base','--base-dir='+base);
    assert.equal(complete.status,0,complete.stderr);
    const file=path.join(base,'points_ledger.csv');
    await fs.writeFile(file,(await fs.readFile(file,'utf8')).split('\n',1)[0]+'\n');
  }
  const validation=run('32_validate_radar_base','--base-dir='+base);
  assert.equal(validation.status,1);
  assert.match(validation.stdout,initial===5000 ? /without a ledger/ : /remain unvalidated/);
});
