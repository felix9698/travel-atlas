# Travel Atlas @RELEASE@ for Mac

You’ll need macOS 13.5 or later on a Mac with Apple silicon or an Intel processor. Both versions of Node.js are included. You don’t need API keys to use the world map, write entries or view photos. On Mac, any keys you enter are kept in memory until the local server stops.

## Open the app

1. Download `TravelAtlas-@RELEASE@-macos.zip` in full. Double-click the ZIP in Finder to extract it.
2. Move **Travel Atlas.app** to the **Applications** folder on your Mac. Keep the app outside Dropbox. Double-click it in Applications. If macOS displays a warning, see the section below before continuing.
3. When you first open Travel Atlas, it selects the first supported language in your system preferences (Korean, English, Japanese, Simplified Chinese, French or Spanish). If none match, it uses English. It keeps that language until you change it in **Settings → General → Language**. If you’ve used Travel Atlas on this device before, your existing language stays the same.

We recommend Chrome or Edge. Travel Atlas tries Chrome first, then Edge. If neither opens the app, it tries your default browser, where some features may be limited. In Safari, the glass blurs the map without bending it. If your browser can’t generate thumbnails, photos may load more slowly and map pins may show dots.

## Choose how to start

- **Connect an existing archive folder** if you already have entries, including ones from Windows. Select **Browse** and choose the archive folder itself in Finder. If macOS asks for access, allow it only for the folder you intended to open. Check the path, entry count and last modified date, then select **Open these entries** and **Open**. If the folder looks empty, stop and check the location and sync status before creating anything.
- **Create new** creates an archive at the location shown, normally `~/TravelAtlas/Archive`. You can change the location later under **Settings → Data → Archive folder**.
- **Explore the sample trips** lets you look around without saving changes.

## Share an archive with Windows using Dropbox

Run the app locally on each device. Sync the archive folder only. Make the entire folder available offline on both devices. **Use one device at a time.** Save your changes, close the app and wait for Dropbox to finish syncing on both devices before opening the other copy. Editing at the same time can lose changes. Dropbox also syncs deletions, so keep a separate backup of the whole archive.

## If macOS shows a warning

Travel Atlas is unsigned. If macOS can’t verify the developer, check the source of the download. In Terminal, go to the folder containing the ZIP and run

```sh
shasum -a 256 TravelAtlas-@RELEASE@-macos.zip
```

Compare the result with the SHA-256 for this ZIP from a trusted source. **Stop** if they differ, you can’t verify the source, macOS says the app is damaged or dangerous, or your organization blocks it.

If the only warning concerns the developer’s identity and you trust the download, after trying to open the app go to **System Settings → Privacy & Security → Open Anyway**. Confirm the app name before selecting **Open**. If the button is missing, stop. Leave security settings and quarantine attributes intact. See [Apple’s guide to opening apps safely](https://support.apple.com/102445).

## Update Travel Atlas

Save your changes, close all Travel Atlas windows and wait at least 2 minutes. Back up the archive. Extract the new ZIP, replace **Travel Atlas.app** in Applications and open it. Under the same Mac account, the new version uses your existing settings and archive location. Check the folder before editing.

## If the app can’t verify its settings

Close all Travel Atlas windows, wait at least 2 minutes and try again. If the message persists, **continue only if you know where your archive is and have backed it up**.

1. Close all Travel Atlas windows again and wait at least 2 minutes. In Finder, choose **Go → Go to Folder** and enter `~/Library/Application Support/`. Rename the settings folder `TravelAtlas` there to an unused name such as `TravelAtlas-backup` and keep it. **Leave `~/TravelAtlas` and your archive folder untouched.**
2. Reopen the app and choose **Connect an existing archive folder**. If entries open automatically, check the path in **Settings → Data → Archive folder** and reconnect the original folder if necessary. Set your preferences again and reenter any keys you need.

To check the startup log, use **Go → Go to Folder** in Finder to open `~/Library/Logs/TravelAtlas/` and look for `launcher.log`. There may be no log if macOS blocked the app before it started.
