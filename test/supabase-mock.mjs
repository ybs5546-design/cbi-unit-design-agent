// This double is deliberately outside operating knowledge and never calls a network.
export function mockSupabase(){
  const data=new Map(),objects=new Map();
  const state={owner:null,failUpload:false,failSessionCommit:false,failControlCommit:false,publicBucket:false,requests:0};
  const response=(value,status=200)=>new Response(JSON.stringify(value),{status});
  async function fetcher(url,options={}){
    state.requests++;
    const u=new URL(url),path=u.pathname;
    const input=options.body&&typeof options.body==='string'?JSON.parse(options.body):{};
    if(path==='/storage/v1/bucket/cbi-private')return response({public:state.publicBucket});
    if(path==='/rest/v1/cbi_cloud_data'){
      const key=u.searchParams.get('key').slice(3);
      return response(data.has(key)?[structuredClone(data.get(key))]:[]);
    }
    if(path==='/rest/v1/rpc/cbi_take_lease'){
      if(state.owner&&state.owner!==input.p_owner)return response(false);
      state.owner=input.p_owner;return response(true);
    }
    if(path==='/rest/v1/rpc/cbi_release_lease'){
      if(state.owner===input.p_owner)state.owner=null;
      return response(null);
    }
    if(path==='/rest/v1/rpc/cbi_write_state'){
      if(state.owner!==input.p_owner)return response({error:'lease'},409);
      if((input.p_key==='control'&&state.failControlCommit)||(input.p_key.startsWith('session:')&&state.failSessionCommit))return response({error:'offline'},503);
      const before=data.get(input.p_key)?.revision??0;
      if(before!==input.p_expected)return response({error:'revision'},409);
      data.set(input.p_key,{revision:before+1,value:structuredClone(input.p_value)});
      return response(before+1);
    }
    const download='/storage/v1/object/authenticated/cbi-private/';
    if(path.startsWith(download)){
      const body=objects.get(path.slice(download.length));
      return body?new Response(body):response({error:'missing'},404);
    }
    const upload='/storage/v1/object/cbi-private/';
    if(path.startsWith(upload)&&options.method==='POST'){
      if(state.failUpload)return response({error:'offline'},503);
      objects.set(path.slice(upload.length),Buffer.from(options.body));return response({ok:true});
    }
    if(path==='/storage/v1/object/cbi-private'&&options.method==='DELETE'){
      for(const key of input.prefixes)objects.delete(key);
      return response({ok:true});
    }
    throw Error('Unexpected mock route '+path);
  }
  return {state,data,objects,fetcher};
}
