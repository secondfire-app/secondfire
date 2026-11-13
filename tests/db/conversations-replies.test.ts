import {afterAll,beforeAll,expect,it} from 'vitest';
import {checked,cleanup,sql} from '../helpers';
import {conversationFixture,post,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>,shared:string,secret:string;
const replyOf=async(p:Person,id:string)=>checked(await p.client.from('messages').select('id,visibility,recipient_id,reply_to_id').eq('id',id)) as {id:string;visibility:string;recipient_id:string|null;reply_to_id:string|null}[];
beforeAll(async()=>{
 f=await conversationFixture();shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 secret=checked(await post(f.author,f.companyId,shared,'Privato originale',{private_recipient:f.reader.id}));
});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it('una risposta a un messaggio privato resta privata fra le stesse due persone',async()=>{
 const fromReader=checked(await post(f.reader,f.companyId,shared,'Risposta per tutti?',{reply_to:secret}));
 expect(await replyOf(f.author,fromReader)).toEqual([{id:fromReader,visibility:'private',recipient_id:f.author.id,reply_to_id:secret}]);
 expect(await replyOf(f.third,fromReader)).toEqual([]);
 const fromAuthor=checked(await post(f.author,f.companyId,shared,'Seconda risposta',{reply_to:secret,private_recipient:f.third.id}));
 expect(await replyOf(f.reader,fromAuthor)).toEqual([{id:fromAuthor,visibility:'private',recipient_id:f.reader.id,reply_to_id:secret}]);
 expect(await replyOf(f.third,fromAuthor)).toEqual([]);
 expect((await post(f.third,f.companyId,shared,'Risposta estranea',{reply_to:secret})).error?.code).toBe('42501');
});
it('una risposta a un messaggio per tutti resta per tutti e mostra il riferimento',async()=>{
 const open=checked(await post(f.author,f.companyId,shared,'Domanda per tutti'));
 const reply=checked(await post(f.third,f.companyId,shared,'Risposta per tutti',{reply_to:open}));
 for(const p of [f.author,f.reader,f.third])expect(await replyOf(p,reply)).toEqual([{id:reply,visibility:'all',recipient_id:null,reply_to_id:open}]);
});
it('il riferimento resta nullo per chi non può leggere il messaggio originale',async()=>{
 // Dato storico creato prima della regola: una risposta per tutti a un messaggio privato.
 const [legacy]=await sql`insert into public.messages(company_id,conversation_id,author_type,author_id,author_name,body)
  values(${f.companyId},${shared},'person',${f.reader.id},'Lettore','Risposta storica per tutti') returning id`;
 await sql`insert into private.message_replies(company_id,conversation_id,message_id,reply_to_id) values(${f.companyId},${shared},${legacy!.id},${secret})`;
 expect(await replyOf(f.third,legacy!.id)).toEqual([{id:legacy!.id,visibility:'all',recipient_id:null,reply_to_id:null}]);
 for(const p of [f.author,f.reader])expect((await replyOf(p,legacy!.id))[0]?.reply_to_id).toBe(secret);
 const rows=checked(await f.third.client.from('messages').select('id,reply_to_id').eq('conversation_id',shared)) as {reply_to_id:string|null}[];
 expect(rows.some(row=>row.reply_to_id===secret)).toBe(false);
 const forged=await f.third.client.rpc('reply_to_id' as never,{m:{company_id:f.companyId,id:legacy!.id}} as never);
 expect((forged as {data:unknown}).data??null).toBeNull();
});
it('il riferimento non è una colonna leggibile direttamente',async()=>{
 const [column]=await sql`select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='messages' and column_name='reply_to_id'`;
 expect(column?.n).toBe(0);
 expect((await f.third.client.schema('private' as never).from('message_replies' as never).select('*')).error).not.toBeNull();
});
