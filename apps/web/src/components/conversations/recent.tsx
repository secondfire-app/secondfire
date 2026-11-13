import Link from 'next/link';
export function ConversationIcon({kind}:{kind:string}){
 return <svg className="conversation-icon" viewBox="0 0 24 24" role="img" aria-label={kind==='room'?'Stanza':'Chat personale'}><path d={kind==='room'?'M4 21v-5h6v5M14 21v-8h6v8M4 3h6v7H4ZM14 3h6v6h-6Z':'M3 4h18v13H8l-5 4Z'}/></svg>;
}
export function RecentConversations({items,compact=false}:{items:readonly {id:string;title:string;kind:string;created_at:string}[];compact?:boolean}){
 return <ul className={compact?'recent-list':'conversation-list'}>{items.map(item=><li key={item.id}><Link href={`/${item.kind==='room'?'stanze':'chat'}/${item.id}`}><ConversationIcon kind={item.kind}/><span className="break">{item.title}</span>{!compact&&<time className="small muted" dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString('it-IT')}</time>}</Link></li>)}</ul>;
}
