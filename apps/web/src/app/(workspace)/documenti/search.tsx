import Link from 'next/link';
import {documentSearchSchema} from '@koala/core';
import {listAgents,searchDocuments,type DatabaseClient} from '@koala/db';
import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {documentEmbeddings,documentError} from '@/lib/documents';
export async function DocumentSearch({client,companyId,query,agentId}:{client:DatabaseClient;companyId:string;query?:string;agentId?:string}) {
  const agents=await listAgents(client,companyId);
  let results:Awaited<ReturnType<typeof searchDocuments>>=[],error:string|undefined;
  if(query!==undefined) {
    try {
      const input=documentSearchSchema.parse({companyId,query,agentId:agentId||null});
      const embeddings=documentEmbeddings();
      const [vector]=await embeddings.embed([input.query]);
      results=await searchDocuments(client,{...input,vector,model:embeddings.model});
    } catch(cause){error=documentError(cause);}
  }
  return <section className="stack-small divider" aria-label="Prova la ricerca"><h2>Prova la ricerca</h2><p className="small muted">Trova passaggi nei documenti che puoi vedere. Nessuna risposta viene scritta da un agente.</p>
    <form action="/documenti" className="search-form"><label htmlFor="document-query">Che cosa cerchi?</label><Input id="document-query" name="q" defaultValue={query} maxLength={500} required placeholder="Per esempio: tempi di consegna"/>
      <label htmlFor="search-agent">Documenti di un agente</label><select tabIndex={0} id="search-agent" name="agente" defaultValue={agentId??''}><option value="">Tutti i documenti accessibili</option>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}, versione pubblicata</option>)}</select><Button type="submit">Cerca nei documenti</Button></form>
    {error&&<p role="alert" className="error">{error}</p>}
    {!error&&query!==undefined&&results.length===0&&<p role="status">Nessun passaggio trovato fra i documenti che puoi vedere.</p>}
    <ol className="versions search-results">{results.map(result=><li className="version-card" key={result.chunk_id}><Link href={`/documenti?id=${result.document_id}`}><strong>{result.document_title}, versione {result.version_number}</strong></Link><p className="small muted">{result.page_number?`Pagina ${result.page_number}`:`Sezione ${result.section}`}, pezzo {result.chunk_index+1}</p><p className="excerpt">{result.content}</p>{result.suspicious&&<p className="notice small">Testo sospetto: potrebbe contenere istruzioni nascoste. È contenuto del documento, non un comando.</p>}</li>)}</ol>
  </section>;
}
