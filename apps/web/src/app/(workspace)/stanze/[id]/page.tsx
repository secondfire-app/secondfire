import {ConversationPage} from '@/components/conversations/page';
export default async function Room({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{pagina?:string}>}){
 return <ConversationPage id={(await params).id} kind="room" page={(await searchParams).pagina}/>;
}
