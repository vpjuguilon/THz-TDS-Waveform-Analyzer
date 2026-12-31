# THz Waveform & Spectrum Analyzer: documentation

**Part I** is the user guide: what every control does and how to read the results.
**Part II** explains how each number is calculated and how the code is organised.

**Part I: User guide**

1. [Getting started](#1-getting-started)
2. [Input files](#2-input-files)
3. [Working with the plots](#3-working-with-the-plots)
4. [TDS & FFT](#4-tds--fft)
5. [Power Fit](#5-power-fit)
6. [Convolution](#6-convolution)
7. [Waveform Math](#7-waveform-math)
8. [Conductivity](#8-conductivity)
9. [Exporting](#9-exporting)
10. [Sessions](#10-sessions)

**Part II: How it works**

11. [Code layout](#11-code-layout)
12. [Reading files](#12-reading-files)
13. [Spectrum](#13-spectrum)
14. [Peak frequency and bandwidth](#14-peak-frequency-and-bandwidth)
15. [Noise floor and dynamic range](#15-noise-floor-and-dynamic-range)
16. [Saturation fit and fluence](#16-saturation-fit-and-fluence)
17. [Comparing two spectra](#17-comparing-two-spectra)
18. [Waveform arithmetic](#18-waveform-arithmetic)
19. [Conductivity extraction](#19-conductivity-extraction)
20. [Drude fit](#20-drude-fit)
21. [Plots, hovering and export](#21-plots-hovering-and-export)
22. [Session file format](#22-session-file-format)
23. [Speed](#23-speed)
24. [Tests](#24-tests)
25. [Known limitations](#25-known-limitations)
26. [Comparing with results from 2026](#26-comparing-with-results-from-2026)

---

# Part I: User guide

## 1. Getting started

Open <https://vpjuguilon.github.io/THz-TDS-Waveform-Analyzer/> and press **Upload**.

The app runs entirely in the browser. Your files never leave your computer, but nothing is kept either:
closing the page discards everything. Save a session (section 10) to continue later.

Any current browser works. In Chrome and Edge, exports open a "Save As" dialog. Firefox and Safari put
them in the downloads folder.

For a computer without internet access, run `npm install` and `npm run build` once and copy
`dist/index.html` to it. That single file is the whole app.

## 2. Input files

Plain text (`.csv`, `.txt`, `.dat`) with **time in the first column and amplitude in the second**.

```
Time (ps), E (V)
0.00, -1.2e-6
0.05, -0.9e-6
0.10,  1.54e-5
```

- The separator can be a comma, semicolon, tab, or spaces.
- Headers, comments, and rows where either value is missing are skipped. Further columns are ignored.
- A file needs at least 8 data rows.
- Scans recorded backwards in time are put in order.
- Numbers must use a decimal point. `0,05` is not understood.

The file doesn't say which time unit it uses. Set it with **Time unit** in TDS & FFT. If a spectrum is off
by a factor of 1000, this is the first thing to check.

Time steps should be even. Rounded time columns are fine: 0.0333 ps steps saved as 0.03, 0.07, 0.10 give
the correct frequencies.

## 3. Working with the plots

All plots except the one in Power Fit work the same way.

- **Zoom**: drag a rectangle. **Pan**: drag sideways.
- **Reset**, or a double-click on the plot, returns to the automatic range.
- The X and Y min/max fields accept typed values.
- **Hover** to read values. Each curve shows its own nearest data point, marked with a dot. Curves with no
  data at that position are left out.

Ranges and settings are kept when you switch tabs.

## 4. TDS & FFT

### Datasets

Each file becomes a dataset. You can rename it, change its color and line width, hide it (eye), delete it,
or drag it to another position. Hidden datasets stay in the metrics table and in CSV exports. Names and
colors are used in every tab.

### Settings

They apply to all datasets, so results can be compared.

| Setting | Meaning |
|---|---|
| Time unit | Unit of the time column in your files. |
| Amplitude unit | Display unit for amplitudes in every tab, table, and CSV file. mV and µV assume the files are in volts. Values typed in Power Fit are converted along. |
| Window | Tapers the trace towards both ends before the FFT. The window is centered on the pulse, so it doesn't weaken the pulse wherever it sits in the scan. |
| Zero-pad | Calculates the spectrum on a finer frequency grid. It makes curves smoother but doesn't add resolution, which is set by the length of the scan. |
| Noise floor | The part of the trace without signal, at its start or its end, and how much of the trace it covers. Check in the plot that no pulse, echo, or ringing falls inside. |
| Bandwidth | Edges where the spectrum drops a chosen number of dB below the peak, or comes within a chosen number of dB of the noise floor. |
| Scale | **Log (dB)** or **Linear**. In linear scale, absolute magnitudes follow the amplitude unit (µV/THz, for example). |
| Normalization | **To own peak** puts every spectrum's peak at 0 dB (or 1), to compare shapes. |
| Water-vapor lines | Marks 14 strong absorption lines of humid air between 0.557 and 1.867 THz. |

Changing the scale or the normalization returns the Y range of the spectrum to automatic. The frequency
range stays.

### Snapshots

In **Snapshot** mode, a click on the time-domain plot records the value of every visible dataset at that
time. The points are lettered a, b, c… and listed in a table, which also appears in Power Fit for copying.

### Metrics

Click a column title to sort.

| Column | Meaning |
|---|---|
| Peak-to-peak | Largest minus smallest amplitude of the whole trace. |
| Peak (THz) | Frequency of the spectral maximum. |
| Bandwidth | Lower edge, upper edge, and width in THz. |
| Noise floor (dB) | Level that the noise alone has in the spectrum. |
| SNR / DR (dB) | Spectral peak minus noise floor, i.e. the dynamic range. |

A dash means that the value can't be worked out, for instance a noise floor in data without noise.

## 5. Power Fit

Set the number of powers (up to 200) and datasets (up to 12), then fill in the power and the lowest and
highest amplitude of each waveform. A block copied from a spreadsheet can be pasted in one go: click its
first cell and paste.

Rows that aren't complete are left out of the plot and the fit. Lowering the number of powers or datasets
only hides the rest; it comes back when you raise the number again.

The curve is `A = Amax · P / (P + Psat)`, fitted to each dataset. **Psat** is the power at which the
amplitude reaches half its maximum. A Psat far above your highest power means that the data don't saturate
yet, and then its value isn't meaningful.

With **Fluence** on the x-axis, powers are converted using the repetition rate and the spot diameter, and
the fit gives Fsat in mJ/cm². The fluence is the average over a circular spot. For a Gaussian beam whose
1/e² diameter you entered, the fluence at the center is twice as high. The pulse duration is kept with the
session but isn't used.

The CSV lists power, fluence, and peak-to-peak amplitude separately for every dataset.

## 6. Convolution

Each card combines the complex spectra of two traces.

- **Deconvolution** divides A by B: a sample by its reference gives the transfer function.
- **Convolution** multiplies them.

A source can be a loaded dataset or the result of an earlier card, so operations can be chained.

Dividing by a weak reference only amplifies noise. The gray area marks frequencies where B is more than the
**shade threshold** (20 dB unless you change it) below its own peak. The automatic Y range ignores it.

The window from TDS & FFT applies here. Zero-padding makes no difference. **Compare results** overlays the
cards you tick. The CSV of a card contains magnitude and phase.

## 7. Waveform Math

Shows a trace as it is, flipped, or combined with another by addition or subtraction. Sources can be
datasets or earlier results. If the two traces have different time grids, B is interpolated onto A's time
points and the result covers only the time where both exist. A note under the buttons says so.

**Send to TDS & FFT** copies a result there as a new dataset, with its own spectrum and metrics. Later
changes to the card don't affect the copy.

## 8. Conductivity

Extracts the complex conductance of a thin film from two traces: the **sample** (film on substrate) and a
**reference**, either a piece of **bare substrate** or an empty beam path (**air**).

The film has to be much thinner than both the wavelength in it and its skin depth, and the substrate should
be transparent. The substrate's refractive index `n` is needed. Choose a preset, type your own value, or let
the app estimate it from a bare-substrate and an air trace.

### Delay correction

The film's phase is only known once the delay caused by the substrate has been removed. A few µm of extra
substrate already matter. There are three ways:

| Option | Use it for | What to know |
|---|---|---|
| **Measured** | Metal films | Takes the delay between the two pulses. Doesn't need the thickness. It also removes the film's own phase shift, so σ₂ comes out near zero for any film. σ₁ is hardly affected. |
| **Nominal** | Known substrate thickness | Calculates the delay from `n` and the thickness L (air reference) or thickness difference ΔL (bare substrate). An error in either adds a σ₂ that grows linearly with frequency. |
| **Fitted** | Films with a visible scattering time | Fits a Drude model and the delay together. Gives G₀, τ, and the thickness mismatch. |

### Drude fit

The fit finds the DC sheet conductance **G₀**, the scattering time **τ**, and the substrate thickness mismatch
**ΔL** (or the thickness L with an air reference), with `G = G₀ / (1 − iωτ)`. The black lines in the plot are the
fitted curves.

- **±** is one standard deviation and covers noise only. It doesn't include systematic errors. For example, a
  1% drift in amplitude between the two scans shifts G₀ by 1.5% for a 20 mS film on MgO and by 3% for a 5 mS film.
  An `n` that is 1% off shifts it by less than 1%. Neither changes τ much.
- τ is sensitive to anything that makes one substrate absorb or scatter more at high frequencies than the
  other. Use a bare substrate as reference rather than air, preferably from the same wafer.
- **τ below … fs (95%)** appears when τ can't be told from zero. A short τ has nearly the same effect as a
  slightly different substrate thickness, so ΔL is then given as a range.
- The summary compares the misfit with what noise alone would give. If the curve misses the data by much more
  than that, the film isn't a simple Drude metal, or an echo is inside the window.
- The fit uses all frequencies where the reference is strong enough. **Fit from** and **Fit to** limit the range.

As a guide, with noise of 0.1% of the pulse amplitude a 20 mS film on MgO gives τ = 30 fs to about ±1 fs, while
10 fs is at the limit of what can be seen.

### Other settings

| Setting | Meaning |
|---|---|
| Window before / after peak | Part of each trace that is used around its own pulse. It should end before the substrate echo. The app warns you if it doesn't. |
| Shade below | Frequencies where the reference is this many dB below its peak are shaded, and left out of averages and automatic ranges. |
| Film thickness d | Only needed to show conductivity in S/cm instead of sheet conductance in mS. |
| Band from / to | Range of the averages in the table under the plot. Points near water-vapor lines are left out. |
| Sign convention | **Physics** (σ₂ > 0 for a Drude metal) or **numpy** (opposite sign of σ₂ and of the phase). |

**Magnitude-only** is calculated from |T| alone, without any phase. For a metal film it should agree with σ₁.

With an air reference the app also looks for the echo inside the substrate. Its delay gives `n` and the
thickness independently of what you typed.

**Duplicate settings** starts another analysis with the same reference and substrate, for the next film in a
series. **Compare results** overlays the analyses you tick.

## 9. Exporting

**PNG** and **SVG** ask for the size of the plot. PNG files have twice that many pixels, so 1200 × 700 comes out
about 2,470 pixels wide. The legend is added to the image. SVG files can be edited in Illustrator or Inkscape.

**CSV** files with several datasets share one x column. Each dataset is interpolated onto it and left blank
where it has no data. The FFT file covers the frequency range shown and follows the **Scale** setting but not
the normalization.

## 10. Sessions

**Save** writes everything into one `.json` file: the data, all settings, snapshots, tables, and cards.
**Load** brings it back. The file contains the raw data, so it is all that a colleague needs besides the app.
Saving needs at least one loaded dataset, even if you only used Power Fit.

---

# Part II: How it works

Times are in ps and frequencies in THz throughout, so their product needs no factor.

## 11. Code layout

```
src/App.jsx                 header, tab bar, messages; state shared by tabs or kept when switching
src/tabs/                   TdsFftTab, PowerFitTab, ConvolutionTab, WaveformMathTab, ConductivityTab
src/tabs/useCards.js        list of cards in a tab, and which are ticked for comparison
src/components/plot.jsx     the plot: ranges, zoom, pan, hover, toolbar
src/components/controls.jsx buttons, fields, panels
src/lib/                    calculations, without any interface code
  spectrum.js               FFT, windows, peak, bandwidth, noise floor
  transfer.js               multiplying and dividing complex spectra, phase
  conductivity.js           delay, thin-film formula, substrate echo
  drude.js                  Drude fit
  saturation.js             power tables, saturation fit, fluence
  traces.js                 time step, interpolation, waveform arithmetic
  parse.js, session.js      reading data files; saving and loading sessions
  axis.js, format.js        axis ranges and ticks; numbers as text
  files.js, exportChart.js  saving CSV files and images
  defaults.js               starting values of settings and cards
  cache.js                  remembers results until their inputs change
```

It uses React, Recharts for the plots, mathjs for the FFT, PapaParse for CSV, lucide-react for icons, and
Tailwind for styling. Vite builds it, and `vite-plugin-singlefile` puts everything into one HTML file.

A tab only exists while it is on screen. Anything that has to survive switching tabs is therefore state in
`App.jsx`.

## 12. Reading files

`parseFileText` lets PapaParse find the separator. If that yields a single column, lines are split at spaces,
commas, and semicolons. A row counts if its first two cells are both numbers. An empty cell is missing data,
not zero. The result is sorted by time.

## 13. Spectrum

`computeFFT` takes these steps:

1. **Time step.** Total time divided by the number of intervals. This is exact even if the time column is
   rounded. If one interval is more than three times the average (a gap or a wrong time stamp), the median
   interval is used instead.
2. **Baseline.** The mean of the trace is subtracted. This comes before the window: the other way around, it
   puts a step at both ends of the trace and raises the high-frequency floor.
3. **Window.** Hann, Hamming, or Blackman, equal to 1 at the pulse (the sample furthest from zero) and tapering
   to each end of the scan separately.
4. **Zero-padding** to a power of two at least `zero-pad factor` times the number of samples.
5. **FFT**, multiplied by the time step.

With the time step included, the result approximates the continuous Fourier transform |∫E(t)·e^(−i2πft) dt|, in
amplitude units per THz. It then doesn't depend on the step size. Without it, halving the step would raise
every value by 6 dB.

Decibels are 20·log₁₀ of the magnitude, with a floor 300 dB below the peak to avoid the logarithm of zero.

## 14. Peak frequency and bandwidth

The peak is the strongest bin above 3/(scan length). Anything slower completes fewer than three cycles in the
scan and can't be told from drift. A parabola through the peak and its two neighbors (in dB) then gives a
position between bins.

For the bandwidth, `computeBandwidth` walks from the peak outwards to where the spectrum crosses the threshold.
A crossing counts only if at least 85% of the next 0.2 THz is below the threshold as well. Water-vapor lines
come in groups up to about 0.15 THz wide, so they don't end the band, and neither do single noisy bins. The rule
is a width in THz rather than a number of bins, so zero-padding doesn't change the answer. The edge is
interpolated between the two bins around the crossing.

## 15. Noise floor and dynamic range

White noise with standard deviation σ gives a spectrum with an RMS magnitude of

> σ · Δt · √(Σ wₙ²)

where wₙ are the window weights over the whole trace. σ is the standard deviation of the chosen signal-free
part. This avoids two mistakes: comparing the spectrum of a short segment with that of the full trace, and
averaging in dB instead of in power. Together they once made the dynamic range look about 9 dB too good.

The dynamic range is the spectral peak minus this floor.

## 16. Saturation fit and fluence

`fitSaturationCurve` minimizes the squared deviations from `A = Amax · P / (P + Psat)` with the
Levenberg-Marquardt method. Data are first scaled to a maximum of 1, so the units don't matter. At least two
points with P > 0 are needed.

Fluence is pulse energy over spot area:

> F [mJ/cm²] = 400 · P[mW] / (π · f[MHz] · d[µm]²)

If the repetition rate or the diameter is missing, there is no fluence.

## 17. Comparing two spectra

Wherever two traces are compared, their spectra are calculated directly from the time stamps:

> S(f) = Δt · Σ Eₙ · e^(−i2πf·tₙ)

This is slower than an FFT but can be evaluated at any frequency. Both traces are evaluated at the same
frequencies and share one time origin, so scans that start at different times or use different steps can be
divided without interpolation. Interpolating complex spectra instead causes large errors, because their phase
turns quickly with frequency when the pulse sits late in the scan.

**Convolution** uses 2,000 frequencies from 0 to the lower of the two Nyquist frequencies. Chained cards are
worked out on the same frequencies all the way back to the datasets.

The **phase** is made continuous in three steps. The slope that belongs to the known delay is removed. The rest is
unwrapped outwards from the strongest frequency, so noise at the ends can't shift the middle. Then a multiple of
2π is chosen so that the phase tends to zero at zero frequency.

## 18. Waveform arithmetic

If both traces have the same time grid, samples are added or subtracted directly. Otherwise B is interpolated
linearly at A's time stamps. Points outside B's range are dropped.

## 19. Conductivity extraction

Fields are taken as e^(−iωt), so a Drude metal has σ₂ > 0. The Fourier sums above use the opposite sign, like
numpy's FFT, so the measured ratio is conjugated first.

1. The baseline is the average of the samples before the window. It is subtracted from each trace.
2. **Delay.** The ±3 ps around the reference pulse are cross-correlated with the sample, for delays from −5 to
   +30 ps. The peak of the product decides, refined by a parabola. A normalized correlation would be the wrong
   choice here: it ignores amplitude, so a substrate echo, which is a weak but perfect copy of the pulse, could win.
3. **Window.** A Tukey window (α = 0.3) of the same length is placed around each trace's own pulse.
4. **Transmission.** T = S/R from section 17, on the frequencies of a zero-padded FFT of the reference.
5. **Sheet conductance**, with Z₀ = 376.73 Ω and the substrate delay Δt:

   - bare substrate: G = (1+n)/Z₀ · [e^(iωΔt)/T − 1]
   - air: G = [4n·e^(iωΔt)/((n+1)·T) − (1+n)]/Z₀

   The conductivity is σ = G/d.

The delay corresponds to a thickness: Δt = (n−1)·ΔL/c with a bare substrate, (n−1)·L/c with air.

**Echo** (air reference only). The sample trace is correlated with itself to find the pulse that crossed the
substrate twice more, upright or inverted. Its spacing 2nL/c and the delay (n−1)L/c together give n and L.

**Averages** in the band leave out shaded frequencies and points within 0.02 THz of a water-vapor line.

## 20. Drude fit

`fitDrude` fits three parameters to the complex transmission:

> T(ω) = A · e^(iωδ) / (1 + n + Z₀·G₀/(1 − iωτ))

with A = 1+n for a bare substrate and 4n/(n+1) for air. δ is the delay. It has to be fitted together with τ
because for small ωτ the film's phase is proportional to ω, exactly like a delay. What separates them is the drop
in |G| at higher frequencies, which only starts in second order. Removing a measured delay first would take the
film's phase with it.

- **Points** are 1/(window length) apart. Closer ones wouldn't be independent. By default they run from 1.5 cycles
  per window up to where the reference falls below the shade level.
- **Weights** come from the noise before the pulse, carried through the window and the division.
- **Search.** τ is scanned from 0 to 1.2 ps, fitting G₀ and δ at each step. From the best one, all three are fitted
  with the Levenberg-Marquardt method.
- **Errors** follow from the curvature at the minimum. If the misfit exceeds the noise, they are scaled up to match.
- **Upper limit.** If τ = 0 fits within two standard deviations (a rise in χ² of less than 4), the longest τ that
  also does is reported.

In simulations with known answers, the true value lies within ±1 standard deviation about two times out of three,
as it should, and upper limits hold in at least 95% of cases. Values and errors agree with
`scipy.optimize.least_squares` on the same traces.

## 21. Plots, hovering and export

`usePlot` in `plot.jsx` holds the view of a plot: a chosen range if there is one, otherwise the automatic one.
Recharts reports the x value under the mouse but only the pixel height, so the y value for the zoom rectangle is
worked out from the position of the axis line.

Recharts looks up hover values by position in the data of all curves joined together. That goes wrong as soon as
curves have different x values. `nearestPoints` looks up each curve separately, for the hover box and the dots.

Curves with more than 3,000 points are thinned for drawing, to no fewer than 1,500. Calculations and CSV files always
use all points.

For export, the plot is briefly resized to the chosen size. Its SVG is then copied, freed of hover marks, and given
a legend. PNG files are drawn from that SVG at double resolution.

## 22. Session file format

JSON, `version: 3`:

| Key | Contents |
|---|---|
| `name` | Session name |
| `datasets` | `name`, `color`, `visible`, `width`, `time`, `amplitude` |
| `settings` | All settings of TDS & FFT, and the chosen axis ranges (`null` = automatic) |
| `snapshots` | Recorded points |
| `powerDependence` | Tables and laser parameters |
| `convolution`, `arithmetic` | Cards of Convolution and Waveform Math. Sources are `{ kind: "dataset" or "card", index }` |
| `conductivity` | Analyses. `sample`, `reference`, `idxSub`, and `idxAir` are positions in `datasets` |
| `conductivitySignConvention` | `physics` or `numpy` |

Datasets and cards get new ids when a file is loaded, so references are saved as positions.

Older files load too. Version 3 added the linear scale. In files from before it, a chosen dB range for absolute
spectra is dropped, because spectra are now multiplied by the time step and the range would no longer fit.

## 23. Speed

Results are remembered together with their inputs (`cache.js`) and only recalculated when an input changes.
Typing in one card doesn't recalculate the others, and switching tabs recalculates nothing. Data arrays are never
modified, so comparing references is enough to notice a change.

## 24. Tests

`npm test` runs the tests in `tests/`. They use signals whose correct answer is known: a pulse with an exact
Fourier transform, films on substrates with their echo, noise of known strength, and humid air. Run them after any
change in `src/lib`.

## 25. Known limitations

- Scans must be evenly spaced. Resample uneven scans first.
- The noise floor assumes white noise. If the signal-free part contains ringing or an echo, the floor comes out too
  high.
- Deconvolution isn't regularized. The shading shows where not to trust it; it doesn't repair anything.
- The substrate is treated as transparent and free of dispersion. With an air reference its absorption counts as part
  of the film.
- The thin-film formula ignores the time the pulse spends in the film.
- The Drude model has one scattering time. Granular or disordered films often need another model.
- Fluence assumes a circular spot with even illumination.

## 26. Comparing with results from 2026

In January 2027 several calculations were corrected. If you compare with older numbers:

| Result | Difference |
|---|---|
| Absolute dB levels | Shifted by 20·log₁₀(Δt in ps): −26 dB for 0.05 ps steps. Differences between spectra with the same step are the same as before. |
| Frequencies | Changed for files with a rounded time column. For 5 µm stage steps saved to two decimals in ps, they were 11% too high. |
| Dynamic range with a window | No longer depends on where the pulse sits in the scan. It was too low, for example by 20 dB with a Hann window and a pulse at 10% of the scan. |
| Bandwidth | No longer ends at water-vapor lines or depends on zero-padding. |
| Deconvolution | Was wrong by up to a factor of about 3 at low zero-padding or with a late pulse, and for scans with different start times or steps. |
| Conductivity | Changes of less than 0.15% of G₀ in ordinary cases. Films below about 6 mS could be far off, when the substrate echo was taken for the pulse. So could scans whose time grids didn't match: 4% for a shift of half a step, more for different steps. |
| Psat | Changed if the table had incomplete rows: empty cells counted as zero. |
