import {ConversationPage} from '@/components/conversations/page';
export default async function PersonalChat({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{prima?:string}>}){
 return <ConversationPage id={(await params).id} kind="personal" before={(await searchParams).prima}/>;
}
