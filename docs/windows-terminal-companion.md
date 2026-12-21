# IGseek Windows connector preview

The Windows x64 console receiver handles **one** typed action: read available
and total space on the Windows system volume. It uses standard Win32 disk
APIs and does not run commands, inspect files, install a service, or remain
active after its console closes. The browser pairing must use a server
version that supports **Windows (free space only)**.

1. In IGseek **Devices → This device**, select **Windows (free space only)**.
   Confirm the one-time pairing code from your IGseek account.
2. On the Windows PC, open PowerShell in the folder containing the EXE:

       .\IGseek-Connector-Windows-x64.exe --origin https://YOUR-IGSEEK-HOST

   Use the same HTTPS origin at which you paired. This preview EXE is unsigned.
3. At the hidden prompt, paste the terminal token shown after pairing. Do not
   put it in arguments, a message, or a file. Clear the clipboard if needed.
4. Send a disk-space task in IGseek. At the Windows console type **run** to
   perform that one read. Review the two numbers and type **send** to share
   them with your paired IGseek account. Enter declines; it sends a status,
   not the readings. Ctrl+C stops the foreground session. Revoke the device
   in IGseek when you are finished.

The Windows pairing never accepts a shell command, drive path, Git task,
or browser/file task. No token, permission, or previous output is stored
on disk by the receiver. There is no unattended or trusted mode on Windows.

## Build and verification

With Go 1.26 or newer, from the checkout root on Linux:

    cd scripts/windows-connector
    GO111MODULE=off GOPROXY=off CGO_ENABLED=0 go test -v .
    GO111MODULE=off GOPROXY=off CGO_ENABLED=0 GOOS=windows GOARCH=amd64 \
      go build -trimpath -ldflags '-s -w' -o IGseek-Connector-Windows-x64.exe .

The protocol fixtures use only a disposable loopback HTTP server and a synthetic
disk reader. They are not a substitute for testing the Win32 calls on Windows.
The connector server also accepts numeric HTTP loopback here only for tests.
