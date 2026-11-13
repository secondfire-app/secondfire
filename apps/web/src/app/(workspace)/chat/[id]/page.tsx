import {ConversationPage} from '@/components/conversations/page';
export default async function PersonalChat({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{pagina?:string}>}){
 return <ConversationPage id={(await params).id} kind="personal" page={(await searchParams).pagina}/>;
}
