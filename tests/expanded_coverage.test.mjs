import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

test('Top 2000 uses 2500 per gender on rollover and audits the new cutoff including ties',t=>{
 const dir=mkdtempSync(join(tmpdir(),'ranking-expanded-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 mkdirSync(join(dir,'data/config'),{recursive:true});
 writeFileSync(join(dir,'data/config/base_state.json'),JSON.stringify({state:'RADAR2500_ACTIVE'}));
 const lib=name=>JSON.stringify(new URL('../scripts/lib/'+name+'.mjs',import.meta.url).href);
 const code=`
 import assert from 'node:assert/strict';
 import * as limits from ${lib('ranking_limits')};
 import * as audit from ${lib('publication_validation')};
 import * as candidates from ${lib('external_candidates')};
 assert.equal(limits.getActiveBaseTotal(),5000);
 assert.equal(limits.TRACKED_BASE_TOTAL,5000);
 assert.equal(limits.PUBLIC_RANK_TOTAL,4000);
 assert.equal(audit.PUBLIC_BOUNDARY_START_RANK,1950);
 assert.equal(audit.PUBLIC_BOUNDARY_END_RANK,2050);
 for(const gender of ['M','F']){
   const ranking=Array.from({length:2500},(_,i)=>({gender,live_rank:i+1,live_points:2500-i}));
   const cut=candidates.calculateRankingCutoffs(ranking).get(gender);
   assert.equal(cut.public_cutoff_points,501);
   assert.equal(candidates.canCandidateEnterPublicRanking({...cut,guaranteed_upper_bound:501}),true);
   assert.equal(candidates.canCandidateEnterPublicRanking({...cut,guaranteed_upper_bound:500.75}),false);
 }
 `;
 execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:dir});
});
