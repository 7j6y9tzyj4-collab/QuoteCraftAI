import type {Metadata} from "next";
import LegalPage from "@/components/LegalPage";
export const metadata:Metadata={title:"Privacy Policy — QuoteMaister"};
export default function Privacy(){
  return <LegalPage title="Privacy Policy" updated="December 10, 2026">
    <p>QuoteMaister (quotemaister.com) is estimating, invoicing and job-management software for contractors. This policy explains what we collect and how we use it.</p>
    <h2>What we collect</h2>
    <ul>
      <li><b>Account information:</b> your name and email address, and, if you sign in with Google or Apple, the basic profile (name, email) that the provider shares with us. We do not receive your Google or Apple password.</li>
      <li><b>Business data you enter:</b> clients, estimates, invoices, payments, receipts, photos, room plans and crew hours.</li>
      <li><b>Crew location (only if a crew member enables it):</b> arrival and departure at job sites, used to record working hours.</li>
      <li><b>Subscription billing:</b> handled by Stripe. We never see or store full card numbers.</li>
    </ul>
    <h2>How we use it</h2>
    <p>Only to provide the service: to sign you in, store and show your data, send sign-in emails and notifications, and process your subscription. We do not sell your data and do not use it for advertising.</p>
    <h2>Service providers</h2>
    <p>Data is stored with Supabase (database and file storage) and the app is hosted on Vercel. Emails are sent through Resend, payments through Stripe, and some features use OpenAI to read receipts and draft estimates. Each processes data only to provide its part of the service.</p>
    <h2>Your client links</h2>
    <p>Links you share with your clients show only that client&apos;s estimate, invoice or portal. You can disable a link at any time.</p>
    <h2>Retention and deletion</h2>
    <p>Your data is kept while your account is active. To export or delete your account and data, email us and we will do it within 30 days.</p>
    <h2>Contact</h2>
    <p>Questions about privacy: <a href="mailto:koyatvasya@gmail.com">koyatvasya@gmail.com</a>.</p>
  </LegalPage>;
}
