# Scavenger Hunt Judging

A small ASP.NET Core site for browsing and judging the photo scavenger hunt from any device on the home network.

## Run it

1. One time only: right-click **open-firewall.cmd** and choose **Run as administrator**. It opens TCP port 8080 for *Private* networks.
   Your Wi-Fi/Ethernet connection must be set to **Private** in Windows network settings.
2. Double-click **run.cmd**. The window lists the addresses to open, for example `http://ULYSSES:8080/` or `http://192.168.1.x:8080/`.
3. Leave the window open while you judge. Press Ctrl+C to stop.

Requires the .NET SDK 8 or newer. The app targets .NET 8 and rolls forward to any newer runtime that's installed.

## Settings: `appsettings.json`

| Setting | Meaning |
|---|---|
| `PhotoRoot` | The synced SharePoint folder. Each subfolder is a player. The app never writes there. |
| `DataFile` | Where descriptions, scores and exclusions are saved (default `judging.json` next to the app). |
| `MostPhotosBonus` | Points for the player(s) with the most photos (default 5; ties all get it). |
| `Urls` | Listening address/port (default `http://0.0.0.0:8080`, i.e. all network interfaces). |

## Scoring

**Total = most-photos bonus + the sum of every photo's 1–5 score.**
"Photos" means the files in the player's folder, minus any you mark **Excluded** (e.g. an accidental duplicate).

## Judging a photo

Mouse: click the big ‹ › at the sides of the photo to move, the 1–5 buttons to score (click the lit one again, or ✕, to clear), and **Exclude photo**. Scoring and excluding never move to another photo.

| Key | Action |
|---|---|
| **Enter** (anywhere) | Save and go to the next photo |
| **Tab** / **Shift+Tab** | Cycle: description → score row → Exclude |
| **Tab** in an empty description | Use the description suggested by the file name (e.g. `santa hat.heic`) |
| **1**–**5** | Set the score (stays on this photo) |
| **0**, **Delete** or **Backspace** | Clear the score |
| **←** **→** (**Home**/**End**) in the score row | Move between 1–5 and ✕ |
| **Space** in the score row | Set that score (stays); on Exclude: toggle |
| **Enter** in the score row | Set that score, then next photo |
| **←** **→** with nothing focused | Previous / next photo |
| **PgUp** **PgDn** | Previous / next photo, always |
| **D** | Edit the description |
| **X** | Toggle excluded |
| **Esc** | Leave the box/control; pressed again, back to the gallery |

The description box suggests descriptions already used for other players. Matching ignores upper/lower case and extra spaces: typing `reindeer` where `Reindeer` already exists saves it as `Reindeer`.
**By description** groups those photos side by side, best score first, to pick each description's best photo.
**Leaderboard** has the totals and a CSV export.

## Notes after 2026-12-10 Party Use
This worked fairly well. Need to rethink scoring - most photos has overwhelming advantage as the bonus plus individual photo points effectively benefits the high photo count player's photos twice. Also, group consensus may be reluctant to give low scores. 
Suggest maybe engage an AI function to initially rate photos, possibly even before description is added, using things like composition, "uniqueness" of image, et. al. Scrap the bonus for photo count.

HEIC photos display in Chrome/Edge on Windows and in Safari on iPhone/iPad. Some other browsers can't show them; the tile says so.
