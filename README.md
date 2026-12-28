# APEX DRIVE
**PUSH BEYOND LIMITS.**  
A 3D open-world racing prototype built with Three.js.

## Current prototype
- Third-person 3D driving scene with a procedural sports car
- Arcade acceleration, braking, steering and a chase camera
- Keyboard controls (WASD / arrow keys, Space to brake)
- Touch controls for phones and tablets
- Speed HUD, pause menu, reset position and three quality presets
- Procedurally placed low-poly city blocks, trees, hills and road

## Run locally
Because this project uses JavaScript modules, serve the folder over HTTP instead of opening the HTML file directly.

For example, with Python installed:
```bash
python -m http.server 8000
```
Then open http://localhost:8000.

## Publish with GitHub Pages
1. Open **Settings → Pages** in this repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select branch **main** and folder **/(root)**, then Save.
4. Open the published Pages URL after deployment completes.

Three.js and the display font are loaded from CDNs, so the first launch requires an internet connection.

## Roadmap
Vehicle handling and suspension, traffic AI, weather and day/night cycle, car selection and tuning, audio, expanded environments, save data and online play.

## Note
This is an early playable prototype, not a finished open-world racing game. Performance and visual quality depend on the device and browser.
