# Command companion

Open **Settings → Ontology → Setup → /exec**.
After acknowledging command-execution access, open the installer in the detected OS's terminal or copy its command.
It installs its own dependencies and a loopback-only per-user service: launchd on macOS, Task Scheduler on Windows,
or [systemd --user](https://www.freedesktop.org/software/systemd/man/latest/systemctl.html) on Linux.
No administrator access or endpoint/token entry is needed.

The service starts at login and restarts if it exits.
It does not depend on SiYuan or a terminal staying open.
Stop it and remove login startup:
- macOS/Linux: `~/.local/bin/siyuan-cli service stop`
- Windows (PowerShell): `& "$HOME\.local\bin\siyuan-cli.cmd" service stop`
Run the Setup installer again to enable it.

Keep `/exec` on loopback or behind trusted access controls. It can run machine commands as your user.
