# Stone Paper Scissors — Real-Time Online Multiplayer Arena

A polished, static **Player vs Player** online multiplayer **Stone Paper Scissors** game built with plain **HTML5**, **CSS3**, **Vanilla JavaScript**, **Firebase Anonymous Authentication**, and **Firebase Realtime Database**.

Two players can connect from completely different devices (laptop, phone, tablet), match via **Quick Match** or a **6-character private room code**, pick blind simultaneously, watch synchronized reveals, track career stats, and play rematches.

---

## Project Structure

```text
stone-paper-scisors/
├── index.html           # Semantic HTML5 shell, screens, and native <dialog> modals
├── style.css            # Responsive dark arcade UI, glassmorphism, animations
├── script.js            # Auth, presence, matchmaking, rooms, sync gameplay, SFX, confetti
├── firebase-config.js   # Your Firebase Web App config + readiness guard
├── database.rules.json  # Firebase Realtime Database security & integrity rules
└── README.md            # Setup, architecture, deployment, and testing guide
```

> **Note:** No frontend frameworks, no Node.js/Express server, and no CSS libraries are used. The entire frontend deploys as a pure static site.

---

## Architecture Overview

### Real-Time Data Schema (Firebase Realtime Database)

```json
{
  "players": {
    "<uid>": {
      "name": "Suraj",
      "avatar": "⚡",
      "lastSeen": 1734968000000,
      "stats": {
        "matchesPlayed": 4,
        "wins": 3,
        "losses": 1,
        "draws": 0,
        "currentStreak": 2,
        "bestStreak": 2,
        "roundsWon": 11,
        "roundsLost": 6,
        "moves": { "stone": 7, "paper": 5, "scissors": 5 }
      },
      "recordedMatches": {
        "AB7K9Q_1": true
      }
    }
  },
  "matchmakingQueue": {
    "<uid>": {
      "uid": "<uid>",
      "name": "Suraj",
      "avatar": "⚡",
      "bestOf": 5,
      "online": true,
      "createdAt": 1734968000000,
      "updatedAt": 1734968000000,
      "matchedRoomCode": "AB7K9Q",
      "matchedBy": "<opponentUid>"
    }
  },
  "rooms": {
    "AB7K9Q": {
      "meta": {
        "code": "AB7K9Q",
        "hostUid": "<p1Uid>",
        "isQuickMatch": false,
        "expectedOpponent": null,
        "bestOf": 5,
        "targetWins": 3,
        "status": "waiting | playing | finished | abandoned",
        "createdAt": 1734968000000,
        "updatedAt": 1734968000000,
        "expiresAt": 1734975200000
      },
      "slots": {
        "p1": "<p1Uid>",
        "p2": "<p2Uid>"
      },
      "players": {
        "<uid>": {
          "uid": "<uid>",
          "slot": "p1 | p2",
          "name": "Suraj",
          "avatar": "⚡",
          "online": true,
          "status": "online | reconnecting | disconnected | left",
          "ready": true,
          "left": false,
          "lastSeen": 1734968000000
        }
      },
      "state": {
        "matchNumber": 1,
        "currentRound": 1,
        "phase": "lobby | selecting | result | finished",
        "matchWinnerSlot": null,
        "resultAt": null,
        "updatedAt": 1734968000000
      },
      "rounds": {
        "1_1": {
          "committed": {
            "<uid>": { "locked": true, "lockedAt": 1734968001000 }
          },
          "moves": {
            "<uid>": "stone | paper | scissors"
          }
        }
      },
      "history": {
        "1": {
          "1": {
            "matchNumber": 1,
            "round": 1,
            "p1Move": "stone",
            "p2Move": "scissors",
            "winnerSlot": "p1",
            "resolvedBy": "<uid>",
            "resolvedAt": 1734968002000
          }
        }
      },
      "nextRoundReady": {
        "1_1": { "<uid>": true }
      },
      "rematchVotes": {
        "1": { "<uid>": true }
      }
    }
  }
}
```

### Key Synchronization Guarantees

1. **Blind Simultaneous Moves**: Submitting a choice atomically writes both `rounds/{key}/committed/{uid}` and `rounds/{key}/moves/{uid}`. Security rules block reading the opponent's `moves/{opponentUid}` until **both** players' `committed` nodes exist.
2. **Zero Double-Scored Rounds**: Round results are written once into `history/{matchNumber}/{round}` using a Firebase transaction (`!data.exists()`). The scoreboard is always derived directly from `history` rather than incremented counters.
3. **Race-Free Room Joining & Matchmaking**: Transactions claim room slot `p2` and matchmaking queue opponents so two players clicking simultaneously can never overwrite each other.
4. **Presence & Refresh Recovery**: `.info/connected` and `onDisconnect()` keep `Online`, `Reconnecting…`, and `Disconnected` statuses live. Active room code is mirrored in `?room=XXXXXX` and `sessionStorage` so refreshing restores the exact match state via Firebase Anonymous Auth. Disconnected players cannot submit moves.
5. **No Fake State / No localStorage Sync**: `localStorage` stores only local UI preferences (preferred display name, avatar, mute toggle, match format). All multiplayer state lives exclusively in Firebase RTDB.

---

## Step-by-Step Firebase Setup

### 1. Create a Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Click **Add project** and give it a name (e.g., `sps-arena`).
3. Google Analytics is optional — finish creating the project.

### 2. Enable Anonymous Authentication
1. In the left sidebar, open **Build → Authentication**.
2. Click **Get started**.
3. Open the **Sign-in method** tab.
4. Select **Anonymous**, toggle **Enable**, and click **Save**.

### 3. Create a Realtime Database
1. In the left sidebar, open **Build → Realtime Database**.
2. Click **Create Database**.
3. Pick the database region closest to your players.
4. Start in **locked mode** (we will publish proper rules in Step 5).
5. Copy your database URL (e.g. `https://sps-arena-default-rtdb.firebaseio.com`).

### 4. Configure `firebase-config.js`
1. Click the gear icon (**Project settings**) → **General**.
2. Under **Your apps**, click the **Web (`</>`)** icon.
3. Register the app (Hosting not required) and copy the `firebaseConfig` object.
4. Open `firebase-config.js` and replace all `YOUR_...` placeholder strings with your real values:

```js
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSy...",
  authDomain: "sps-arena.firebaseapp.com",
  databaseURL: "https://sps-arena-default-rtdb.firebaseio.com",
  projectId: "sps-arena",
  storageBucket: "sps-arena.firebasestorage.app",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};
```

> **Security note on Web API keys:** Firebase Web SDK config values identify your project and are meant to be shipped in client-side code. Never commit Firebase Admin SDK private keys or service account JSON files. Real access control is enforced by Anonymous Auth + `database.rules.json`.

### 5. Publish Database Security Rules
1. Open **Build → Realtime Database → Rules**.
2. Replace the editor contents with the contents of [`database.rules.json`](./database.rules.json).
3. Click **Publish**.

*(Optional via Firebase CLI: `firebase deploy --only database`)*

---

## Running Locally

Serve the folder over HTTP (recommended so clipboard API, Web Share API behavior, and URL invite links work properly):

**Option A — VS Code Live Server**
- Right-click `index.html` → **Open with Live Server**.

**Option B — Python**
```bash
cd "C:\Users\Suraj Kumar\OneDrive\Desktop\stone-paper-scisors"
python -m http.server 5500
```
Open `http://localhost:5500`.

**Option C — Node `serve`**
```bash
npx serve "C:\Users\Suraj Kumar\OneDrive\Desktop\stone-paper-scisors"
```

> To test two independent players in the same browser, use **one normal window** and **one Incognito / Private window** (separate Anonymous Auth UIDs!).

---

## Deploying Online (Static Hosting)

### Option 1: Vercel
1. Push the `stone-paper-scisors` folder to a GitHub repository.
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import the repo.
3. Framework Preset: **Other** (no build command, output directory `.`).
4. Deploy. Add your Vercel domain under **Firebase Console → Authentication → Settings → Authorized domains** if prompted.

### Option 2: Netlify
1. Go to [app.netlify.com](https://app.netlify.com).
2. Drag and drop the `stone-paper-scisors` folder onto **Sites → Deploy manually** (or connect your Git repo with no build command and publish directory `.`).
3. Share the generated HTTPS URL with your friend!

### Option 3: GitHub Pages
1. Push the folder files to a GitHub repository.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch** → `main` → `/ (root)`.
4. Save and open the published `https://<username>.github.io/<repo>/` URL.

*(HTTPS on Vercel, Netlify, or GitHub Pages automatically enables native clipboard copy and mobile Web Share sheets.)*

---

## Security Limitations & Cloud Functions Upgrade Path

For a casual game running purely on static hosting + Firebase RTDB:

**What IS protected:**
- Only authenticated players can read/write.
- Players cannot read each other's move in RTDB until **both** players lock in.
- Players cannot overwrite their choice after locking, impersonate another UID, write arbitrary room codes, or join a full/reserved room.
- Players can only edit their own profile, ready state, next-round signal, and rematch vote.
- Round history entries are write-once via transactions (`!data.exists()`), eliminating duplicate score increments.

**Remaining trust limitations (client-side resolution):**
- Because there is no custom backend server, a **determined attacker modifying their own browser JavaScript** could:
  - Write a fabricated winner/move summary into `history/{matchNumber}/{round}` when winning the first transaction after both commits.
  - Increment their own `players/{uid}/stats` counters.
  - Toggle `state/phase` or `meta/status` for a room they belong to.

**Recommended upgrade for competitive / cheat-proof play:**
Move round resolution, match completion, and stats updates into a **Firebase Cloud Function** (`onValueCreated` on `rooms/{code}/rounds/{roundKey}/committed/{uid}`):
1. Set `.write: false` on `history`, `state`, and `players/{uid}/stats` for clients.
2. When the second player commits, the Cloud Function reads both moves using the Admin SDK, computes the true winner, updates `history`, advances `state`, and increments both players' career stats server-side.
3. Also schedule a periodic cleanup function to prune expired rooms and stale matchmaking queue entries.

---

## Testing Checklist

Run through all 15 scenarios after pasting your Firebase config:

- [ ] **Create Room**: Player 1 clicks *Create Private Room*, sees a 6-character code, copies it, and tests *Share Invite*.
- [ ] **Join Room**: Player 2 (second device or Incognito) enters the code and joins as Player 2.
- [ ] **Invalid Room Code**: Entering `ZZZZZZ` or `< 6` chars displays a clear error.
- [ ] **Full Room**: Opening a third browser tab/device and attempting to join an occupied room shows *"Room is already full (2/2 players)"*.
- [ ] **Simultaneous Selection**: Both players click choices at the same moment; both lock in without overwriting each other.
- [ ] **Different Selections**: Stone vs Scissors, Paper vs Stone, Scissors vs Paper all calculate the correct winner on both screens.
- [ ] **Same Selection**: Identical picks result in a Draw with no points added.
- [ ] **Score Synchronization**: Both screens update scores and round-win pips simultaneously.
- [ ] **Best-of-5 Match Completion**: First to 3 wins triggers the Victory/Defeat screen + confetti; 5 rounds without reaching 3 handles win by lead or Match Tie properly.
- [ ] **Rematch**: Clicking *Play Again / Rematch* waits until the opponent agrees, then cleanly resets scores & rounds to Match #2 while keeping career stats.
- [ ] **Browser Refresh**: Refreshing either player's tab mid-match automatically reconnects to the exact room, round, and score.
- [ ] **Disconnect & Reconnect**: Toggling Wi-Fi/airplane mode (or DevTools Offline) shows *Reconnecting…* locally, *Disconnected* to the opponent, pauses move submission, and recovers smoothly when back online.
- [ ] **Leave Game**: Clicking *Leave Game* asks confirmation, returns cleanly to Landing, and notifies the opponent.
- [ ] **Multiple Simultaneous Rooms**: Two separate pairs of players can run independent matches concurrently with no cross-talk.
- [ ] **Cross-Device Play**: Create on laptop, open deployed HTTPS URL on phone, join via invite link/code, and finish a full match.
