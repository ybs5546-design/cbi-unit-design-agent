// Preload for the free suite, including spawned Node processes and transport tests.
const transport=globalThis.fetch;
globalThis.fetch=(url,...args)=>{
  const endpoint=new URL(url instanceof Request?url.url:url);
  if(!['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname))
    throw Error('무료 시험 외부 전송 차단 · '+endpoint.hostname);
  return transport(url,...args);
};
