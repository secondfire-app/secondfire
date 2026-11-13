import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {once} from 'node:events';
import {chromium,expect} from '@playwright/test';
import {deterministicEmbeddings} from '../../packages/models/src/index';
import {checked,cleanup,company,person,sql} from '../helpers';
import {samplePdf} from '../pdf';
// Esegue la build vera di Next con un servizio locale per i soli vettori di prova.
// Non usa il selettore di sviluppo KOALA_TEST_EMBEDDINGS e non chiama modelli esterni.
const web=resolve('apps/web');
const trace=resolve(web,'.next/server/app/(workspace)/documenti/page.js.nft.json');
const traced=JSON.parse(await readFile(trace,'utf8')) as {files:string[]};
const worker=traced.files.find(file=>file.endsWith('/packages/documents/src/pdf-worker.mjs'));
if(!worker)throw new Error('Processo PDF assente dal tracciamento della build.');
await stat(resolve(dirname(trace),worker));
const embeddings=createServer(async(req,res)=>{
 if(req.method!=='POST'||req.url!=='/v1/embeddings'){res.writeHead(404).end();return;}
 const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
 const body=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {input:string[]};
 const vectors=await deterministicEmbeddings().embed(body.input);
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:vectors.map((embedding,index)=>({embedding,index}))}));
});
embeddings.listen(0,'127.0.0.1');await once(embeddings,'listening');const address=embeddings.address();
if(!address||typeof address==='string')throw new Error('Servizio di prova non avviato.');
const child=spawn(process.execPath,[resolve(web,'node_modules/next/dist/bin/next'),'start','--hostname','127.0.0.1','--port','3001'],{
 cwd:web,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',NODE_ENV:'production',EMBEDDING_BASE_URL:`http://127.0.0.1:${address.port}/v1`,EMBEDDING_API_KEY:'',KOALA_TEST_EMBEDDINGS:'0'},stdio:['ignore','pipe','pipe'],detached:true,
});
let output='';child.stdout.on('data',chunk=>{output+=String(chunk);});child.stderr.on('data',chunk=>{output+=String(chunk);});
let owner:Awaited<ReturnType<typeof person>>|undefined,companyId:string|undefined;
const browser=await chromium.launch({channel:'chrome'});
try{
 await expect.poll(async()=>{try{return (await fetch('http://127.0.0.1:3001/accesso')).status;}catch{return 0;}},{timeout:30000}).toBe(200);
 owner=await person('produzione-pdf');companyId=await company(owner.id,'PDF Produzione Fantasia');
 const page=await browser.newPage();await page.goto('http://127.0.0.1:3001/accesso');await page.getByLabel('Email',{exact:true}).fill(owner.email);await page.getByLabel('Password',{exact:true}).fill(owner.password);await page.getByRole('button',{name:'Entra',exact:true}).click();await expect(page).toHaveURL('http://127.0.0.1:3001/chat');
 await page.getByRole('link',{name:'Documenti',exact:true}).click();
 const bytes=samplePdf(['PDF inventato compilato per la prova di produzione.']);
 await page.getByLabel('Scegli il file dal computer').setInputFiles({name:'Produzione.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)});await page.getByRole('button',{name:'Carica documento',exact:true}).click();
 await expect(page.getByRole('link',{name:'Scarica versione 1'})).toBeVisible({timeout:30000});
 await expect(page.getByText('Pronto',{exact:true}).first()).toBeVisible();
 const versions=checked(await owner.client.from('document_versions').select('id,processing_status').eq('company_id',companyId));expect(versions).toHaveLength(1);expect(versions[0]!.processing_status).toBe('ready');
 const chunks=checked(await owner.client.from('document_chunks').select('content').eq('company_id',companyId));expect(chunks.some(chunk=>chunk.content.includes('prova di produzione'))).toBe(true);
 const response=await page.request.get(new URL((await page.getByRole('link',{name:'Scarica versione 1'}).getAttribute('href'))!,page.url()).href);expect(response.ok()).toBe(true);expect((await response.body()).equals(Buffer.from(bytes))).toBe(true);
 console.log('Produzione: 1 prova PDF superata; processo presente nel tracciamento, estrazione, indice e download verificati.');
}catch(error){console.error(output);throw error;}
finally{
 await browser.close();if(child.pid&&child.exitCode===null){const stopped=once(child,'exit');process.kill(-child.pid,'SIGTERM');await stopped;}embeddings.close();
 await cleanup(companyId?[companyId]:[],owner?[owner.id]:[]);await sql.end();
}
