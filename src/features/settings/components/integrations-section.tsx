"use client";

import { GmailSettings } from "@/features/gmail/components/gmail-settings";
import { ProviderList } from "@/features/chat/components/connect";
import { SpotifySettings } from "@/features/spotify/components/spotify-settings";
import { SettingsCard } from "./settings-page";

export function ChatSection() {
  return (
    <SettingsCard
      title="Assistants"
      description="Connect the ones you want to chat with. A message, and any page you share with it, goes straight from this device to the assistant you picked."
    >
      <ProviderList />
    </SettingsCard>
  );
}

export function IntegrationsSection() {
  return (
    <>
      <GmailSettings />
      <SpotifySettings />
    </>
  );
}
