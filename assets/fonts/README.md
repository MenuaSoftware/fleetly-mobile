# Archivo

Archivo by Omnibus-Type, under the SIL Open Font License (`OFL.txt`).

The app ships four static faces, cut from the variable font
`Archivo[wdth,wght].ttf` in [google/fonts](https://github.com/google/fonts/tree/main/ofl/archivo):

| File | Width | Weight | Use |
| --- | --- | --- | --- |
| `Archivo-Regular.ttf` | 100 | 400 | body text |
| `Archivo-Medium.ttf` | 100 | 500 | buttons, emphasis |
| `Archivo-SemiBold.ttf` | 100 | 600 | labels, small headings |
| `Archivo-Expanded-Medium.ttf` | 125 | 500 | headings, like the wordmark |

Why static: Android and iOS select faces from a variable font in different
ways (Android by the `wght` axis, iOS by named instances only), and the
wide heading face is not a named instance. A static file per face looks
the same everywhere.

To cut them again:

```bash
SRC="Archivo[wdth,wght].ttf"
fonttools varLib.instancer "$SRC" wdth=100 wght=400 --static --update-name-table -o Archivo-Regular.ttf
fonttools varLib.instancer "$SRC" wdth=100 wght=500 --static --update-name-table -o Archivo-Medium.ttf
fonttools varLib.instancer "$SRC" wdth=100 wght=600 --static --update-name-table -o Archivo-SemiBold.ttf
fonttools varLib.instancer "$SRC" wdth=125 wght=500 --static --update-name-table -o Archivo-Expanded-Medium.ttf
```
