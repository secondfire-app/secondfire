import {companyData,listConversations} from '@koala/db';
import {activeCompany} from '@/lib/session';
import {ActionForm} from '@/components/action-form';
import {RecentConversations} from '@/components/conversations/recent';
import {createRoom} from '../chat/actions';
export default async function Rooms(){
 const {client,active,user}=await activeCompany();if(!active)return <p>Nessuna azienda disponibile.</p>;
 const [all,options]=await Promise.all([listConversations(client,active.company_id),companyData(client,active.company_id)]);const rooms=all.filter(c=>c.kind==='room');
 return <div className="stack"><header className="page-heading"><div><h1>Stanze</h1><p className="muted">Spazi di lavoro con le persone e gli agenti che scegli.</p></div></header>
  <div className="conversation-columns"><section className="stack"><h2>Le tue stanze</h2>{rooms.length?<RecentConversations items={rooms}/>:<p className="muted">Non partecipi ancora a una stanza.</p>}</section>
   <aside className="panel stack"><h2>Nuova stanza</h2><ActionForm action={createRoom} submit="Crea stanza"><input type="hidden" name="companyId" value={active.company_id}/><label>Titolo della stanza<input type="text" name="title" maxLength={160} required/></label>
    <fieldset className="stack-small"><legend>Prime persone</legend>{options.people.filter(p=>p.user_id!==user.id).map(p=><label key={p.user_id} className="permission-toggle"><input type="checkbox" name="person" value={p.user_id}/>{p.profiles.display_name}</label>)}</fieldset>
   </ActionForm></aside>
  </div>
 </div>;
}
