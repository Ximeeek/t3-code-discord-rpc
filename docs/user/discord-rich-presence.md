# Discord Rich Presence

This unofficial fork can show your agent activity on your Discord profile. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. Sharing starts off and is saved separately on each desktop client.

You need the desktop app and the Discord desktop client running on the same machine. Your agents can run in connected remote environments. A browser or mobile client cannot publish activity to the Discord desktop client.

## Set up your Discord application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and choose **New Application**.
2. Give the application your own name, such as **Agent Presence**. This is the application name Discord shows after **Playing**. Use original branding; this fork does not supply a Discord application or use T3 logos.
3. Open **General Information**, copy the **Application ID**, and paste it into **Settings → Discord → Application ID** in the desktop app. The ID is public. Do not paste a bot token, client secret or account token.
4. In the portal, open **Rich Presence → Art Assets** and upload the generated PNGs from [`assets/discord-presence/png`](../../assets/discord-presence/png). Use the exact asset keys below. Discord can take several minutes to make uploaded images available.
5. In Discord, open **User Settings → Activity Privacy** and turn on **Share your detected activities with others**. Also check any per-server activity privacy preferences. These are Discord account settings; this integration does not change them.
6. Keep Discord open, then turn on **Settings → Discord → Share activity on Discord**. The status becomes **Connected** once Discord accepts the connection. Start an agent turn and check your Discord profile.

No OAuth sign-in, bot, access token or Discord SDK installation is needed.

| Asset key    | Purpose                             |
| ------------ | ----------------------------------- |
| `presence`   | Large original artwork              |
| `thinking`   | Thinking                            |
| `planning`   | Planning                            |
| `commands`   | Running commands                    |
| `editing`    | Editing code                        |
| `reading`    | Reading code                        |
| `searching`  | Searching                           |
| `browsing`   | Browsing the web                    |
| `approval`   | Waiting for approval or your answer |
| `delegating` | Delegating to subagents             |
| `running`    | Working                             |
| `idle`       | Idle                                |

## Choose what to share

By default, activity contains a general action, a recognized provider and known model, a recognized reasoning effort, a turn timer, and an active subagent count. For example:

```text
Thinking
Codex · GPT-6.1 Sol · high
2:05 elapsed
```

The timer starts with the selected turn and keeps its start time when the activity updates. When several threads are running, one activity represents them all: a thread waiting for approval has priority, followed by the most recently active running thread, then idle. A count appears when more than one thread is running. Only currently connected environments contribute.

Thread titles, project names, git branches, diff statistics and session statistics are individually off by default. Anything you turn on is visible on your Discord profile. Diff statistics cover the selected turn. Session counts cover completed turns already loaded in the client, not lifetime totals. These fields appear only when the information is already available.

Titles, project names and branches pass through privacy filtering. A field that resembles a secret, email, URL, absolute path, filename, encoded token or disguised text is omitted entirely. Safe text is shortened to Discord's limits. Filtering reduces accidental disclosure; an ordinary-looking project or branch name can still be sensitive, so keep these options off unless you want to publish them.

Prompts, messages, agent output, command lines, filenames, filesystem paths, hostnames, usernames, environment variables, tokens, repository remotes and error text are never selected for activity. Custom provider instance names and unrecognized model IDs use generic labels. There are no activity buttons, links or telemetry, and this integration communicates only with local Discord IPC.

## Hide activity

- Choose **Hide now** in Discord settings or search the command palette for **Hide Discord activity now**. Choose **Show again** to resume with your saved fields.
- Add a project to **Never show these projects** to exclude its activity, names, statistics and thread counts. This overrides every other setting. The exclusion remains when that environment disconnects.
- **Clear after idle** defaults to 10 minutes with no running turn. Turning sharing off or quitting the desktop app also clears activity.
- **Reset to defaults** turns sharing off, clears the application ID and hidden-project list, and restores the field defaults.

The preview uses the same privacy filtering as the activity sent to Discord. Its sample selector is for previewing only and never publishes sample activity. Activity updates are coalesced, with at least 15 seconds between normal updates; privacy actions clear immediately. When an update is queued, expand the last-sent card to see what Discord has most recently received. Discord controls the final appearance, application name and uploaded artwork.

## Understand activity labels

The integration uses existing activity kinds, not message text or command arguments. Detailed labels depend on what the provider reports and which thread details are already loaded. A running thread without a reliable action kind shows **Working**, rather than guessing what it is doing. Planning requires an actual planning mode or plan event. Questions and sign-in requests can show **Waiting for your answer** without revealing the question or service.

Provider-native and delegated subagents are counted from available running child records. Monitoring, background servers and incomplete provider metadata can limit the detail available. A custom ACP agent keeps a generic identity. The same conservative activity rules apply across providers.

## Troubleshooting

**Setup required:** Check the application ID in the Developer Portal. It must contain 17–20 digits, with no spaces or token prefix. The application name is configured in Discord, not in the ID field.

**Discord not running:** Start or restart the Discord desktop client on this machine. The browser version of Discord does not expose the required IPC socket. Connection retries are automatic, with a delay of up to about a minute after repeated failures. Both applications must run as the same operating-system user.

**Connected, but no profile activity:** Make sure sharing is enabled in Discord's Activity Privacy settings, the integration is not hidden, a project is not excluded, and the idle timeout has not elapsed. Wait for the next coalesced update. Other applications can compete for the activity Discord chooses to display.

**Missing artwork:** Check that every uploaded key matches the table exactly. Allow time for Discord's asset cache. Uploaded images belong to your application ID.

**Flatpak or Snap on Linux:** The client checks conventional sandbox socket locations as well as the standard runtime and temporary directories. A sandbox can still prevent access. Use Discord's supported IPC bridge for that installation or a Discord desktop package that exposes a socket to the app. No broad filesystem permission changes are required by this integration.

**Error:** Follow the plain-language hint in Settings. Error details from Discord are never included in your public activity. Verify the ID and asset keys, then restart Discord if needed.

**Remote environments:** Run Discord beside the desktop client. Installing Discord on the remote agent server does not help. Disconnected or cached environment state is excluded until the client can confirm it is current.

## Limitations

Discord account settings and a user-owned Discord application are required. The integration cannot create the application, upload assets, enable activity sharing or verify how another person sees your profile. Native Discord behavior can differ between operating systems and versions. The source checkout includes no packaged releases under the upstream product's branding; see the [source build instructions](../../README.md).
