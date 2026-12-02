Plain editable nurse scheduler with 28-day periods, eight fictional nurses, charge assignments, coverage checks, overtime, PTO, swaps and a shared RO board.

## Download and open

- Windows 11 (Intel/AMD): Scheduler-windows-x64.zip. Extract the whole ZIP, then double-click Start-Scheduler.cmd.
- Mac with Apple Silicon (M1 or later): Scheduler-macos-arm64.zip. Extract, then open Start-Scheduler.command.
- Intel Mac: Scheduler-macos-x64.zip. Extract, then open Start-Scheduler.command.

Each download includes its runtime; no separate Node installation is needed. A browser opens at http://localhost:4173. Create your manager password on first launch, then add nurse logins. Keep the server window open. These are portable browser-based apps, not MSI or DMG installers. The launcher is unsigned; your operating system may ask you to approve opening it. Mac downloads target macOS 13.5 or newer.

RO requests are visible to all signed-in nurses on the same local team server. Requests need at least one calendar month's notice; changes within the next 29 days are locked. Schedules and accounts save in the extracted folder's data directory. Preserve that directory when updating; never upload it to a public repository. The downloads contain fictional sample schedules and no existing accounts or private user data.

Offline use works after the first visit on localhost. Other computers on your local network can connect using the server computer's address and their own login while it is running. Plain local HTTP does not encrypt network traffic. GitHub Pages is a separate device-only frontend and does not host the shared server.

ZIP checksums are supplied beside each download. Source code and automated release checks are included in this repository.
