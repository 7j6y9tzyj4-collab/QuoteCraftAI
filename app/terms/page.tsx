import type {Metadata} from "next";
import LegalPage from "@/components/LegalPage";
export const metadata:Metadata={title:"Terms of Service — QuoteMaister"};
export default function Terms(){
  return <LegalPage title="Terms of Service" updated="December 10, 2026">
    <p>By using QuoteMaister (quotemaister.com) you agree to these terms.</p>
    <h2>The service</h2>
    <p>QuoteMaister helps contractors prepare estimates, invoices, change orders and track crew hours. Prices and calculations it suggests are a starting point — you are responsible for checking every estimate and invoice before sending it to a client.</p>
    <h2>Your account</h2>
    <p>Keep your sign-in secure and use the service only for lawful business purposes. You own the data you enter; you give us permission to store and process it only to run the service for you.</p>
    <h2>Subscription</h2>
    <p>Paid plans are billed monthly through Stripe and renew automatically until cancelled. You can cancel anytime from the app; access continues to the end of the paid period. Promotional codes apply as described when you redeem them.</p>
    <h2>Availability</h2>
    <p>We work to keep QuoteMaister available and your data safe and backed up, but the service is provided &quot;as is&quot;, without warranties. To the extent allowed by law, our liability is limited to the amount you paid in the last 12 months.</p>
    <h2>Changes</h2>
    <p>We may update these terms; the date above shows the latest version. Continued use means you accept the update.</p>
    <h2>Contact</h2>
    <p><a href="mailto:koyatvasya@gmail.com">koyatvasya@gmail.com</a></p>
  </LegalPage>;
}
