import { notFound } from 'next/navigation';
const titles: Record<string, string> = { chat: 'Chat', stanze: 'Stanze', agenti: 'Agenti', documenti: 'Documenti', prove: 'Prove', tracce: 'Tracce' };
export default async function Placeholder({ params }: { params: Promise<{ section: string }> }) {
  const title = titles[(await params).section];
  if (!title) notFound();
  return <><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-6 text-stone-600">In arrivo</p></>;
}
