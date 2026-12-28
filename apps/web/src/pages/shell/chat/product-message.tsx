import type { ProductItem } from "@secondfire/contracts";
import { composerDraftKey } from "@secondfire/core";
import { productBuyText } from "@secondfire/i18n/product-buy";
import { restockNotifyText } from "@secondfire/i18n/restock-notify";
import { offerComposerText } from "../../../lib/composer/composer-draft";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { useChatCart } from "./chat-cart";
import { ProductsBlockView } from "./products-block";

export function ProductMessage({
  messageId,
  items,
  offset,
  target,
}: {
  messageId: string;
  items: readonly ProductItem[];
  offset: number;
  target: ArtifactTarget;
}) {
  const cart = useChatCart();
  function offer(text: string | undefined) {
    if (text) offerComposerText(composerDraftKey(target), text);
  }
  return (
    <ProductsBlockView
      items={items}
      onBuy={(item) => offer(productBuyText(item))}
      onNotifyRestock={(item) => offer(restockNotifyText(item))}
      onBuyFromCart={
        cart?.checkout
          ? (index) => {
              const entry = cart.entry(messageId, offset + index);
              if (entry) cart.checkout?.([entry]);
            }
          : undefined
      }
      inCart={cart ? (index) => Boolean(cart.entry(messageId, offset + index)) : undefined}
      onCart={
        cart?.setItem
          ? (index, inCart) => cart.setItem?.({ messageId, index: offset + index, inCart })
          : undefined
      }
    />
  );
}
