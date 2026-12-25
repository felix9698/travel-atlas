# Travel Atlas @RELEASE@ for Mac · Untested Mac preview

**Keep your real archive disconnected for now.** Follow the eight steps in `Mac First Run.md`, included in the ZIP and available beside it.

1. On Windows, create a separate Dropbox test folder and save one entry. Make the folder available offline on both devices and wait for syncing to finish.
2. Move **Travel Atlas.app** to your local Applications folder and open it while online. We recommend macOS 13.5 or later and Chrome or Edge. Stop if you can’t verify the source and hash or see a warning that the app is damaged or dangerous.
3. The app starts in Korean by default. Choose **Settings → General → Language** (설정 → 기본 → 언어) and select **English**. Choose **Connect an existing archive folder** (이미 있는 기록 폴더 연결), then **Browse** (폴더 고르기). Select only the test folder, check the entry count and choose **Open these entries** (이 기록 열기), then **Open** (열기). Save a photo and text, edit that entry, save again and check the earlier version in the history.
4. Close the window, wait at least 2 minutes and reopen the app. Check the photo and text again. After syncing, confirm the same result on Windows. Don’t edit on both devices at once.

If the app still can’t verify its settings after you reopen it, close all Travel Atlas windows and wait at least 2 minutes. Only if you know where the test folder is, rename `~/Library/Application Support/TravelAtlas` and keep it. Reopen the app and reconnect the test folder. **Leave the archive folder untouched.** See `Mac First Run.md` for details.

If something goes wrong, stop and report the macOS version, Mac model, browser and warning text. If `~/Library/Logs/TravelAtlas/launcher.log` exists, share only the relevant lines. Omit personal paths, photos and keys.
