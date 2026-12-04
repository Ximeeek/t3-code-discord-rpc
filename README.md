# Agent Presence

**An unofficial source fork of [T3 Code](https://github.com/pingdotgg/t3code), with private-by-default Discord Rich Presence. This project is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.**

The repository is named `t3-code-discord-rpc` to identify the upstream integration. Agent Presence is the fork's own name. This repository publishes source, not desktop binaries, packages, or releases. Upstream's [MIT license](./LICENSE), copyright notices, and [trademark policy](./TRADEMARK.md) remain in place.

Show what your coding agents are doing without putting their conversations on your Discord profile. The desktop app adds **Settings → Discord**, a live preview, field controls, a project hide list, and **Hide now / Show again** in Settings and the command palette.

![Illustration of a Discord activity card showing Editing code and a recognized provider, model, and effort, with original orbital artwork](./assets/discord-presence/preview.svg)

_Illustration, not a screenshot. Discord controls its final card layout and application name._

## What appears

- A state such as Thinking, Planning, Running commands, Editing code, Reading code, Searching, Browsing the web, Waiting for approval, Delegating, or Idle, when the client has a reliable signal.
- A recognized provider, known model, and reasoning effort; custom providers and models use generic labels.
- An elapsed timer anchored to the selected turn's start, and a subagent count.
- One activity across connected environments. Approval takes priority, then the most recently active running thread, then idle. More than one running thread adds a thread count.

Thread title, project name, branch, diff totals, and session totals are separate opt-ins, all off by default. Presence clears when disabled, hidden, or the app quits, and after the idle timeout (10 minutes by default). A project on the never-show list is excluded even when extra fields are enabled.

## Privacy

**Presence is off until you enable it. Everything published is visible to people who can view your Discord activity.**

The integration derives state from event kinds and lifecycle state, never from prompt, message, command, or agent-output text. It does not publish file paths or names, URLs, remote hostnames, usernames, home directories, environment variables, tokens, repository remotes, or errors. There are no activity buttons, links, OAuth flows, or stored Discord tokens.

Free-text extras pass through a conservative filter before publication. A field that resembles a secret, email, absolute path, URL, long encoded value, or unsafe Unicode is omitted rather than partially redacted; safe text is bounded. Filtering cannot decide whether an otherwise ordinary project name is confidential. Leave extras off for private work, or exclude the project entirely.

One pure function builds both the preview and outgoing activity. Electron validates renderer data again and applies that gate before sending. The integration communicates only with the local Discord IPC socket: no HTTP, telemetry, account access, or new server subscriptions. Your coding providers and the rest of the upstream app retain their existing network behavior.

## Set up Discord

You need a Discord **desktop** client on the same machine as this desktop app, signed into your account, and a Discord application you own.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and choose **New Application**. Use your own name, for example **Agent Presence**. The application's name is what Discord normally shows after **Playing**; the local card cannot rename it.
2. Open **General Information** and copy the **Application ID**. This is a public number, not a client secret or bot token. No bot, OAuth redirect, or privileged intent is required.
3. Open **Rich Presence → Art Assets** and upload the PNGs in [`assets/discord-presence/png`](./assets/discord-presence/png). Enter the exact keys below, without `.png`.
4. In Discord, open **User Settings → Activity Privacy** and turn on activity sharing if you want others to see the card. Labels can vary between Discord versions. Also check any per-server activity-sharing controls.
5. Run the fork from source, open **Settings → Discord**, paste the Application ID, and enable presence. Start an agent turn and compare the live preview with your Discord profile.

| Asset key    | PNG                                                              | Used for                       |
| ------------ | ---------------------------------------------------------------- | ------------------------------ |
| `presence`   | [`presence.png`](./assets/discord-presence/png/presence.png)     | Large orbital image            |
| `thinking`   | [`thinking.png`](./assets/discord-presence/png/thinking.png)     | Thinking                       |
| `planning`   | [`planning.png`](./assets/discord-presence/png/planning.png)     | Planning                       |
| `commands`   | [`commands.png`](./assets/discord-presence/png/commands.png)     | Running commands               |
| `editing`    | [`editing.png`](./assets/discord-presence/png/editing.png)       | Editing code                   |
| `reading`    | [`reading.png`](./assets/discord-presence/png/reading.png)       | Reading code                   |
| `searching`  | [`searching.png`](./assets/discord-presence/png/searching.png)   | Searching                      |
| `browsing`   | [`browsing.png`](./assets/discord-presence/png/browsing.png)     | Browsing the web               |
| `approval`   | [`approval.png`](./assets/discord-presence/png/approval.png)     | Waiting for approval           |
| `delegating` | [`delegating.png`](./assets/discord-presence/png/delegating.png) | Delegating                     |
| `running`    | [`running.png`](./assets/discord-presence/png/running.png)       | Working without a finer signal |
| `idle`       | [`idle.png`](./assets/discord-presence/png/idle.png)             | Idle                           |

Discord may cache newly uploaded art; wait a few minutes and restart Discord if needed. The text can work before artwork appears. The [user guide](./docs/user/discord-rich-presence.md) explains the controls; the [setup runbook](./docs/operations/discord-rich-presence-setup.md) covers assets and verification.

## Run from source

Install Git and [Vite+](https://viteplus.dev/guide/), then clone with long paths enabled on Windows:

```sh
git clone -c core.longpaths=true https://github.com/Ximeeek/t3-code-discord-rpc.git
cd t3-code-discord-rpc
vp i
vp run dev:desktop --home-dir .t3/discord-dev --no-seed
```

Vite+ supplies the pinned Node version and workspace package manager. The explicit home directory keeps this development app separate from an installed app's data. Do not point it at `~/.t3/userdata`. The dev runner prints the actual ports; do not set `VITE_HTTP_URL` or `VITE_WS_URL`.

For your own work, configure a provider in Settings as described in the [upstream user guides](./docs/user/README.md). To try free recorded turns with **Replay (dev)**, also start a source server and connect it as an environment; the bundled desktop server does not register Replay. Follow the [Replay setup steps](./docs/operations/discord-rich-presence-setup.md#try-free-replay-turns).

Local development still includes inherited upstream UI; this source fork does not distribute branded binaries. Rebrand the application, icons, and protected marks before redistributing any build, as required by [TRADEMARK.md](./TRADEMARK.md).

Rebuild original Discord art from the committed SVG sources:

```sh
node scripts/generate-discord-presence-assets.ts
node scripts/generate-discord-presence-assets.ts --check
```

Run these commands with the pinned Node runtime. See the [development runbook](./docs/operations/00_development.md) for platform prerequisites and contributor tooling.

## Sync upstream

Keep `origin` pointing at your fork and `upstream` at `pingdotgg/t3code`. Add the latter once if missing:

```sh
git remote add upstream https://github.com/pingdotgg/t3code.git
```

With a clean working tree on `main`:

```sh
git fetch upstream main
git merge upstream/main
vp i
vp run check:changed
vp run i18n:check
git push origin main
```

Resolve any merge conflicts before running checks and pushing. Merge upstream history; do not force-push. No upstream pull request is needed for this fork.

## Troubleshooting

**Setup required:** Copy the numeric Application ID from General Information. Do not paste a token, secret, URL, or application name. An ID that looks valid can still refer to a missing application; check the plain-language status hint.

**Discord not running:** Open the Discord desktop app on the same machine. Browser Discord and a Discord client on the remote agent server cannot receive this desktop client's IPC. The integration retries silently with capped backoff, so a reconnect can take up to about a minute.

**Connected but no card:** Enable Discord's activity-sharing setting, check per-server sharing, and inspect your profile from another account if needed. **Hidden**, the idle timeout, and the per-project never-show list intentionally suppress publishing. Use **Show again** to undo a manual hide.

**Flatpak or Snap:** Sandbox isolation may prevent an app from reaching Discord's socket. Discovery includes common Flatpak and Snap locations, but cannot bypass sandbox permissions. Prefer a desktop Discord installation that shares the local IPC namespace with this app. See the [setup runbook](./docs/operations/discord-rich-presence-setup.md#flatpak-and-snap).

**Updates look delayed:** Routine updates are coalesced and sent at least 15 seconds apart. The timer keeps its original turn start. Hiding and disabling clear presence promptly. Discord can additionally cache card and asset changes.

**A field disappeared:** Its toggle may be off, the provider may not expose it, or the privacy filter may have dropped it. Do not put confidential material in titles or branches and assume redaction will recognize every secret.

## Limits and attribution

Presence runs only in the desktop app. Web and mobile do not connect to Discord IPC, and settings are local to this client. Offline or removed environments do not contribute live activity. Providers expose different levels of detail; work without a reliable event kind is shown as generic activity. Extra statistics use already available client state rather than fetching more data: diff totals cover the selected turn, and session totals cover loaded completed turns, not lifetime history. Discord controls profile visibility, layout, caching, and application approval behavior.

The source preserves the full history and MIT attribution of [pingdotgg/t3code](https://github.com/pingdotgg/t3code). Prior art reviewed for the design includes [StiensWout's privacy-safe presence proposal](https://github.com/pingdotgg/t3code/pull/5714), [snekxs's desktop presence proposal](https://github.com/pingdotgg/t3code/pull/18346), and [5djr's extension-host experiment](https://github.com/pingdotgg/t3code/pull/44643). Those proposals informed ownership, reconnect, and privacy decisions; this integration is developed independently. Upstream closed presence as outside its product scope, so direct feature requests to this fork.

The new orbital artwork and state glyphs are original SVG geometry, with no T3 logos or brand assets. They are covered by this repository's [MIT license](./LICENSE). No Discord SDK or abandoned `discord-rpc` dependency is needed. Protocol references: [Discord RPC](https://docs.discord.com/developers/topics/rpc), [Activity object](https://docs.discord.com/developers/events/gateway-events#activity-object), and [Rich Presence](https://docs.discord.com/developers/rich-presence/overview).
