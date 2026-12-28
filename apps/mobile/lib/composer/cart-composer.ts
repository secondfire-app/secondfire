import type { ThreadComposerHandle } from "../../components/composer/thread-composer";

export { handOffCart } from "@secondfire/i18n/cart-checkout";

export function cartComposer(
  composer: Pick<ThreadComposerHandle, "addReply" | "snapshot">,
  members: readonly { botId: string; name: string }[] | undefined,
) {
  return { snapshot: composer.snapshot, append: composer.addReply, members };
}
