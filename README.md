# Blockwild

An original voxel sandbox game: explore an endless world, gather blocks, craft tools, build, and
survive the night. Meet the Wayfolk, who live in small camps and trade with you.

**Designed by Dad · Built for Samuel Efunnuga**

## Download for Android

**[Download Blockwild.apk](https://github.com/efunnuga-bamidele/blockwild/releases/latest/download/Blockwild.apk)** (about 5 MB, always the newest version)

To install:
1. Open the link on your Android phone and download the file.
2. Tap the downloaded file. If Android asks, allow installing apps from your browser or file manager.
3. Android may warn that the app is from an unknown developer, because it isn't from the Play Store.
   Tap **Install anyway**.

New versions install over the old one and keep your saved worlds.

All versions: [Releases](https://github.com/efunnuga-bamidele/blockwild/releases)

## How to play on a phone

| Control | What it does |
|---|---|
| Left thumb stick | Move (push all the way up to sprint) |
| Drag on the screen | Look around |
| Hold your finger on a block | Break it (or eat, if you're holding food) |
| Tap | Place a block · use a table or furnace · talk to the Wayfolk · attack |
| ▲ / ▼ | Jump (double-tap to fly in Creative) / sneak |
| ▦ · ⇣ · ❚❚ | Inventory · drop item · pause |
| Back button | Close a window · pause |

On a computer: WASD to move, mouse to look, left click to break, right click to place, E for the
inventory, Esc to pause.

## For developers

```bash
npm install
npm run dev      # play in the browser at http://localhost:5173
npm test         # unit tests
npm run build    # production web build in dist/
```

Every push to `main` builds the Android APK with GitHub Actions (`.github/workflows/android.yml`)
and publishes it as the latest release. Builds are signed with a permanent key stored in the
repository's secrets.

Everything in the game (textures, creatures, music, sounds) is made by code as it runs; there are no
image or audio files. Built with Three.js, simplex-noise, Vite, TypeScript and Capacitor. Font:
Pixelify Sans (SIL Open Font License 1.1).
