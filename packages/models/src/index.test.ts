import { expect,it,vi } from 'vitest';
import { deterministicEmbeddings,openAIEmbeddings,vectorSchema } from './index';
const config = {baseUrl:'http://127.0.0.1:11434/v1/',apiKey:''};
it('sostituto deterministico, normalizzato e senza rete', async () => {
  const model = deterministicEmbeddings();
  const [one,two,other] = await model.embed(['consegna rovere','consegna rovere','magazzino']);
  expect(one).toEqual(two); expect(one).not.toEqual(other);
  expect(one).toHaveLength(1024); expect(Math.hypot(...one!)).toBeCloseTo(1);
  expect((await model.embed(['!!!']))[0]).toHaveLength(1024);
});
it('connettore invia soltanto embedding e riordina le risposte', async () => {
  const vectors = await deterministicEmbeddings().embed(['uno','due']);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[{index:1,embedding:vectors[1]},{index:0,embedding:vectors[0]}]})));
  const result = await openAIEmbeddings({...config,apiKey:'solo-prova'},fetcher).embed(['uno','due']);
  expect(result).toEqual(vectors); expect(fetcher.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/v1/embeddings');
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({model:'bge-m3',input:['uno','due']});
});
it('rifiuta errori HTTP, dimensioni, indici duplicati e ingressi vuoti', async () => {
  const vector = (await deterministicEmbeddings().embed(['uno']))[0];
  for (const response of [new Response('',{status:500}),new Response(JSON.stringify({data:[{index:0,embedding:[1]}]})),new Response(JSON.stringify({data:[{index:1,embedding:vector}]}))]) {
    await expect(openAIEmbeddings(config,vi.fn<typeof fetch>().mockResolvedValue(response)).embed(['uno'])).rejects.toThrow();
  }
  await expect(deterministicEmbeddings().embed([])).rejects.toThrow();
  expect(vectorSchema.safeParse(Array(1024).fill(0)).success).toBe(false);
});
