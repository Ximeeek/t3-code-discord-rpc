import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import {
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  type DiscordPresenceSnapshot,
} from "@t3tools/contracts";
import { buildDiscordPresence } from "@t3tools/discord-presence/core";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { DiscordSettings } from "./DiscordSettings";
import { DiscordPresencePreview } from "./DiscordPresencePreview";

vi.mock(import("../../env"), () => ({ isElectron: true }));
vi.mock(import("../../state/discordPresence"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    discordPresenceProjectsAtom: Atom.make([{ key: "sample/project", name: "Private project" }]),
    discordPresenceStatusAtom: Atom.make({ state: "hidden" as const, activity: null }),
    discordPresenceSnapshotAtom: Atom.make({
      now: 1_800_000_000_000,
      idleSince: 1_800_000_000_000,
      threads: [
        {
          id: "sample-thread",
          projectKey: "sample/project",
          phase: "thinking" as const,
          running: true,
          updatedAt: 1_800_000_000_000,
          startedAt: 1_799_999_875_000,
          provider: "codex",
          model: "gpt-6.1-sol",
          effort: "high",
          subagents: 0,
          title: "Private sprint",
          project: "Private project",
          branch: "feature/private",
        },
      ],
    }),
  };
});

const snapshot: DiscordPresenceSnapshot = {
  now: 1_800_000_000_000,
  idleSince: 1_800_000_000_000,
  threads: [
    {
      id: "test",
      projectKey: "test/project",
      phase: "thinking",
      running: true,
      updatedAt: 1_800_000_000_000,
      startedAt: 1_799_999_875_000,
      provider: "codex",
      model: "gpt-6.1-sol",
      effort: "high",
      subagents: 0,
      title: "Private sprint",
    },
  ],
};

it("shares only selected fields, hides projects and restores privacy defaults through keyboard controls", async () => {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    discordPresence: { ...DEFAULT_DISCORD_PRESENCE_SETTINGS, applicationId: "123456789012345678" },
  });
  using _persist = vi
    .spyOn(ensureLocalApi().persistence, "setClientSettings")
    .mockResolvedValue(undefined);
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <DiscordSettings />
    </RegistryContext.Provider>,
    { router: "/settings/discord" },
  );
  const card = screen.getByRole("group", { name: "Discord activity card" });
  await expect.element(card).toHaveTextContent("No activity is shared.");
  const applicationId = screen.getByRole("textbox", { name: "Discord application ID" });
  await userEvent.clear(applicationId);
  await userEvent.type(applicationId, "sk-accidental-token");
  await userEvent.keyboard("{Tab}");
  await expect.element(applicationId).toHaveAttribute("aria-invalid", "true");
  expect(getClientSettings().discordPresence.applicationId).toBe("123456789012345678");
  await userEvent.clear(applicationId);
  await userEvent.type(applicationId, "223456789012345678");
  await userEvent.keyboard("{Enter}");
  await expect.element(applicationId).toHaveFocus();
  expect(getClientSettings().discordPresence.applicationId).toBe("223456789012345678");
  const share = screen.getByRole("switch", { name: "Share activity on Discord" });
  await userEvent.click(share);
  await expect.element(share).toHaveFocus();
  await expect.element(card.getByText("Thinking", { exact: true })).toBeVisible();
  await expect.element(card.getByText("Codex · GPT-6.1 Sol · high", { exact: true })).toBeVisible();
  await expect.element(card).not.toMatchTextContent(/Private sprint/);
  const idleTimeout = screen.getByRole("spinbutton", { name: "Idle timeout in minutes" });
  await userEvent.clear(idleTimeout);
  await userEvent.type(idleTimeout, "5");
  await userEvent.keyboard("{Enter}");
  await expect.element(idleTimeout).toHaveFocus();
  expect(getClientSettings().discordPresence.idleTimeoutMinutes).toBe(5);
  const title = screen.getByRole("switch", { name: "Thread title", exact: true });
  await userEvent.click(title);
  await userEvent.keyboard(" ");
  await expect.element(title).not.toBeChecked();
  await userEvent.keyboard(" ");
  await expect.element(card).toMatchTextContent(/Private sprint/);
  await userEvent.click(screen.getByRole("switch", { name: "Never show Private project" }));
  await expect.element(card).toHaveTextContent("No activity is shared.");
  expect(getClientSettings().discordPresence.hiddenProjectKeys).toEqual(["sample/project"]);
  await userEvent.click(screen.getByRole("button", { name: "Hide now", exact: true }));
  await expect
    .element(screen.getByRole("button", { name: "Show again", exact: true }))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Reset to defaults", exact: true }));
  await expect.element(share).not.toBeChecked();
  expect(getClientSettings().discordPresence).toEqual(DEFAULT_DISCORD_PRESENCE_SETTINGS);
});

it("previews sample actions without mutating settings and uses the same activity fields", async () => {
  const settings = {
    ...DEFAULT_DISCORD_PRESENCE_SETTINGS,
    enabled: true,
    applicationId: "123456789012345678",
  };
  const expected = buildDiscordPresence(snapshot, settings)!;
  await using screen = await render(
    <DiscordPresencePreview
      settings={settings}
      snapshot={snapshot}
      sentActivity={null}
      connected={false}
    />,
    { router: "/settings/discord" },
  );
  const card = screen.getByRole("group", { name: "Discord activity card" });
  await expect.element(card.getByText(expected.details!, { exact: true })).toBeVisible();
  await expect.element(card.getByText(expected.state!, { exact: true })).toBeVisible();
  await expect.element(card).not.toMatchTextContent(/Private sprint/);
  for (const [label, headline] of [
    ["Thinking", "Thinking"],
    ["Planning", "Planning"],
    ["Running commands", "Running commands"],
    ["Editing code", "Editing code"],
    ["Reading code", "Reading code"],
    ["Searching", "Searching"],
    ["Browsing the web", "Browsing the web"],
    ["Waiting for approval", "Waiting for approval"],
    ["Waiting for your answer", "Waiting for your answer"],
    ["Delegating", "Delegating to 3 subagents"],
    ["Working", "Working"],
    ["Idle", "Idle"],
    ["Multiple running threads", "Running commands · 2 threads running"],
  ]) {
    await userEvent.click(screen.getByRole("combobox", { name: "Preview state" }));
    await userEvent.click(page.getByRole("option", { name: label!, exact: true }));
    await expect.element(card.getByText(headline!, { exact: true })).toBeVisible();
    await expect.element(card).not.toMatchTextContent(/Private sprint/);
  }
  await expect
    .element(
      screen.getByText(
        "Sample only. Changing this selector never sends sample activity to Discord.",
      ),
    )
    .toBeVisible();
  expect(settings).toEqual({
    ...DEFAULT_DISCORD_PRESENCE_SETTINGS,
    enabled: true,
    applicationId: "123456789012345678",
  });
  await screen.rerender(
    <DiscordPresencePreview
      settings={{ ...settings, enabled: false }}
      snapshot={snapshot}
      sentActivity={null}
      connected={false}
    />,
  );
  await expect.element(card).toHaveTextContent("No activity is shared.");
});
