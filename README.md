# AR and VR sample projects

Three working samples that run in the browser, in English and Hindi, with no app to install.

**Open them:** https://rishi-g.github.io/ar-vr-samples/

| Sample | What it shows | Devices |
| --- | --- | --- |
| [Heritage guide in AR](https://rishi-g.github.io/ar-vr-samples/heritage-ar/) | Place a pavilion in your room, pull its parts apart, hear about each one | Android (Chrome), iPhone (Quick Look), AR headset, computer |
| [Fire safety trainer in VR](https://rishi-g.github.io/ar-vr-samples/safety-vr/) | A four-step electrical fire drill with a timed result | VR headset, computer, phone |
| [Smart city twin](https://rishi-g.github.io/ar-vr-samples/city-twin/) | Parking, air, water and power layers across a day | Android (Chrome), AR and VR headsets, computer |

These are samples built for demonstration, not client work. The pavilion, the city and all data are invented. The fire drill does not replace certified safety training.

## How it is built

- [Three.js](https://threejs.org) and the WebXR Device API, written as plain JavaScript modules with no build step.
- All 3D models are made in code, so there are no licensed assets.
- The library and fonts are stored in `vendor/`, so the samples also work on a closed network.
- `assets/common.js` holds the shared parts: stage, input, AR placement, VR sessions and text panels. `assets/lang.js` handles the two languages.

## Run it locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. AR and VR need HTTPS on any other address.

## Third-party licences

Three.js is under the MIT licence. Bricolage Grotesque, Public Sans and Mukta are under the SIL Open Font License. Licence files are in `vendor/`.
