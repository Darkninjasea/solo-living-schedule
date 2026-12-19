import { useEffect } from 'react';
import { PageTitle } from '../components/PageTitle';
import { AccountSection } from '../features/account/AccountSection';
import { useLocation } from 'react-router';
import { ClaudeDataSection } from '../claude/ClaudeDataSection';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';
import { useAccess } from '../hooks/useAccess';
import { NotificationPreferencesSection, PartnerSection } from '../features/partner/settings';
import { AiSettingsSection, AutomationsSection } from '../features/intelligence/settings-sections';
import {
  ActivitySection,
  PasswordSection,
  ProfileSection,
  RegionSection,
  SessionsSection,
  SettingsSection,
} from '../features/settings/sections';

export function SettingsPage() {
  const { hash } = useLocation();
  const { isPartner, ownerName } = useAccess();

  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(hash.slice(1));
    el?.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <div className="flex flex-col gap-6">
      <header className="mb-2">
        <PageTitle>Settings</PageTitle>
        <p className="mt-3 max-w-prose text-muted-foreground">
          {isPartner
            ? `Your own account: name, notifications, password and devices. ${ownerName}’s settings stay his.`
            : IS_CLAUDE
              ? 'Your name, AI and automation choices, region, and where your data lives.'
              : 'Your account and security, your partner, AI and automation choices, and region.'}
        </p>
      </header>

      {!IS_CLAUDE && !isPartner && (
        <SettingsSection
          id="account"
          title="Account"
          description="Your photo, username, date of birth and email."
        >
          <AccountSection />
        </SettingsSection>
      )}

      <SettingsSection id="profile" title="Profile" description="How the app greets you.">
        <ProfileSection />
      </SettingsSection>

      {isPartner ? <PartnerSettings /> : <OwnerSettings />}
    </div>
  );
}

function PartnerSettings() {
  return (
    <>
      <SettingsSection
        id="notifications"
        title="Notification preferences"
        description="What you want to hear about."
      >
        <NotificationPreferencesSection />
      </SettingsSection>
      <SettingsSection
        id="password"
        title="Password"
        description="Changing it signs out every other device you're signed in on."
      >
        <PasswordSection />
      </SettingsSection>
      <SettingsSection
        id="sessions"
        title="Signed-in devices"
        description="Sign out any device you don't recognise, then change your password."
      >
        <SessionsSection />
      </SettingsSection>
    </>
  );
}

function OwnerSettings() {
  return (
    <>
      <SettingsSection
        id="partner"
        title="Partner"
        description="Share your schedule with one person, who helps organise it from their own account."
      >
        <PartnerSection />
      </SettingsSection>

      {!IS_CLAUDE && (
        <SettingsSection
          id="notifications"
          title="Notification preferences"
          description="What you want to hear about, here and in the browser."
        >
          <NotificationPreferencesSection />
        </SettingsSection>
      )}

      <SettingsSection
        id="ai"
        title="AI features"
        description="Optional. Off until you turn it on; you can turn it off at any time."
      >
        <AiSettingsSection />
      </SettingsSection>

      <SettingsSection
        id="automations"
        title="Automations"
        description="Briefings, reviews, weekly reports and reminder families. Choose what runs and when."
      >
        <AutomationsSection />
      </SettingsSection>

      {!IS_CLAUDE && (
        <>
          <SettingsSection
            id="password"
            title="Password"
            description="Changing it signs out every other device you're signed in on."
          >
            <PasswordSection />
          </SettingsSection>

          <SettingsSection
            id="sessions"
            title="Signed-in devices"
            description="Sign out any device you don't recognise, then change your password."
          >
            <SessionsSection />
          </SettingsSection>

          <SettingsSection
            id="activity"
            title="Activity history"
            description="Sign-ins, account changes and everything done in the shared workspace, newest first."
          >
            <ActivitySection />
          </SettingsSection>
        </>
      )}

      <SettingsSection id="region" title="Region" description="Fixed for this installation.">
        <RegionSection />
      </SettingsSection>

      {IS_CLAUDE && (
        <SettingsSection
          id="data"
          title="Your data"
          description={
            IS_DEVICE ? 'Kept on this device.' : 'Kept privately in your Claude account.'
          }
        >
          <ClaudeDataSection />
        </SettingsSection>
      )}
    </>
  );
}
