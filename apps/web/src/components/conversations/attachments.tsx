import {attach} from '@/app/(workspace)/chat/attachments';
import {ActionForm} from '@/components/action-form';
export function AttachmentForms({companyId,conversationId}:{companyId:string;conversationId:string}){
 return <details className="attachments"><summary>Allega file o testo</summary><div className="stack">
  <ActionForm action={attach} submit="Allega file"><input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="conversationId" value={conversationId}/><input type="hidden" name="mode" value="file"/>
   <label>File<input type="file" name="file" accept=".txt,.md,.markdown,.pdf" required/></label><p className="small muted">Testo, Markdown o PDF con testo, fino a 10 MB.</p>
  </ActionForm>
  <ActionForm action={attach} submit="Allega testo"><input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="conversationId" value={conversationId}/><input type="hidden" name="mode" value="text"/>
   <label>Titolo del testo<input className="field" type="text" name="title" maxLength={230} required/></label><label>Testo da allegare<textarea name="text" maxLength={2000000} required rows={5}/></label>
  </ActionForm>
 </div></details>;
}
