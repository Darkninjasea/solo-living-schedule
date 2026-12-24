import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useSetupStatus } from '../hooks/useAuth';
import { BrandMark } from '../components/BrandMark';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      <div className="flex flex-col gap-2 leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** What this server stores about people and who can see it, in plain words. */
export function PrivacyPage() {
  const status = useSetupStatus();
  useEffect(() => {
    document.title = 'Privacy notice · SOLO LIVING SCHEDULE';
  }, []);
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-5 py-10 sm:py-14">
      <BrandMark />
      <h1 className="font-display text-3xl font-semibold">Privacy notice</h1>
      <Part title="What is stored">
        <p>
          Your name, username, email, date of birth if you give it, and everything you enter:
          schedules, tasks, money, meals, habits, sleep, health and wellness records. Your password
          is stored only as a one-way hash that can't be read back.
        </p>
        <p>
          To keep accounts safe, the app also records sign-ins and security events with your network
          (IP) address and browser.
        </p>
      </Part>
      <Part title="Why">
        <p>Only to run the app for you. There are no ads, and your data isn't sold.</p>
      </Part>
      <Part title="Who can see it">
        <p>Other people who use the app can't see your records, unless you share with a partner.</p>
        <p>
          The person who runs this app can reach the database and make backups that contain
          everyone's records. The text of health and sleep notes is encrypted in the database, but
          that person also holds its key. Don't enter anything you wouldn't trust them with.
        </p>
        <p>
          The companies that host the app, its database and its email process the data on their
          behalf, and may do so outside your country. If you turn on alerts, they pass through your
          browser maker's service (such as Google or Apple), encrypted so that only your device can
          read them.
        </p>
      </Part>
      <Part title="Your choices">
        <p>
          You can change or delete individual records in the app at any time. You can ask the person
          who runs this app for a copy of your data, a correction, or to delete your whole account.
          Copies in older backups may remain until those backups are deleted.
        </p>
        <p>
          In the Philippines, the Data Privacy Act of 2012 gives you these rights, and you can
          complain to the National Privacy Commission.
        </p>
      </Part>
      <Part title="Contact">
        <p>
          Contact the person who shared this app with you
          {status.data?.emailDelivery ? ', or reply to any email the app sent you' : ''}.
        </p>
      </Part>
      <Link to="/" className="text-primary hover:underline">
        Back to the app
      </Link>
    </main>
  );
}
