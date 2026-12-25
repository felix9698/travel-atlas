# Travel Atlas @RELEASE@ for Mac · Untested Mac preview

This build hasn’t been run on a Mac yet. **Before connecting your real archive, use a separate Dropbox test folder and check both devices.** We recommend macOS 13.5 or later and Chrome or Edge. The app includes Node.js for both Apple silicon and Intel.

1. On Windows, save a sample entry in a dedicated Dropbox test folder and close the app. Make the entire test folder available offline on both devices and wait for syncing to finish.
2. Wait for the ZIP to finish downloading, open it in Finder and move **Travel Atlas.app** to your Mac’s local Applications folder. Stay online for the first launch. The app bundle is unsigned. **Stop** if you can’t verify the source and hash, or if macOS says the app is damaged or dangerous.
3. Look for a window with the world map and sample trips. Check that the version in **Settings → Sources** (설정 → 출처) matches the Windows version. The app starts in Korean by default. To switch, go to **Settings → General → Language** (설정 → 기본 → 언어) and select **English**. Some features may be limited if the app opens in your default browser. You don’t need API keys. On Mac, keys are forgotten when the server stops.
4. Select **Connect an existing archive folder** (이미 있는 기록 폴더 연결), then **Browse** (폴더 고르기). Cancel the first time. Select **Browse** again and choose the test folder in Finder. Grant access only to the folder you expect. Check the path and entry count before selecting **Open these entries** (이 기록 열기) and **Open** (열기). If it looks empty, stop without creating anything.
5. Save an entry with a photo you’re comfortable sharing. Edit the same entry and **save it a second time**. Check the previous text in the version history and open the current photo. If anything fails, stop. Don’t overwrite or copy entries into another folder.
6. Change the language or glass transparency. Close the window, wait at least 2 minutes and reopen the app. Check the folder, text, photo and settings. Once syncing finishes, disconnect from the internet and check that you can still see the text and photo.
7. Reconnect to the internet and close the app on the Mac. Wait for syncing to finish on both devices, then check the same entry, photo and history on Windows. Your Windows settings should be unchanged. **Only after these checks pass**, make a separate backup and connect your real archive. Never edit the same archive on two devices at once.
8. If a step fails, report the step number, how you received the ZIP, your macOS version, whether the Mac uses Apple silicon or Intel, your browser and the warning text. In Finder, choose **Go → Go to Folder**, enter `~/Library/Logs/TravelAtlas/` and share just the lines in `launcher.log` from that time. If the app was blocked before it started, there may be no log. Omit personal paths, entries, photos and keys.

## First-launch warnings and updates

In Terminal, go to the folder containing the ZIP. Run `shasum -a 256 TravelAtlas-@RELEASE@-macos-test.zip` and compare the result with the SHA-256 you received through a trusted channel. If the only warning is that the developer can’t be verified and both the source and hash check out, try opening the app once, then check **System Settings → Privacy & Security → Open Anyway**. Stop if the button is missing or an organization policy blocks the app. See [Apple’s guide to opening apps safely](https://support.apple.com/102445). Leave security settings and quarantine attributes intact.

If reopening the app immediately has no effect, wait at least 2 minutes after the last window closes. To update, first back up the archive, close all windows and wait. Extract the new version in another local folder and open it there. Keep only the archive folder and any ZIPs you want to transfer in Dropbox.

## If the app still can’t verify its settings

Close all Travel Atlas windows, wait at least 2 minutes and try again. If the message persists, proceed **only if you know where your archive is**. This recovery procedure hasn’t been verified on a Mac. Try it with the test folder first.

1. Close all Travel Atlas windows again and wait at least 2 minutes. In Finder, choose **Go → Go to Folder** and enter `~/Library/Application Support/`. Rename the settings folder `~/Library/Application Support/TravelAtlas` to an unused name such as `TravelAtlas-backup` and keep it. **Leave `~/TravelAtlas` in your home folder and your archive folder untouched.**
2. Reopen the app and select **Connect an existing archive folder** (이미 있는 기록 폴더 연결). If entries open automatically, check the path in **Settings → Data → Archive folder** (설정 → 자료 → 자료 폴더) before editing. Use **Browse** (폴더 고르기) to reconnect the original folder if necessary. Your entries and photos stay in place. You’ll need to set your preferences and enter any keys again.
