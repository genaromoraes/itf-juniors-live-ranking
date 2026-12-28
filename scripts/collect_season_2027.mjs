import {requestHistory} from './lib/history_request.mjs';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import {buildRankingPointsUrl} from './lib/player_breakdown.mjs';
import {date,historyFile,checkHistory} from './lib/season_history.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const players=JSON.parse(await fs.readFile('data/config/season_2027_supplement.json','utf8'));
if(players.length!==1068 || new Set(players.map(p=>p.player_id)).size!==1068 ||
   players.some(p=>p.ranking_date!==date || !/^\d+$/.test(p.player_id))) throw Error('Base incorreta');
const dir='.tmp/season-2027/'+date;
await fs.mkdir(dir,{recursive:true});
const records=[], pending=[];
async function save(file,data){
  const tmp=file+'.'+process.pid+'.tmp';
  await fs.writeFile(tmp,JSON.stringify(data));
  await fs.rename(tmp,file);
}
for(const p of players){
  const file=dir+'/'+p.player_id+'.json';
  try{
    const record=JSON.parse(await fs.readFile(file,'utf8'));
    checkHistory(p,record);
    records.push(record);
  }catch(e){
    if(e.code!=='ENOENT') console.warn(p.player_id,e.message);
    pending.push({p,file});
  }
}
console.log('Validados:',records.length,'Pendentes:',pending.length);
if(process.argv.includes('--status')) process.exit(0);
const limit=Number(process.argv.find(a=>a.startsWith('--limit='))?.split('=')[1]??1068);
if(!Number.isInteger(limit)||limit<1) throw Error('Limite inválido');
if(pending.length){
  const browser=await chromium.launch({channel:'chrome',headless:false});
  try{
    const page=await browser.newPage({locale:'en-US'});
    console.log('Conclua a verificação humana no Chrome, se solicitada.');
    await page.goto('https://www.world.tennis/en/rankings/world-tennis-tour-junior-rankings/?juniorRankingType=ITF',{waitUntil:'commit',timeout:90000});
    const label=page.getByText(/Last Updated:/i).first();
    await label.waitFor({timeout:1200000});
    if(!/28 December 2026/i.test(await label.innerText())) throw Error('Confira a data do ranking: esperado 28/12/2026');
    await page.locator('table tr').nth(1).waitFor({timeout:60000});
    let errors=0;
    for(const {p,file} of pending.slice(0,limit)){
      await wait(5000);
      const json=await requestHistory(page.request,buildRankingPointsUrl(p.player_id));
      if(json.playerId!=null && String(json.playerId)!==p.player_id) throw Error('ID incorreto');
      const record={id:p.player_id,date,at:new Date().toISOString(),countable:json.countable};
      try{checkHistory(p,record)}catch(e){
        console.warn('Revisar',p.player_id,p.player_name,e.message);
        await save(file+'.review',record);
        if(++errors>=3) throw Error('Três divergências seguidas. Confira a fonte.');
        continue;
      }
      errors=0;
      await save(file,record);
      records.push(record);
      console.log(records.length+'/1068',p.gender,p.player_name);
    }
  }finally{await browser.close()}
}
if(records.length===players.length){
  await save(fileURLToPath(historyFile),records);
  execFileSync(process.execPath,['scripts/09_generate_live_ranking_html.mjs'],{stdio:'inherit'});
  console.log('Prévia gerada. Nenhuma publicação realizada.');
}else{
  console.log('Faltam',players.length-records.length,'históricos. Execute novamente para continuar.');
  process.exitCode=2;
}
