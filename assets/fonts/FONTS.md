# Fonts

**Open Sans** is used for the app, the PDFs and the print pages. It is set in CSS as `openSans, "openSans Fallback", sans-serif`.

| File | Weight |
|---|---|
| OpenSans-400.ttf | Regular (also used for 300) |
| OpenSans-500.ttf | Medium |
| OpenSans-600.ttf | SemiBold |
| OpenSans-700.ttf | Bold |
| OpenSans-400i.ttf | Italic (web only) |

Where they come from:

- **Upright weights:** static instances (`wdth` 100) of Google's variable font *Open Sans*, from `github.com/google/fonts/ofl/opensans`, made with fontTools.
  - Open Sans has no Indian Rupee sign, so the ₹ glyph (U+20B9) of *Noto Sans* at the same weight was added to each file. Noto Sans is Open Sans' sister design, from `github.com/google/fonts/ofl/notosans`.
- **Italic:** OpenSans-Italic.ttf from `github.com/googlefonts/opensans`, unchanged.

Both fonts are under the SIL Open Font License 1.1, with no reserved font names. See `OFL-OpenSans.txt` and `OFL-NotoSans.txt`.
