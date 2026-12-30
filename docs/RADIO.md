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
| 14 | RuffNeck Radio 3 | `Muhuyi_Magaji_Rimin_gado_daba.mp3` (5 min 26 s, small `.opus.ogg` copy) |
| 15 | RuffNeck Radio 4 | `Muhuyi_Magaji_Rimin_gado_koyi.mp3` (7 min 35 s, small `.opus.ogg` copy) |
| 16 | RuffNeck Radio 5 | `Muhuyi_Magaji_Rimin_gado_kwaya.mp3` (4 min 42 s, small `.opus.ogg` copy) |
| 17 | RuffNeck Radio 6 | `Muhuyi_Magaji_Rimin_gado_tauri.mp3` (15 min 17 s, small `.opus.ogg` copy) |
| 18 | RuffNeck Radio 7 | `keke_argument.aac` (7 min 31 s, small `.opus.ogg` copy) |

A station with one file repeats it. A station with two files plays them one after the other.

Stations 7 to 11 were added in fix364 and the two RuffNeck stations in fix365 from files that were in the folder but on no station. Their names come from the file names. I could not listen to the files, so rename a station if its content is different (`js/config.js`, the `RADIO` list, keep the order the same as `RADIO_FILES` in `js/audio.js`).
The names of stations 1 to 6 are real broadcasters. Check that you may use them (see the launch readiness report).

## RuffNeck stations
Every recording that is not a named station goes on the next free RuffNeck Radio number, in this order: `ruffneck.mp3` is RuffNeck Radio 1, `ruffneck-2.mp3` is 2, the four `Muhuyi_Magaji_Rimin_gado_*` recordings are 3 to 6 (daba, koyi, kwaya, tauri), and `keke_argument.aac` is 7. The next one is RuffNeck Radio 8, and so on.

A test fails if any audio file in the folder is on no station, so a new recording cannot be forgotten. The only files that are allowed to stay off the radio are the sound effects: `engine.mp3`, `horn.mp3` and `whistle.mp3`.

`keke_argument.aac` also plays in the game as the fare-argument sound. It is on the radio as well, and the game plays it from the same file.

**Check your rights before a commercial launch.**
- `ruffneck-2.mp3`'s tags say it is a talk by Sheikh Idris Bauchi from Lightofislam.com.ng.
- The `Muhuyi_Magaji_Rimin_gado_*` files are recordings of a real person speaking Hausa.
- Stations 1 to 6 use real broadcaster names.

## Small copies for slow phones
The four Muhuyi files are 128 kb/s and `keke_argument.aac` is about 100 kb/s, 37 MB between them. Each has a small mono Opus copy (`*.opus.ogg`, 32 kb/s, about 10 MB in all). A phone that plays Opus uses the small copy, and any other phone uses the original. If the small copy fails to load, the radio falls back to the original. Both play the whole recording. The copies are made by `scripts/compress-audio.mjs`.

## Loudness
The files were recorded at very different loudness, from -7 to -28 LUFS. Each file has its own volume in `RADIO_VOLUME` (`js/audio.js`) so every station lands near -24 LUFS on the phone. Measure a new file with
`ffmpeg -i file.mp3 -af ebur128 -f null -` and use volume = 10^((-24 - LUFS) / 20), at most 1. `yoruba-radio.mp3` was too quiet to reach that, so it was raised 3.9 dB in the file itself (it is now -24.5 LUFS).

## Adding a station
1. Put the `.mp3` in `public/assets/models/audio/` (64 kb/s mono streams fine at 8 KB/s).
2. Add `{name:'My Station'}` (and `freq:'101.1'` if you want one) at the end of `RADIO` in `js/config.js`.
3. Add its file list at the end of `RADIO_FILES` and a line in `RADIO_VOLUME` in `js/audio.js`. If the extension is not `.mp3`, `.ogg` or `.aac`, add it to `SAFE_ASSET_NAME` in `js/audio-format.js` too.
4. For a long or 128 kb/s file, add it to `ACTIVE_AUDIO_TRACKS` in `scripts/compress-audio.mjs` and run `node scripts/compress-audio.mjs` to make the small copy.
5. Run `node scripts/export-for-unity.mjs` and `npm test`.
