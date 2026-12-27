# Radio stations and their audio files

All radio sound comes from your own files in `public/assets/models/audio/`. Nothing is made up by the game.

| # | Station (shown in game) | File(s) it plays |
|---|---|---|
| 1 | Vision FM 92.1 | `radio-kano.mp3` (small `.opus.ogg` copy used where the phone supports it) |
| 2 | Rahama Radio 97.3 | `rahama.mp3` |
| 3 | Freedom Radio 99.5 | `freedom.mp3` (small `.opus.ogg` copy) |
| 4 | Cool FM Kano 96.9 | `cool.mp3` |
| 5 | Arewa Radio 93.1 | `arewa.mp3`, then `hausa-radio.mp3`, then again |
| 6 | Express Radio Kano 90.3 | `wazobia.mp3` |
| 7 | Kano Radio | `kano-radio.mp3` |
| 8 | Kwankwasiyya Radio | `kwankwasiyya-radio.mp3` |
| 9 | Igbo Radio | `igbo-radio.mp3`, then `Igbo.mp3`, then again |
| 10 | Yoruba Radio | `yoruba-radio.mp3`, then `yoruba.mp3`, then again |
| 11 | Nigeria Radio | `nigeria.mp3` |
| 12 | RuffNeck Radio 1 | `ruffneck.mp3` (28 s clip, repeats) |
| 13 | RuffNeck Radio 2 | `ruffneck-2.mp3` (22 minutes) |

A station with one file repeats it. A station with two files plays them one after the other.

Stations 7 to 11 were added in fix364 and the two RuffNeck stations in fix365 from files that were in the folder but on no station. Their names come from the file names. I could not listen to the files, so rename a station if its content is different (`js/config.js`, the `RADIO` list, keep the order the same as `RADIO_FILES` in `js/audio.js`).
The names of stations 1 to 6 are real broadcasters. Check that you may use them (see the launch readiness report).

## RuffNeck stations
Your longer recordings go on the RuffNeck stations: `ruffneck.mp3` on RuffNeck Radio 1 and `ruffneck-2.mp3` on RuffNeck Radio 2. Put the next one on RuffNeck Radio 3 and so on.

`ruffneck-2.mp3`'s tags say it is a talk by Sheikh Idris Bauchi from Lightofislam.com.ng. Before a commercial launch, make sure you have permission to play it.

`engine.mp3`, `horn.mp3` and `whistle.mp3` are sound effects, and `keke_argument.aac` is the passenger-argument sound. They are not radio stations.

## Loudness
The files were recorded at very different loudness, from -7 to -28 LUFS. Each file has its own volume in `RADIO_VOLUME` (`js/audio.js`) so every station lands near -24 LUFS on the phone. Measure a new file with
`ffmpeg -i file.mp3 -af ebur128 -f null -` and use volume = 10^((-24 - LUFS) / 20), at most 1. `yoruba-radio.mp3` was too quiet to reach that, so it was raised 3.9 dB in the file itself (it is now -24.5 LUFS).

## Adding a station
1. Put the `.mp3` in `public/assets/models/audio/` (64 kb/s mono streams fine at 8 KB/s).
2. Add `{name:'My Station'}` (and `freq:'101.1'` if you want one) at the end of `RADIO` in `js/config.js`.
3. Add its file list at the end of `RADIO_FILES` and a line in `RADIO_VOLUME` in `js/audio.js`.
4. Run `node scripts/export-for-unity.mjs` and `npm test`.
