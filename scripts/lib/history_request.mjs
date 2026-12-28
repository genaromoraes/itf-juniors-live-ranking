import {setTimeout as wait} from 'node:timers/promises';

export async function requestHistory(request,url,pause=wait){
  const delays=[10000,30000,60000];
  for(let attempt=0;;attempt++){
    let res;
    try{
      res=await request.get(url,{timeout:45000,maxRedirects:0});
    }catch(error){
      // Playwright includes request cookies in the full error message.
      const code=String(error.message).split('\n')[0].match(/ECONNRESET|ETIMEDOUT|EAI_AGAIN|Timeout|socket hang up/i)?.[0];
      if(!code || attempt>=delays.length)
        throw Error('Consulta interrompida ('+(code||'rede')+'). Progresso salvo. Execute novamente.');
      console.warn(code+': nova tentativa em '+delays[attempt]/1000+' s.');
      await pause(delays[attempt]);
      continue;
    }
    try{
      if(!res.ok()||!res.headers()['content-type']?.includes('json'))
        throw Error('Fonte indisponível ou bloqueada: HTTP '+res.status()+'. Aguarde e retome com o mesmo comando.');
      return await res.json().catch(()=>{throw Error('Resposta inválida. Progresso salvo.');});
    }finally{await res.dispose();}
  }
}
