# Travel Atlas @RELEASE@ for Windows

You’ll need 64-bit Windows (x64), Microsoft Edge and .NET Framework 4.x. Node.js is included. There’s no installer and you don’t need administrator rights.

## First launch

**Moving from the older folder version?** If you used `Travel Atlas.cmd` (formerly `여행 기록.cmd`) on this computer, close all Travel Atlas windows and wait at least 2 minutes before opening the new app. An empty first screen doesn’t mean your entries are gone. **Don’t select Create new.** Follow steps 1–3 and select the **`archive` folder** next to the old launcher, or the folder you chose if you moved your archive.

1. Download `TravelAtlas-@RELEASE@-windows-x64.zip` in full. In File Explorer, select **Extract All** and choose a new local folder outside Dropbox. Keep the contents together. Running the app inside the ZIP or extracting only the executable won’t work.
2. Open the **Travel Atlas** folder and double-click **Travel Atlas.exe**. The app opens in Edge. You don’t need API keys to use the world map, write entries or view photos.
3. **Already have entries?** For Dropbox, make the entire archive folder available offline and wait for syncing to finish. Select **Connect an existing archive folder**, then **Browse**. Select the folder itself. Check the entry count and last modified date before choosing **Open these entries** and **Open**. If the folder looks empty, stop and check its location and sync status.
4. **Starting fresh?** Select **Create new** to use the default location, or choose a dedicated empty folder in Dropbox and select **Start empty**. You can move a copy later under **Settings → Data → Archive folder**. Choose an empty folder, then **Copy current entries here** and **Copy and switch**. The original folder stays intact.

When you first open Travel Atlas, it selects the first supported language in your system preferences (Korean, English, Japanese, Simplified Chinese, French or Spanish). If none match, it uses English. It keeps that language until you change it in **Settings → General → Language**. If you’ve used Travel Atlas on this device before, your existing language stays the same.

Run the app locally and sync only the archive folder. Editing on two devices at once can lose changes. Save and close the app on one device, then wait for both devices to finish syncing before you open it on the other. Dropbox syncs deletions too, so keep a separate backup of the entire archive. Your settings and saved keys stay with this Windows account.

## If Windows displays a warning or the app won’t open

The launcher is unsigned, so [Microsoft Defender SmartScreen](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation) may show a reputation warning. Check that the ZIP came from a trusted source. Open PowerShell in the download folder and compare the result of this command with the SHA-256 you received through a trusted channel.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\TravelAtlas-@RELEASE@-windows-x64.zip'
```

Only if both checks pass, select **More info**, check the file name and decide whether to select **Run anyway**. Stop if a threat is detected, your organization blocks the app or the hashes differ. Leave your security settings on. If the problem persists, share the warning text and just the relevant lines from `%LOCALAPPDATA%\TravelAtlas\Logs\launcher.log`. Remove personal paths and trip details first.

## If the app still can’t verify its settings

Close all Travel Atlas windows, wait at least 2 minutes and try again. If you see the same message, continue **only if you know where your archive is**.

1. Close all Travel Atlas windows again and wait at least 2 minutes. Enter `%LOCALAPPDATA%` in File Explorer’s address bar. Rename the settings folder `%LOCALAPPDATA%\TravelAtlas` to an unused name such as `TravelAtlas-backup` and keep it. If Windows says it’s in use, stop. **Leave your archive folder untouched.**
2. Reopen the app and select **Connect an existing archive folder**. If entries open automatically, check the path in **Settings → Data → Archive folder** before editing. Use **Browse** to reconnect the original folder if necessary. Your entries and photos stay in place. You’ll need to set your preferences and enter any saved keys again.

## Updating or going back to an earlier version

Back up your archive, close all windows and wait at least 2 minutes. Extract the new ZIP into a different folder and open the launcher there. Packaged versions used under the same Windows account share the archive location and settings. To go back, close the app, wait again and open the launcher in the earlier folder. Stop editing if that version can’t read the newer data format. Going back to an earlier app version won’t undo changes to your entries.
