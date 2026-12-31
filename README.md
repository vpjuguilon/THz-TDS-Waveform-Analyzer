# THz Waveform & Spectrum Analyzer

Analysis of terahertz time-domain spectroscopy (THz-TDS) data in the browser.

**Open it: https://vpjuguilon.github.io/THz-TDS-Waveform-Analyzer/**

Load two-column text files (time, amplitude) and work through them in five tabs:

| Tab | What it does |
|---|---|
| TDS & FFT | Waveforms and spectra, peak frequency, bandwidth, noise floor, dynamic range, snapshots |
| Power Fit | Amplitude against pump power or fluence, with a saturation fit |
| Convolution | Multiply or divide the complex spectra of two traces |
| Waveform Math | Flip, add or subtract traces in the time domain |
| Conductivity | Thin-film conductance from transmission, with a Drude fit |

Plots export as PNG or SVG, results as CSV. A session file keeps your data and settings together.
Everything runs on your own computer; no data are uploaded.

[DOCUMENTATION.md](DOCUMENTATION.md) explains every control and how each number is calculated.

## Running it yourself

You need [Node.js](https://nodejs.org) 20 or later.

```bash
npm install
npm run dev      # local server that reloads as you edit
npm test         # known-answer tests of the calculations
npm run build    # writes the whole app into one file, dist/index.html
```

`dist/index.html` works without a server or an internet connection. Copy it to a lab computer and open it.

## Publishing a change

Every push to `main` updates the live site: `.github/workflows/deploy.yml` builds the app and publishes
it to GitHub Pages. Vercel builds the same repository on its own. Run `npm test` first if you changed
anything in `src/lib`.

## Where things are

```
src/App.jsx       header, tab bar, and what the tabs share
src/tabs/         one file per tab
src/components/   the plot, buttons and fields used by all tabs
src/lib/          the calculations, free of any interface code
tests/            tests of src/lib against signals with known answers
```

## License

MIT, see [LICENSE](LICENSE). The logo in `src/assets/logo.png` is not included.
