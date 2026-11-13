'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="p-8"><h1 className="mb-4 text-xl">Non riusciamo a caricare questa pagina.</h1><p className="mb-4">Riprova tra poco. Se il problema continua, contatta chi gestisce l’azienda.</p><Button onClick={reset}>Riprova</Button></main>;
}
