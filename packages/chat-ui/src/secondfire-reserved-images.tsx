import type { ReactNode } from "react";
import { useContext } from "react";
import { RemoteImagesContext } from "./markdown";

/**
 * A web image request can carry chat text to its host, so a Reserved chat keeps web images
 * waiting for a tap whatever the device setting says.
 */
export function ReservedChatImages({
  reserved,
  children,
}: {
  reserved: boolean | undefined;
  children: ReactNode;
}) {
  const load = useContext(RemoteImagesContext);
  return (
    <RemoteImagesContext.Provider value={load && reserved !== true}>
      {children}
    </RemoteImagesContext.Provider>
  );
}
