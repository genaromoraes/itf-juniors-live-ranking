import {readCsv} from './lib/official_ledger_validation.mjs';
import {certifyUniverse} from './lib/universe_coverage.mjs';
import {getBaseState,BASE_STATE_RADAR2500_ACTIVE,TRACKED_BASE_LIMIT_PER_GENDER, PUBLIC_RANK_LIMIT_PER_GENDER,validateCompetitionRanks} from './lib/ranking_limits.mjs';

if(getBaseState()===BASE_STATE_RADAR2500_ACTIVE){
  const [players,snapshot,universe]=await Promise.all(['players','rankings_snapshot','rankings_universe'].map(f=>readCsv('data/clean/'+f+'.csv')));
  const roster=new Map(players.map(r=>[r.player_id,r.gender]));
  if(PUBLIC_RANK_LIMIT_PER_GENDER!==2000 || TRACKED_BASE_LIMIT_PER_GENDER!==2500 ||
      players.length!==5000 || roster.size!==5000 || snapshot.length!==5000 ||
      new Set(snapshot.map(r=>r.player_id)).size!==5000 ||
      snapshot.some(r=>!r.player_id||roster.get(r.player_id)!==r.gender)) throw Error('Base Top 2000 incompleta');
  for(const gender of ['M','F']){
    const ranks=snapshot.filter(r=>r.gender===gender).map(r=>r.rank);
    if(!validateCompetitionRanks(ranks,2500).valid)throw Error('Sequencia incompleta: '+gender);
  }
  console.log(certifyUniverse(universe,snapshot));
}
