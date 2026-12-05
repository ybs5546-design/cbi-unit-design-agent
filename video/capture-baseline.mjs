import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,writeFileSync,mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {makeServer} from '../web/server.mjs';
const captures=resolve('screenshots', 'baseline-'+new Date().toISOString().replace(/[:.]/g,'-')); mkdirSync(captures);
const folder=mkdtempSync(resolve('.cbi-local/web-browser-'));
const server=makeServer({folder,evidence:async(_s,_n,rev,unit)=>({rev,unit,curriculum:{records:[],status:'모의'}})});
server.listen(0,'127.0.0.1');await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-extensions','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+join(folder,'profile'),base],{windowsHide:true,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ws;
try{
 const portFile=join(folder,'profile','DevToolsActivePort');for(let i=0;i<150&&!existsSync(portFile);i++)await sleep(100);
 const port=readFileSync(portFile,'utf8').split(/\r?\n/)[0];const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();const page=tabs.find(t=>t.url.startsWith(base));assert.ok(page);
 ws=new WebSocket(page.webSocketDebuggerUrl);await once(ws,'open');let id=0;
 async function cmd(method,params={}){const n=++id;return new Promise((ok,no)=>{function listener(e){const m=JSON.parse(e.data);if(m.id===n){ws.removeEventListener('message',listener);m.error?no(Error(m.error.message)):ok(m.result);}}
 ws.addEventListener('message',listener);ws.send(JSON.stringify({id:n,method,params}));});}
 async function js(expression){const r=await cmd('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function until(expr){for(let i=0;i<100;i++){if(await js(expr))return;await sleep(80);}throw Error('UI timeout '+expr);}
 const desktop={width:1440,height:900,deviceScaleFactor:1,mobile:false};
 const phone={width:390,height:844,deviceScaleFactor:1,mobile:true};
 async function capture(name){
   await cmd('Runtime.evaluate',{expression:'document.fonts.ready',awaitPromise:true});
   const {data}=await cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
   writeFileSync(join(captures,name+'.png'),Buffer.from(data,'base64'),{flag:'wx'});
 }
 await cmd('Emulation.setDeviceMetricsOverride',desktop);
 await until("document.querySelector('.empty button')");
 await capture('01-desktop-empty');
 await js("document.querySelector('#new').click();document.querySelector('#field-name').value='우리 동네의 변화';document.querySelector('#field-subject').value='사회'");
 await capture('02-unit-create');
 await js("document.querySelector('#submit').click()");
 await until("document.querySelector('#current').textContent==='우리 동네의 변화'");
 await capture('03-workspace-empty');
 await js("document.querySelector('#request').value='G2 대안을 새 검토 후보로 제안해 줘';document.querySelector('#request').dispatchEvent(new Event('input'));document.querySelector('#previewBtn').click()");
 await until("document.querySelector('#preview pre')");
 await js("document.querySelector('#send').click()");
 await until("document.querySelector('.candidate')");
 await capture('04-desktop-consultation');
 await js("location.reload()");await until("document.querySelector('.candidate')");
 await cmd('Emulation.setDeviceMetricsOverride',phone);
 await capture('05-mobile-consultation');
 console.log('mobile width',await js("document.documentElement.scrollWidth"),await js("innerWidth"));
 await js("document.querySelector('#rightToggle').click()");
 await capture('06-mobile-plan');
 await cmd('Emulation.setDeviceMetricsOverride',desktop);
 await js("document.querySelector('#new').click();document.querySelector('#field-name').value='우리 동네의 변화';document.querySelector('#field-subject').value='사회';document.querySelector('#submit').click()");
 await until("document.querySelector('#formError').textContent.includes('같은 이름')");
 await capture('07-duplicate-save-error');
 console.log(captures);
}finally{ws?.close();edge.kill();server.closeAllConnections();server.close();}

