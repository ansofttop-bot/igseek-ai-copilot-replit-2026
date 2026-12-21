# IGseek: Linux terminal companion

This is a foreground pilot for two read-only actions: available disk space
for the root filesystem and, if you choose a project, tracked Git status.
It is not a remote shell. It cannot run other commands, change project,
contact a Git remote, or keep running after you close the Linux terminal.

1. In IGseek **Devices → This device**, start a Linux terminal pairing. Choose
   disk space only, or include Git status if you intend to select a project.
   Confirm the pairing with the same account to which you want to send results.
2. On that same Linux PC open an interactive terminal and launch from the IGseek
   checkout. Replace the example origin with the one where you paired:

       python3 scripts/igseek-terminal.py --origin https://YOUR-IGSEEK-HOST

   To enable Git status in exactly one project, add its local path:

       python3 scripts/igseek-terminal.py --origin https://YOUR-IGSEEK-HOST --project /path/to/your/project

3. Check the origin shown. Reveal the terminal receiving token in IGseek
   and paste it at the **hidden** prompt, not into the shell command. Do
   not send the token to anyone. Clear your clipboard after pasting if needed.
4. Send a disk space or Git status task from **Devices**. The Linux terminal
   displays the exact command and directory before you type **run**. It
   rechecks the task is still authorized, then shows a local preview. Type
   **send** only if you want that output sent to your paired IGseek account.
   Pressing Enter instead sends only a cancelled status, not the output.

Requires interactive Linux, Python 3.10+ and system Git (for Git status) and
coreutils (for df). No Python dependencies. Normal operation uses HTTPS;
plain HTTP is available only at numeric loopback for local test fixtures.
The terminal keeps its receiving token in memory only, never in arguments,
URLs, logs or files. Ctrl+C stops it. Revoke the paired device in IGseek
when finished; the CLI itself does not revoke a device.

## Optional trusted local session

Default behavior asks before every run and before sharing its result. Add
**--trust-run** to offer local permission for a foreground session of at
most 30 minutes. You must still type the on-screen confirmation on your
Linux PC. The screen lists the exact action(s) and location(s) covered. The
session still verifies a current matching offer before each run. Outputs
remain local pending explicit sharing permission.

If you also add **--trust-share**, the terminal separately asks whether
to automatically share those bounded results with the account paired at
the displayed IGseek origin. Results can include disk information or
tracked filenames. Without separate confirmation, each result still
requires approval. Closing the terminal, pressing Ctrl+C or expiry clears
both permissions. These options do not install a background service.

## Limits

Disk space is always the fixed **df -h -- /**, never a sender-selected path.
Git supports standard local checkouts only. Linked worktrees, split indexes,
alternate object stores, partial clones and unusual formats are outside this
pilot. Git uses a disposable metadata view without checkout config, filters,
or hooks. It does not list untracked files or submodule internals, so results
can differ from ordinary Git. Use only a checkout you selected and trust.
