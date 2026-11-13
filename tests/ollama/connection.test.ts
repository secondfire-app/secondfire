import {expect,it} from 'vitest';
import {openAIEmbeddings} from '../../packages/models/src/index';
it.skipIf(process.env.RUN_OLLAMA_TEST !== '1')('Ollama bge-m3 restituisce 1024 dimensioni via /v1/embeddings',async()=>{
  const model=openAIEmbeddings({baseUrl:process.env.EMBEDDING_BASE_URL??'http://127.0.0.1:11434/v1',apiKey:process.env.EMBEDDING_API_KEY??''});
  const result=await model.embed(['Il magazzino fittizio Roverella consegna venti scatole.']);
  expect(result).toHaveLength(1);expect(result[0]).toHaveLength(1024);
  expect(result[0]?.every(Number.isFinite)).toBe(true);
});
