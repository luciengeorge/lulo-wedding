import { createFileRoute } from "@tanstack/react-router";

const CONTACT_EMAIL = "hello@lauralucien.com";

export const Route = createFileRoute("/(legal)/_layout/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <article className="prose max-w-none dark:prose-invert">
      <h1>Privacy</h1>
      <p className="text-muted-foreground">Last updated: 8 December 2026</p>
      <p>
        We are Laura and Lucien. We run this site to invite our guests to our wedding in Lebanon in July 2027, and to
        plan it. This page says what we keep about you, why, and who else sees it.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>Your name, and the names of the people in your party.</li>
        <li>Your email address and phone number, if we have them.</li>
        <li>Your reply for each event, any dietary needs, and any note you leave us.</li>
        <li>Whether our email or WhatsApp invitation reached you, and whether you opened it or followed its link.</li>
        <li>When you visit the site from your invitation.</li>
        <li>The WhatsApp messages you send us, and the ones we send you.</li>
        <li>Our own planning notes: where you're travelling from, how you know us, a rough age group, and the like.</li>
      </ul>
      <p>Most of this comes from our own guest list. You add the rest when you reply.</p>

      <h2>Why we keep it</h2>
      <p>
        To send you your invitation, take your reply and plan the day: numbers, seating, food. We also use it to remind
        guests who haven't replied yet. We never sell it, and we don't use it for ads. Under data protection law, our
        reason is our legitimate interest in organising our wedding.
      </p>

      <h2>Who else handles it</h2>
      <p>A few services run the site for us. They hold your data on our behalf.</p>
      <ul>
        <li>Convex stores the guest list and replies, in Ireland.</li>
        <li>Vercel hosts the site and counts page views, without cookies.</li>
        <li>Resend sends our emails, and tells us when one is delivered, opened or clicked.</li>
        <li>Meta delivers our WhatsApp messages. WhatsApp's own privacy policy also covers your chats.</li>
      </ul>
      <p>
        Vercel, Resend and Meta are US companies, so your data may be handled outside the UK and EU. Each has data
        protection terms that cover this.
      </p>
      <p>Our wedding planner can also see the guest list, to help us plan.</p>

      <h2>Cookies</h2>
      <ul>
        <li>
          One cookie remembers your invitation on this device, so you don't have to find it each time. It lasts about 13
          months. Tap "Not you?" to make it forget.
        </li>
        <li>A short-lived cookie carries a message from one page to the next, then clears itself.</li>
        <li>If you sign in to our admin pages, a cookie keeps you signed in.</li>
      </ul>
      <p>
        Your browser also notes that you've seen our story, so it doesn't play again. We use no ad or tracking cookies.
      </p>

      <h2>Your IP address</h2>
      <p>
        We use it to stop people guessing the site password or flooding the site. We don't use it for anything else.
      </p>

      <h2>How long we keep it</h2>
      <p>We will delete your details within six months of the wedding, or sooner if you ask.</p>

      <h2>Your rights</h2>
      <p>
        You can ask to see what we hold about you, or to fix or delete it. If you'd like us to stop messaging you, tell
        us on WhatsApp or by email and we will. If you're unhappy with how we've handled your data, you can complain to
        the Information Commissioner's Office at <a href="https://ico.org.uk">ico.org.uk</a>.
      </p>

      <h2>Contact</h2>
      <p>
        Email us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </article>
  );
}
