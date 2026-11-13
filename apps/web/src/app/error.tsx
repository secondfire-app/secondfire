'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="panel empty stack" role="alert"><h1>Non riusciamo a caricare questa pagina.</h1><p>Riprova tra poco. Se il problema continua, contatta chi gestisce l’azienda.</p><Button onClick={reset}>Riprova</Button></main>;
}
