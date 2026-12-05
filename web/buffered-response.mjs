// Delay the success acknowledgement until remote persistence is complete.
export class BufferedResponse {
  constructor(){this.headers=new Map();this.statusCode=200;this.headersSent=false;this.body=Buffer.alloc(0);}
  setHeader(name,value){this.headers.set(name.toLowerCase(),value);return this;}
  writeHead(status,headers={}){
    this.statusCode=status;for(const [k,v] of Object.entries(headers))this.setHeader(k,v);
    this.headersSent=true;return this;
  }
  end(body=''){this.body=Buffer.isBuffer(body)?body:Buffer.from(String(body));return this;}
  flush(response){
    for(const [k,v] of this.headers)response.setHeader(k,v);
    response.writeHead(this.statusCode);response.end(this.body);
  }
}
