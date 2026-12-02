# Screenshots for the tour

`/tour` shows every screen in VUEMesh. Each one's picture is `public/media/screens/<name>.webp`:
drop a file in with the right name and it appears (until then the page shows a labelled frame).
The frame takes the picture's own shape, so a wider window or a sideways phone fits too: a tall
picture sits in a phone's frame on the `phone` screens (camera is a phone held sideways, `held`).
Nothing else to change. Shrink them first: about 1600 wide for computer screens, about 660 wide
for portrait phones.

## For all of them

- **A real show.** Real phones and webcams, three or four of them, pointed at something worth
  looking at (people, a stage, a table set for a podcast). Not the test setup's fake cameras.
- **Dark theme**, everywhere, so they read as one set.
- **Computer screens: one window size, 1600 × 1000** (Chrome: DevTools, device toolbar,
  "Responsive", 1600 × 1000, then "Capture screenshot"). Phone screens: the phone's own
  screenshot, portrait.
- **WebP**, about 80% quality (`cwebp -q 80 in.png -o studio.webp`, or Squoosh). Aim for under
  300 KB each.
- **No real names** on camera tiles: name the devices ("Phone 1", "Tablet", "Desk cam").
- **Nothing private** in the picture: no host key in the address bar, no real people who haven't
  agreed to it, no notifications.

## The shot list

| File | Screen | Size | What it should show |
| --- | --- | --- | --- |
| `studio.webp` | The studio | 1600 × 1000 | Four cameras in, one on air (red), one in preview (green), the switcher open with the T-bar, the audio mixer dock along the bottom with meters moving, the Break and Black tiles above the cameras. |
| `key.webp` | Green screen and wall markers | 1600 × 1000 | For now, the marker page (`/markers`, dark theme) with a wall laid out. Better, from a real show: Camera control with KEY open on a camera aimed at a green screen with wall markers, someone in front, a background pinned to the wall, the markers outlined and the wall's edge green (WALL FOUND). |
| `beacon.webp` | The beacon | 1600 × 1000 | Full screen on a TV or laptop: the code, the show's name, the clock, "3 phones in". A photo of it on a real screen in a real room works even better. |
| `kiosk.webp` | The kiosk | 1600 × 1000 | A kiosk show running: the program on air beside the join code, a couple of phones joined. |
| `camera.webp` | The camera | phone, sideways | The camera on a phone, on air (tally lit), the zoom rail and lens buttons showing, "Synced". |
| `mic.webp` | The microphone | phone, portrait | A phone in microphone mode with its level meter moving. Bonus: a USB mic plugged into it, as a photo. |
| `mixer.webp` | The audio mixer | 1600 × 1000 | The audio console window: several strips with EQ curves, one stereo source showing two meters, the spectrum and stereo scope on the right. |
| `ccu.webp` | Camera control | 1600 × 1000 | Three or four cameras side by side, each with histogram and waveform, one on air. |
| `monitor.webp` | The monitor | 1600 × 1000 | The phones table with bitrates and batteries, Transfers showing a camera coming in and a TV going out, the event log. |
| `remote.webp` | The remote | phone, portrait | The phone remote mid-show: camera buttons, one on air, Break / Fade / Record. |
| `tv.webp` | TV screens | 1600 × 1000 | `/tv` showing the live program full screen, with its label. A photo of a real TV showing it is even better. |
| `media.webp` | My media | phone, portrait | My media with a few recordings listed, their pictures showing. |
| `share.webp` | Share a screen | 1600 × 1000 | `/share` while sharing a presenter's slides, on air (red), with its card saying it's in the studio. |
| `call.webp` | Calls | 1600 × 1000 | A call of three people, each picture large, the controls along the bottom. |
| `golive.webp` | Go live | 1600 × 1000 | The studio with Stream out open: a service picked, the key hidden, Go live. |
| `edit.webp` | Edit | 1600 × 1000 | The Edit page after a show: the live cut on the timeline, angle by angle, Angles listing every phone, the Program monitor showing. |

## When they're in

All fifteen are in. Eleven were taken from a real show in October 2026. Three were retaken in November 2026 for the new look (0.91): `remote.webp`, `media.webp` and `mic.webp` are the pages as they are now, rendered at the same phone size, with their camera and clip pictures cropped from the October screenshots of that real show. Retake them on a real phone at the next show. The tour is linked from the home page's
"How it works" and from the Work with VUEMesh page.

**November 2026 (0.97.0): the new look, and the screens that weren't in the tour.** `studio`, `kiosk` and `tv` were retaken (the studio's new bar and switcher, a kiosk with a show running, the restyled TV page), and `share`, `call`, `golive` and `edit` were added. They're the real pages, run with the dev server and Playwright at 1600 × 1000, dark, with the phones' cameras and microphones fed from the home page's films (`public/media/wedding.mp4`, `concert.mp4`, `arena.mp4`: AI-made, so nobody real is pictured). Two things are tidied for the picture, to show what a real show looks like: the amber NO SYNC tag is hidden (test cameras can't see a QR Beacon to sync with), and the kiosk's dev address reads vuemesh.com. The shared screen is a drawn slide. The rest (`beacon`, `camera`, `mic`, `mixer`, `ccu`, `monitor`, `remote`, `media`) are still the October show's, or November's page renders, and still match the pages.

To take them again: make each camera feed with ffmpeg (`ffmpeg -ss 7 -t 11 -i public/media/wedding.mp4 -vf scale=1280:720,fps=20 -q:v 4 -an cam1.mjpeg`, and a `.wav` of its sound), launch one Chromium per phone with `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=cam1.mjpeg --use-file-for-fake-audio-capture=cam1.wav`, and drive the studio, phones and pages as the end-to-end tests do (`test/e2e_display.py` for a TV, `test/e2e_kiosk.py` for a kiosk, `test/e2e_sharequality.py` for Share, `test/e2e_call.py` for a call, `test/e2e_editpage.py` for Edit). Save as WebP at 80% quality.

