# Dave the Possum

Dave is an 8-bit possum who walks the top edge of your VS Code status bar. He has strong feelings about exit code 1 and a taste for technical debt.

[Install Dave from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=aaishika.possumden)

![Dave walks along the macOS status bar with “Codex 16% left” above his head, turns to hiss, and scampers away.](media/dave-status-bar.gif)

On **macOS 13+**, Dave appears above the status bar in the focused VS Code window. On **Windows and Linux**, run **Dave the Possum: Open Habitat** from the Command Palette. To meet him before breaking a build, run **Dave the Possum: Open Settings and Demo**, pick **Build failure**, and select **Play demo**.

## Dave’s field guide

| If Dave… | Check this |
| --- | --- |
| Hisses and lunges | A test, build, lint, or type-check run failed. New design findings such as missing alt text or an import cycle also earn a hiss. His habitat shows the rule. |
| Eats a scrap of paper | You saved a source file with fewer `TODO`, `FIXME`, or `HACK` comment tags. For a snack, save `// TODO: feed Dave` in a JavaScript file, then delete it and save again. |
| Plays dead | Open **Problems** or check the coding agent shown above his head. Dave gets up when the errors clear and quota is available. |
| Bolts | He caught you following him with the pointer. Catch him and click for a hiss. |

Dave watches VS Code tasks and recognizes commands like `npm test`, `pytest`, and `cargo build` in a shell-integrated terminal. For a custom test runner, set `"group": "test"` on its task. Test Explorer runs need to surface through a task or a recognized terminal command.

## How much quota is left?

Open **Settings and Demo → Coding agent** and pick one. Dave starts with Codex. If you’ve used 84% of your allowance, his bar reads **16% left**. Each reading comes from the selected agent’s local installation and signed-in account.

| Coding agent | What Dave measures | Connect your account |
| --- | --- | --- |
| Codex | The lowest percentage left across account quota windows. | Sign in with ChatGPT in the extension, macOS app, or CLI. [Codex setup](https://developers.openai.com/codex/ide/) |
| Claude Code | Whichever has less left, the five-hour or weekly allowance. | Sign in to a Claude subscription in version 2.1.261 or later. [Claude Code setup](https://code.claude.com/docs/en/setup) |
| GitHub Copilot | The share of included premium requests left, falling back to chat or completions when applicable. | Install GitHub Copilot CLI and run `copilot login`. [Copilot CLI setup](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) |
| Gemini CLI | The lowest percentage left across model quotas. Dave plays dead when all reported model quotas run out. | With an existing Gemini Code Assist Standard or Enterprise license, install `@google/gemini-cli` with npm. Set `GOOGLE_CLOUD_PROJECT` to your organization’s Code Assist project ID and sign in to Gemini CLI with your licensed Google account. [Code Assist setup](https://docs.cloud.google.com/gemini/docs/codeassist/set-up-gemini) |

Google ended Gemini CLI’s Code Assist access for individuals, Google AI Pro, and Google AI Ultra on June 18, 2026. New Standard and Enterprise subscriptions closed on October 9, 2026. If you don’t have an existing license, choose another coding agent in Dave. [Consumer account changes](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals) · [Standard and Enterprise subscription dates](https://docs.cloud.google.com/gemini/docs/codeassist/sunset)

Dave checks about once a minute while VS Code has focus. Select **Refresh usage** for a fresh reading. If a check fails, the settings page explains what to do. Dave keeps the selected agent’s last reading and clears it when you switch. He wears a bar only when the agent supplies a percentage. Credits or allowed overages can keep him upright at 0% left.

## House rules

In Extensions, open Dave’s gear menu and choose **Extension Settings → Open settings and demo**. Mute his hiss, park him between reactions, or turn off usage checks entirely. Demos run in the habitat and leave your real quota and issue history alone. Preferences save to User Settings under `possumDen.*`. If an update adds a setting your window hasn’t picked up yet, you can still change it here. Dave applies it immediately and copies it to User Settings when VS Code recognizes it.
