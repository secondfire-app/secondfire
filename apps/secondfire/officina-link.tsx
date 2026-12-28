import { Button } from "@secondfire/ui-web";
import johnny from "./assets/secondfire-senza-colore-20.svg";
import head from "./assets/secondfire-senza-colore-32.svg";

export function OfficinaLink({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="ghost" className="mb-1 justify-start" onClick={onOpen}>
      <span className="flex items-center" aria-hidden="true">
        <img src={head} alt="" className="size-5" />
        <img src={johnny} alt="" className="-ms-1 mt-1 size-4 rounded-full bg-sidebar" />
      </span>
      Officina
    </Button>
  );
}
