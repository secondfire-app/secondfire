import {expect,it} from 'vitest';
import {MESSAGES_PER_PAGE,agentChangeSchema,displayNameSchema,messageAuthorLabel,messagePageSchema,attachedTextSchema,calledAgents,conversationIdSchema,conversationTopic,memberChangeSchema,messageSchema,newConversationSchema,suggestedAgents} from './conversations';
const companyId='11111111-1111-4111-8111-111111111111',conversationId='22222222-2222-4222-8222-222222222222';
const scope={companyId,conversationId};const agent={id:companyId,name:'Paolo Rossi',role:'Commerciale'};
it('chat personali senza colleghi, stanze senza agente personale',()=>{
 expect(newConversationSchema.parse({companyId,kind:'personal',title:' Nota '})).toMatchObject({title:'Nota',people:[],agentId:null});
 expect(newConversationSchema.safeParse({companyId,kind:'personal',title:'Chat',people:[conversationId]}).success).toBe(false);
 expect(newConversationSchema.safeParse({companyId,kind:'room',title:'Stanza',agentId:companyId}).success).toBe(false);
 expect(newConversationSchema.parse({companyId,kind:'room',title:'Stanza',people:[conversationId]}).people).toHaveLength(1);
});
it('messaggi e fonti validati, destinatario e risposta facoltativi',()=>{
 expect(messageSchema.parse({...scope,body:' Ciao '})).toMatchObject({body:'Ciao',recipientId:null,replyToId:null,sources:[],calledAgents:[]});
 for(const body of ['', ' '.repeat(2),'x'.repeat(20001)]) expect(messageSchema.safeParse({...scope,body}).success).toBe(false);
 expect(messageSchema.safeParse({...scope,body:'File',sources:[{version_id:companyId,company_id:conversationId}]}).success).toBe(false);
 expect(messageSchema.parse({...scope,body:'File',sources:[{version_id:companyId,chunk_id:null}],recipientId:companyId}).sources).toHaveLength(1);
});
it('menzioni esatte per nome, senza confondere prefissi o caratteri speciali',()=>{
 const agents=[agent,{...agent,id:conversationId,name:'Paolo'},{...agent,id:'terzo',name:'A+B'}];
 expect(calledAgents('Ciao @Paolo Rossi, procedi.',agents)).toEqual([companyId]);
 expect(calledAgents('@Paolone e mail@Paolo',agents)).toEqual([]);
 expect(calledAgents('Nessun agente',[])).toEqual([]);
 expect(calledAgents('@A+B!',agents)).toEqual(['terzo']);
 expect(calledAgents('@paolo rossi', [agent])).toEqual([companyId]);
 expect(suggestedAgents('Ciao @Pa',agents)).toHaveLength(2);
 expect(suggestedAgents('Ciao',agents)).toEqual([]);
 expect(suggestedAgents('@Z',agents)).toEqual([]);
});
it('allegati di testo e operazioni richiedono identificativi veri',()=>{
 expect(attachedTextSchema.parse({...scope,title:'Nota',text:'Testo'}).text).toBe('Testo');
 expect(attachedTextSchema.safeParse({...scope,title:'',text:''}).success).toBe(false);
 expect(memberChangeSchema.parse({...scope,userId:companyId,adding:true}).adding).toBe(true);
 expect(agentChangeSchema.parse({...scope,agentId:companyId,adding:false}).adding).toBe(false);
 expect(conversationIdSchema.safeParse({companyId:'altro',conversationId}).success).toBe(false);
 expect(conversationTopic(companyId,conversationId)).toBe(`koala:${companyId}:${conversationId}`);
 expect(()=>conversationTopic('falso',companyId)).toThrow();
});
it('pagine di messaggi solo con cursore, mai con un numero di pagina',()=>{
 expect(messagePageSchema.parse(scope)).toEqual(scope);
 expect(messagePageSchema.parse({...scope,before:companyId}).before).toBe(companyId);
 expect(messagePageSchema.safeParse({...scope,page:2}).success).toBe(false);
 expect(messagePageSchema.safeParse({...scope,before:'2'}).success).toBe(false);
 expect(MESSAGES_PER_PAGE).toBe(100);
});
it('il nome «Sistema» è riservato e gli eventi hanno un’etichetta esplicita',()=>{
 for(const name of ['Sistema',' sistema ','SISTEMA'])expect(displayNameSchema.safeParse(name).success).toBe(false);
 expect(displayNameSchema.parse(' Sistemazione ')).toBe('Sistemazione');
 expect(displayNameSchema.safeParse(' ').success).toBe(false);
 expect(messageAuthorLabel({author_type:'system',author_name:'Sistema'})).toBe('Evento della stanza');
 expect(messageAuthorLabel({author_type:'person',author_name:'Sara'})).toBe('Sara');
});
