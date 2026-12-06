import {openCurriculumLibrary} from '../agent/curriculum-library.mjs';
const [command='list',id,value]=process.argv.slice(2);
try{
  const library=openCurriculumLibrary();
  const result=command==='list'?library.list():command==='page'?library.page(id,Number(value)):
    command==='search'?library.search(id,value):(()=>{throw Error('list | page 문서ID PDF쪽 | search 문서ID "검색어"');})();
  console.log(JSON.stringify(result,null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
