import {realpath,open,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {validFile} from './delegation.mjs';

export async function localOutput(directory){
  const root=await realpath(directory);
  return async(name,code)=>{
    if(!validFile(name))throw new Error('Invalid filename');
    const path=join(root,name);
    const handle=await open(path,'wx',0o600);
    try{
      await handle.writeFile(code,'utf8');
      await handle.close();
    }catch(err){
      await handle.close().catch(()=>{});
      await unlink(path).catch(()=>{});
      throw err;
    }
    return {path};
  };
}
