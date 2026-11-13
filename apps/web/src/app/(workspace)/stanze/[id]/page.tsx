import {ConversationPage} from '@/components/conversations/page';
export default async function Room({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{prima?:string;rispondi?:string}>}){
 return <ConversationPage id={(await params).id} kind="room" before={(await searchParams).prima} respondTo={(await searchParams).rispondi}/>;
}
