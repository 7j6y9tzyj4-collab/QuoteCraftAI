// QuoteMaister 2.0 — how a document's amount is shown to the client in lists. Presentation only: no amount is
// calculated here; the numbers come from the DTO and from the price recorded when the client approved.
import type { ClientChoicePrice, ClientDocDTO } from "./dto";

/** What the client approved: who signed, which option, and the price of the choice (null for documents without one). */
export type Approval = { name: string; optionName: string; price: ClientChoicePrice | null };

/** The approved amount once approved; before that, the range of the options' base prices when the estimate has
 *  options; otherwise the document's amount. */
export function docAmountLabel(d: ClientDocDTO, approval: Approval | undefined, fmt: (n: number, cents?: boolean) => string): string {
  if (approval?.price) return fmt(approval.price.total, true);
  if (!approval && d.choice && d.choice.range.low !== d.choice.range.high) return `${fmt(d.choice.range.low, true)} – ${fmt(d.choice.range.high, true)}`;
  return fmt(d.amount);
}
