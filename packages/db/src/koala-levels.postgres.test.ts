import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {runAsSystem,runAsTenant,withKoalaAccessSubject} from "./database/row-security.js";
import {createKoalaUseFixture} from "./koala-use.test-support.js";
import {koalaResourcePermissions} from "./koala-resource-permissions.js";
import {koalaDelegations,koalaDelegatedOrganization} from "./koala-operational-delegations.js";
import {changeKoalaKnowledge,koalaSharedKnowledge,shareKoalaKnowledge} from "./koala-shared-knowledge.js";

describe.skipIf(process.env.VERIFY_DATABASE!=="1")("Livelli approvati per l’ufficio su PostgreSQL",()=>{
  let fx:Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async()=>{
    fx=await createKoalaUseFixture();
    await fx.owner.query('UPDATE spaces SET "isDefault"=true WHERE id=$1',[fx.id("space")]);
    for(const key of ["instagram","linkedin"]){
      await runAsSystem("seed two distinct profiles with fictitious identifiers",()=>fx.db.mcpServer.create({data:{
        id:fx.id(key),slug:key,name:key,organizationId:fx.id("space"),transport:"streamable_http",endpoint:"https://api.postiz.com/mcp-oauth-dynamic"}}));
      await fx.owner.query('INSERT INTO koala_postiz_profiles ("serverId","organizationId","externalWorkspaceId","externalProfileId") VALUES ($1,$2,$3,$4)',
        [fx.id(key),fx.id("space"),"azienda-inventata",key]);
    }
  },120_000);
  afterAll(()=>fx?.cleanup());
  const person=(name:string)=>({spaceId:fx.id("space"),userId:fx.id(name)});
  it("ricontrolla i diritti della routine già avviata e di ciascun destinatario",async()=>{
    const permissions=koalaResourcePermissions(fx.db);
    const resource={kind:"tool" as const,resource:fx.id("instagram")};
    const set=(recipient:"person"|"internal"|"agent",who:string,allow=true)=>permissions.change(person("T"),{...resource,recipient,who,allow});
    const visible=(run:typeof fx.runs.M)=>withKoalaAccessSubject({...run,runId:run.id},()=>runAsSystem("verify as the worker",async()=>
      Boolean(await fx.db.mcpServer.findUnique({where:{id:resource.resource},select:{id:true}}))));
    await set("agent",fx.id("bot"));await set("person",fx.id("M"));
    expect(await visible(fx.runs.M)).toBe(true);
    await fx.share("N");
    try{expect(await visible(fx.runs.M)).toBe(false);await set("person",fx.id("N"));expect(await visible(fx.runs.M)).toBe(true);}
    finally{await fx.revoke("N");}
    await set("internal","*");expect(await visible(fx.runs.automatic)).toBe(true);
    await set("agent",fx.id("bot"),false);expect(await visible(fx.runs.automatic)).toBe(false);
  });
  it("la delega a Instagram non autorizza LinkedIn, una seconda delega o l’uso dopo la revoca",async()=>{
    const delegations=koalaDelegations(fx.db);
    const grant={userId:fx.id("M"),action:"postiz_connect" as const,serverId:fx.id("instagram")};
    const {id}=await delegations.grant(person("T"),grant);
    const connect=(key:string)=>runAsTenant(person("M"),()=>fx.db.$transaction(tx=>koalaDelegatedOrganization(tx,person("M"),"postiz_connect",fx.id(key),true)));
    expect(await connect("instagram")).toBe(fx.id("space"));
    await expect(connect("linkedin")).rejects.toThrow("delega");
    await expect(delegations.grant(person("M"),{...grant,userId:fx.id("N")})).rejects.toThrow("delega");
    await delegations.revoke(person("T"),id);
    await expect(connect("instagram")).rejects.toThrow("delega");
  });
  it("pubblica solo l’estratto confermato, conserva le correzioni, permette il ritiro solo all’autore",async()=>{
    const share={messageId:fx.runs.M.sourceMessageId!,kind:"extract" as const,teamId:null,confirmed:true as const,topic:"Preventivo",attachmentIds:[],text:"Invented"};
    const publish=(s:ReturnType<typeof person>,text:string)=>shareKoalaKnowledge(fx.db,s,{...share,text},1024,async()=>{throw new Error("Nessun allegato selezionato");});
    await expect(publish(person("N"),share.text)).rejects.toThrow();
    await expect(publish(person("M"),"frase assente")).rejects.toThrow("estratto");
    const {id}=await publish(person("M"),share.text);
    const read=async(name:string)=>(await koalaSharedKnowledge(fx.db,person(name))).find(entry=>entry.id===id);
    expect(await read("N")).toMatchObject({body:"Invented",canEdit:false,canWithdraw:false,files:[]});
    expect(await runAsTenant(person("N"),()=>fx.db.message.findUnique({where:{id:share.messageId}}))).toBeNull();
    await changeKoalaKnowledge(fx.db,person("A"),{id,revision:1,text:"Preventivo confermato",withdraw:false});
    expect((await read("N"))?.history.map(v=>v.body)).toEqual(["Preventivo confermato","Invented"]);
    await expect(changeKoalaKnowledge(fx.db,person("A"),{id,revision:2,withdraw:true})).rejects.toThrow();
    await changeKoalaKnowledge(fx.db,person("M"),{id,revision:2,withdraw:true});
    expect(await read("N")).toBeUndefined();expect((await read("M"))?.history).toHaveLength(3);
  });
});
