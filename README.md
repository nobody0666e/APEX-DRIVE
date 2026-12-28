# APEX DRIVE
**PUSH BEYOND LIMITS.**  
A 3D open-world racing prototype built with Three.js.

## Current prototype
- Third-person 3D driving scene with a procedural sports car
- Improved arcade vehicle dynamics with engine force, braking, aerodynamic drag and rolling resistance
- Approximate tire grip, lateral inertia, steering response, body roll and controlled sliding
- Handbrake drift mode with reduced rear grip and stronger lateral slip (Shift / mobile DRIFT button)
- Four-wheel raycast suspension with spring-damper response and independent wheel travel

- Raised road strips at regular intervals to visibly test suspension travel and chassis response
- Simple road-hazard cones with lightweight proximity collision, speed reduction and lateral impulse
- Four-wheel suspension is now called during the live vehicle update loop
- Chassis pitch under acceleration/braking and vertical body response
- Chase camera that follows the car's heading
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

## Browser playtest deployment
A Cloudflare Pages project has been created and the first browser build has been uploaded directly. The stable project URL is https://apex-drive-38x.pages.dev. The current snapshot is live, but automatic Git-triggered deployments have not yet been verified; after code changes, publish a fresh Pages deployment until the Git integration is confirmed.

A GitHub Actions Pages workflow is also included as an optional alternative, but the Cloudflare Pages project is the primary browser preview target.

Three.js and the display font are loaded from CDNs, so the first launch requires an internet connection.

## Roadmap
More detailed tire friction and collision response, improved terrain geometry, traffic AI, weather and day/night cycle, car selection and tuning, audio, expanded environments, save data and online play.

## Note
This is an early playable prototype, not a finished open-world racing game. Performance and visual quality depend on the device and browser.

- Smart lightweight NPC traffic with varied speeds, safe following distance, braking, lane changes, indicators and brake lights
- Basic player-to-traffic collision response
- Landscape-first mobile layout with a portrait rotation screen and best-effort browser orientation lock

## Recent updates
- Fixed escaped newline characters that could break JavaScript and HTML parsing.
- Added exterior sports-car details: front grille, aero splitter, side skirts, rear spoiler supports, headlamps and tail lamps.
- Added five-spoke alloy wheel detailing using lightweight procedural meshes.
- Preserved the landscape-first mobile layout and portrait rotation overlay.

## Road surface update

- Procedural asphalt grain texture generated locally at startup, with repeating UVs and a high-roughness road material
- Three dashed lane-divider lines combined into one lightweight geometry to reduce draw calls on mobile


## Day and night cycle

- A continuous four-minute simulated day/night loop with sunrise, sunset and night lighting
- Sky background and distance fog smoothly transition through daylight, twilight and darkness
- Hemisphere and directional lighting adjust over time, with reduced night exposure
- Vehicle spot headlights fade on at night and the headlamp and tail-lamp materials brighten
- Lighting updates are throttled to ten updates per second to keep the mobile render loop lighter
- Fixed the missing road line material declaration that could stop world construction


## Dynamic weather

- An automatic 180-second weather cycle gradually transitions from clear conditions into rain and back
- Lightweight rain streaks use a single dynamic line-segment draw call with a capped particle count
- Rain intensity gradually changes asphalt roughness and metalness to create a wet-road appearance
- Procedural puddle patches fade in as rain builds
- Distance fog thickens during rain to reduce visibility and add atmosphere
- Weather simulation updates at up to 20 times per second rather than every render frame
- Rain visuals are intentionally lightweight; this prototype does not yet implement physical tire aquaplaning, wiper animation, or true planar reflections


## Wet-road handling update

- Rain intensity now reduces the approximate tire-grip limit, making steering and cornering less stable on wet asphalt.

- Braking force is slightly reduced as rain builds, so stopping distances become longer in wet conditions.

- Lightweight wheel-spray particles appear behind the car during rainy driving, using one point-cloud draw call.

- The handling changes are arcade-style approximations, not a validated tire or fluid simulation.



## Night city lighting

- Building windows now use one instanced mesh and gradually glow as the day/night cycle reaches darkness.
- Roadside street-lamp poles, arms and bulbs are instanced to limit draw calls.
- Street-lamp bulbs and building windows fade up at night and fade down during daylight.
- These are emissive visual fixtures; localized street-light illumination and wet-road light reflections are not yet simulated.


## Neon city accents and wet-road glow

- Added instanced cyan and magenta neon facade panels that fade in with the night cycle.
- Added instanced colored streaks on the road that become visible only when both night and rain intensity are present.
- The road streaks are a lightweight artistic approximation, not physically accurate reflections or screen-space reflections.
- Neon panels use instancing to limit additional draw calls.


## Cockpit and camera update

- Added a lightweight cockpit interior with dashboard, steering wheel, two seats, center console and rear-view mirror.
- Added illuminated instrument dials with speed-responsive needles and a small dashboard display.
- Added a cockpit camera mode alongside the existing chase camera.
- Switch camera modes with the VIEW button or the V key; the mobile interface keeps the control in the top bar.
- Cockpit geometry uses simple procedural meshes and is an early visual prototype, not a detailed vehicle interior.


## Garage and driving setups

- Added an in-game GARAGE overlay that pauses driving while selecting a setup.
- Added three vehicle tuning presets: Street, Sport and Track.
- Each preset changes the body paint, top-speed limit, acceleration and approximate grip.
- Garage controls are responsive and remain usable in the landscape mobile layout.
- The presets currently tune the same APEX GT prototype chassis; distinct vehicle body meshes and persistent save data are not included yet.


## Vehicle selection update

- Replaced the single painted body with three selectable procedural body silhouettes: APEX GT coupe, VORTEX RS sports coupe and TITAN XR performance SUV.
- Each vehicle has its own body proportions, cabin profile and exterior accents while sharing the existing cockpit, wheel rig and suspension system.
- Garage selection now switches the visible 3D body and applies its corresponding paint and arcade handling profile.
- These are original low-poly prototype meshes, not scanned or production-grade vehicle models.


## Interactive 3D garage preview

- Added a dedicated lightweight Three.js preview renderer that displays the currently selected vehicle in the garage.
- Drag horizontally with a mouse or finger to rotate the vehicle and inspect its silhouette.
- Vehicle selection updates the preview model and retains the matching paint and body variant.
- The preview renders only when the garage is opened or interacted with, rather than adding a permanent render loop to normal driving.
- The preview uses a separate low-cost renderer and simplified lighting; performance should still be checked on target phones.


## Vehicle performance tuning

- Added three upgradeable systems in the garage: engine/turbo, performance tyres and sport brakes.
- Each system has four states (Level 0 through Level 3) and can be cycled with its upgrade button; pressing at Level 3 resets that part to Level 0.
- Engine levels increase the arcade acceleration and top-speed cap.
- Tyre levels increase the handling grip limit.
- Brake levels increase the service-braking force, with wet-weather braking still applied.
- The garage displays live top-speed, grip and brake-force values after each change.
- Tuning is session-only for now; no currency, save file or permanent progression system is implemented yet.


## Live visual customization

- Added five body-paint swatches with immediate material updates on the vehicle and garage preview.
- Added three alloy-wheel finish colors that update the shared wheel material.
- Added a functional spoiler on/off toggle using a lightweight procedural rear wing.
- Visual changes remain active while switching vehicle presets during the current session.
- These cosmetic settings are session-only; persistent garage saves and deeper body-kit geometry are future work.


## Procedural body-kit customization

- Added three live body-kit presets: Street (factory look), Track Aero (front splitter, canards and rear diffuser), and Widebody (fender extensions, wider side aero and front lip).
- Kit geometry is procedural and low-poly, built from lightweight meshes and switched on the existing vehicle root.
- The selected kit is mirrored in the existing garage preview clone and remains active when switching vehicle presets during the session.
- This is a visual prototype; the added aero parts do not yet change aerodynamic handling or collision dimensions.


## Live ride-height preview

- Added independent front and rear visual ride-height controls in 5 mm steps, bounded to -80 mm through +80 mm.
- The body/chassis visual group moves and pitches relative to the wheel pivots, keeping the tires visually planted while previewing rake and stance.
- The garage clone receives the same front/rear setup immediately; a reset control restores the factory visual height.
- Front/rear ride height currently adjusts the visual chassis stance only; wheel travel and collision geometry remain unchanged.
- Spring-rate and damper sliders change the live raycast suspension force calculation. Spring rate is adjustable from 30 to 90 and damping from 4.0 to 16.0; both reset with the ride-height reset button.
- Settings remain session-only.

## Browser playtest build

- The root index.html is the browser build and runs the same Three.js game code used by the mobile web view.
- A GitHub Actions workflow is included at `.github/workflows/pages.yml` to publish the root folder to GitHub Pages.
- The primary live browser preview is hosted on Cloudflare Pages at https://apex-drive-38x.pages.dev; GitHub Actions Pages remains an optional fallback.
- Use a modern browser with WebGL enabled; serve over HTTPS or localhost because the game loads Three.js as an ES module.
- Desktop controls: WASD or arrow keys to drive, Space to brake, Shift to drift, V to switch camera and Escape to pause.
- Touch controls are included for phones and tablets. The game is landscape-first; rotate a phone to landscape before testing.


For a focused browser and mobile test checklist, see `PLAYTEST.md`.
