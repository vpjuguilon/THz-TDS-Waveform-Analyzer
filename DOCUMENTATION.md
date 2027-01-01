# THz Waveform & Spectrum Analyzer: documentation

**Part I** is the user guide: the function of every control and the interpretation of the results.
**Part II** describes how each quantity is calculated and how the code is organized.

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

**Part II: Methods and implementation**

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
23. [Performance](#23-performance)
24. [Tests](#24-tests)
25. [Known limitations](#25-known-limitations)
26. [Comparison with results from 2026](#26-comparison-with-results-from-2026)

---

# Part I: User guide

## 1. Getting started

Open <https://vpjuguilon.github.io/THz-TDS-Waveform-Analyzer/> and press **Upload**.

The app runs entirely in the browser. Files never leave the computer, and nothing is stored: closing the page
discards all data. Save a session (section 10) to continue later.

Any current browser is supported. In Chrome and Edge, exports open a "Save As" dialog. Firefox and Safari save
them to the downloads folder.

For a computer without internet access, run `npm install` and `npm run build` once and copy `dist/index.html` to
it. That single file contains the whole app.

## 2. Input files

Plain text (`.csv`, `.txt`, `.dat`) with **time in the first column and amplitude in the second**.

```
Time (ps), E (V)
0.00, -1.2e-6
0.05, -0.9e-6
0.10,  1.54e-5
```

- The separator can be a comma, semicolon, tab, or spaces.
- Headers, comments, and rows in which either value is missing are skipped. Further columns are ignored.
- A file must contain at least 8 data rows.
- Scans recorded backwards in time are sorted.
- Numbers must use a decimal point. `0,05` is not recognized.

The unit of the time column is not read from the file. Set it with **Time unit** in TDS & FFT. If a spectrum is off
by a factor of 1000, check this setting first.

Time steps should be even. Rounded time columns are acceptable: 0.0333 ps steps saved as 0.03, 0.07, 0.10 still
yield the correct frequencies.

## 3. Working with the plots

All plots except the one in Power Fit share the same controls.

- **Zoom**: drag a rectangle. **Pan**: drag sideways.
- **Reset**, or a double-click on the plot, restores the automatic range.
- The X and Y min/max fields accept typed values.
- **Hover** to read values. Each curve shows its own nearest data point, marked with a dot. Curves without data at
  that position are omitted.

Ranges and settings are preserved when switching tabs.

## 4. TDS & FFT

### Datasets

Each file becomes a dataset. It can be renamed, recolored, hidden (eye), deleted, or dragged to another position,
and its line width can be changed. Hidden datasets remain in the metrics table and in CSV exports. Names and colors
are used in every tab.

### Settings

The settings apply to all datasets, so results are directly comparable.

| Setting | Meaning |
|---|---|
| Time unit | Unit of the time column in the files. |
| Amplitude unit | Display unit for amplitudes in every tab, table, and CSV file. mV and µV assume that the files are in volts. Values typed in Power Fit are converted accordingly. |
| Window | Tapers the trace towards both ends before the FFT. The window is centered on the pulse, so the pulse is not attenuated, wherever it lies in the scan. |
| Zero-pad | Evaluates the spectrum on a finer frequency grid. This smooths the curves but adds no resolution, which is set by the length of the scan. |
| Noise floor | The signal-free part of the trace, at its start or its end, and the fraction of the trace that it covers. Verify in the plot that it contains no pulse, echo, or ringing. |
| Bandwidth | The band edges lie where the spectrum falls to a chosen limit, set relative to the peak or to the noise floor. On the linear scale, the limit is a percentage of the peak or a multiple of the noise floor. On the log scale, it is given in dB. The default of 31.6% equals 10 dB below the peak, and 50% yields the full width at half maximum. |
| Scale | **Linear** (default) or **Log (dB)**. The bandwidth limit, the noise floor, and the dynamic range are given on the same scale as the plot. On the linear scale, absolute magnitudes follow the amplitude unit (for example, µV/THz). |
| Normalization | **To own peak** sets the peak of every spectrum to 0 dB (or 1), for comparison of spectral shapes. |
| Water-vapor lines | Marks 14 strong absorption lines of humid air between 0.557 and 1.867 THz. |

Changing the scale or the normalization restores the automatic Y range of the spectrum. The frequency range is kept, and the
bandwidth does not change.

### Snapshots

In **Snapshot** mode, a click on the time-domain plot records the value of every visible dataset at that time. The
points are labeled a, b, c, … and listed in a table, which also appears in Power Fit for copying.

### Metrics

Click a column title to sort.

| Column | Meaning |
|---|---|
| Peak-to-peak | Largest minus smallest amplitude of the whole trace. |
| Peak (THz) | Frequency of the spectral maximum. |
| Bandwidth | Lower edge, upper edge, and width in THz. |
| Noise floor | RMS level of the noise alone in the spectrum, as a magnitude or in dB. It is an absolute value, even if the spectra are normalized. |
| SNR / DR | The dynamic range: spectral peak relative to the noise floor, as a ratio or in dB. A ratio of 10 equals 20 dB. |

A dash indicates that the value cannot be determined, for instance the noise floor of data without noise.

## 5. Power Fit

Set the number of powers (up to 200) and datasets (up to 12), then enter the power and the minimum and maximum
amplitude of each waveform. A block copied from a spreadsheet can be pasted: select its first cell and paste.

Incomplete rows are excluded from the plot and the fit. Reducing the number of powers or datasets only hides the
remainder, which reappears when the number is increased again.

The model `A = Amax · P / (P + Psat)` is fitted to each dataset. **Psat** is the power at which the amplitude reaches
half its maximum. A Psat far above the highest measured power indicates that the data do not yet saturate, in which
case its value is not meaningful.

With **Fluence** on the x-axis, powers are converted using the repetition rate and the spot diameter, and the fit
yields Fsat in mJ/cm². The fluence is the average over a circular spot. For a Gaussian beam specified by its 1/e²
diameter, the fluence at the center is twice as high. The pulse duration is stored with the session but not used.

The CSV file lists power, fluence, and peak-to-peak amplitude separately for every dataset.

## 6. Convolution

Each card combines the complex spectra of two traces.

- **Deconvolution** divides A by B. Dividing a sample by its reference yields the transfer function.
- **Convolution** multiplies them.

A source can be a loaded dataset or the result of an earlier card, so operations can be chained.

Division by a weak reference amplifies noise. The gray area marks frequencies at which B lies more than the **shade
threshold** (20 dB by default) below its own peak. The automatic Y range excludes it.

The window selected in TDS & FFT applies here. Zero-padding has no effect. **Compare results** overlays the selected
cards. The CSV file of a card contains magnitude and phase.

## 7. Waveform Math

Displays a trace as recorded, inverted, or combined with another by addition or subtraction. Sources can be datasets
or earlier results. If the two traces have different time grids, B is interpolated onto the time points of A, and the
result covers only the interval in which both exist. The card states when this has been done.

**Send to TDS & FFT** copies a result to that tab as a new dataset with its own spectrum and metrics. Later changes to
the card do not affect the copy.

## 8. Conductivity

Extracts the complex conductance of a thin film from two traces: the **sample** (film on substrate) and a
**reference**, either a piece of **bare substrate** or an empty beam path (**air**).

The film must be much thinner than both the wavelength in the film and its skin depth, and the substrate should be
transparent. The refractive index `n` of the substrate is required. It can be chosen from a preset, typed, or estimated
from a bare-substrate and an air trace.

### Delay correction

The phase due to the film is known only after the delay caused by the substrate has been removed. A thickness
difference of a few µm is already significant. Three options are available:

| Option | Suited to | Remarks |
|---|---|---|
| **Measured** | Metallic films | Uses the measured delay between the two pulses. The thickness is not required. The phase shift of the film itself is also removed, so σ₂ is close to zero for any film. σ₁ is hardly affected. |
| **Nominal** | Accurately known substrate thickness | Calculates the delay from `n` and the thickness L (air reference) or the thickness difference ΔL (bare substrate). An error in either adds a σ₂ that grows linearly with frequency. |
| **Fitted** | Films with a resolvable scattering time | Fits a Drude model and the delay simultaneously. Yields G₀, τ, and the thickness mismatch. |

### Drude fit

The fit determines the DC sheet conductance **G₀**, the scattering time **τ**, and the substrate thickness mismatch
**ΔL** (or the thickness L with an air reference), with `G = G₀ / (1 − iωτ)`. The black lines in the plot are the
fitted curves.

- **±** is one standard deviation and covers random noise only. Systematic errors are not included. For example, a 1%
  amplitude drift between the two scans shifts G₀ by 1.5% for a 20 mS film on MgO and by 3% for a 5 mS film. A 1% error
  in `n` shifts it by less than 1%. Neither changes τ appreciably.
- τ is sensitive to any difference in high-frequency absorption or scattering between the two substrates. A
  bare-substrate reference, preferably from the same wafer, is therefore better than an air reference.
- **τ below … fs (95%)** is shown when τ cannot be distinguished from zero. Because a short τ has nearly the same effect
  as a slightly different substrate thickness, ΔL is then given as a range.
- The summary compares the RMS deviation of the fit with the deviation expected from noise alone. A much larger
  deviation indicates that the film does not follow the Drude model, or that an echo lies inside the window.
- By default, the fit uses all frequencies at which the reference is sufficiently strong. **Fit from** and **Fit to**
  restrict the range.

As a guide, with noise of 0.1% of the pulse amplitude, τ = 30 fs of a 20 mS film on MgO is determined to about ±1 fs,
whereas 10 fs is at the limit of detection.

### Other settings

| Setting | Meaning |
|---|---|
| Window before / after peak | Part of each trace that is used around its own pulse. The window should end before the substrate echo; a warning appears otherwise. |
| Shade below | Frequencies at which the reference lies this many dB below its peak are shaded, and excluded from averages and automatic ranges. |
| Film thickness d | Required only to display conductivity in S/cm instead of sheet conductance in mS. |
| Band from / to | Range of the averages in the table below the plot. Points near water-vapor lines are excluded. |
| Sign convention | **Physics** (σ₂ > 0 for a Drude metal) or **numpy** (opposite sign of σ₂ and of the phase). |

**Magnitude-only** is calculated from |T| alone, without phase information. For a metallic film it should agree with σ₁.

With an air reference, the app also searches for the echo inside the substrate. Its delay yields `n` and the thickness
independently of the values entered.

**Duplicate settings** creates another analysis with the same reference and substrate, for the next film of a series.
**Compare results** overlays the selected analyses.

## 9. Exporting

**PNG** and **SVG** ask for the size of the plot. PNG files are rendered at twice that resolution, so 1200 × 700 yields an
image about 2,470 pixels wide. A legend is added to the image. SVG files can be edited in Illustrator or Inkscape.

**CSV** files with several datasets share one x column. Each dataset is interpolated onto it and left blank where it has
no data. The FFT file covers the displayed frequency range. It contains magnitudes on the linear scale and dB on the log
scale, and it is not normalized.

## 10. Sessions

**Save** writes the complete state to one `.json` file: data, settings, snapshots, tables, and cards. **Load** restores
it. Because the file contains the raw data, it can be shared without any other files. Saving requires at least one
loaded dataset, even if only Power Fit was used.

---

# Part II: Methods and implementation

Times are in ps and frequencies in THz throughout, so their product requires no conversion factor.

## 11. Code layout

```
src/App.jsx                 header, tab bar, messages; state shared by tabs or kept when switching
src/tabs/                   TdsFftTab, PowerFitTab, ConvolutionTab, WaveformMathTab, ConductivityTab
src/tabs/useCards.js        list of cards in a tab, and which are selected for comparison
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
  defaults.js               initial values of settings and cards
  cache.js                  retains results until their inputs change
```

The app uses React, Recharts for the plots, mathjs for the FFT, PapaParse for CSV, lucide-react for icons, and
Tailwind for styling. It is built with Vite, and `vite-plugin-singlefile` places everything in one HTML file.

A tab exists only while it is displayed. State that must survive switching tabs is therefore held in `App.jsx`.

## 12. Reading files

`parseFileText` lets PapaParse detect the separator. If this yields a single column, lines are split at spaces, commas,
and semicolons. A row is accepted if its first two cells are both numbers. An empty cell is treated as missing data, not
as zero. The result is sorted by time.

## 13. Spectrum

`computeFFT` performs these steps:

1. **Time step.** The total time divided by the number of intervals. This is exact even if the time column is rounded.
   If one interval exceeds three times the average (a gap or an incorrect time stamp), the median interval is used.
2. **Baseline.** The mean of the trace is subtracted before windowing. In the opposite order, the subtraction introduces
   a step at both ends of the trace and raises the high-frequency floor.
3. **Window.** Hann, Hamming, or Blackman, equal to 1 at the pulse (the sample furthest from zero) and tapering to each
   end of the scan separately.
4. **Zero-padding** to a power of two at least `zero-pad factor` times the number of samples.
5. **FFT**, multiplied by the time step.

With the time step included, the result approximates the continuous Fourier transform |∫E(t)·e^(−i2πft) dt|, in amplitude
units per THz, and is independent of the step size. Without it, halving the step would raise every value by 6 dB.

Decibels are 20·log₁₀ of the magnitude, with a floor 300 dB below the peak to avoid the logarithm of zero.

## 14. Peak frequency and bandwidth

The peak is the strongest bin above 3/(scan length). Slower components complete fewer than three cycles in the scan and
cannot be distinguished from drift. A parabola through the peak and its two neighbors (in dB) then yields a position
between bins.

For the bandwidth, `computeBandwidth` proceeds from the peak outwards to the frequency at which the spectrum crosses the
threshold. A crossing is accepted only if at least 85% of the next 0.2 THz also lies below the threshold. Water-vapor
lines occur in groups up to about 0.15 THz wide, so they do not terminate the band, and neither do single noisy bins.
Because the criterion is a width in THz rather than a number of bins, zero-padding does not change the result. The edge is
interpolated between the two bins around the crossing.

The threshold is stored as a margin in dB (`marginDB`). A limit of p percent of the peak corresponds to 20·log₁₀(100/p) dB
below it, and a limit of k times the noise floor to 20·log₁₀(k) dB above it (`marginOfLimit`).

## 15. Noise floor and dynamic range

White noise with standard deviation σ produces a spectrum with an RMS magnitude of

> σ · Δt · √(Σ wₙ²)

where wₙ are the window weights over the whole trace. σ is the standard deviation of the selected signal-free part. This
formulation avoids two errors: comparing the spectrum of a short segment with that of the full trace, and averaging in
decibels instead of in power. Together, these once overestimated the dynamic range by about 9 dB.

The dynamic range is the spectral peak divided by this floor, or their difference in dB.

## 16. Saturation fit and fluence

`fitSaturationCurve` minimizes the squared deviations from `A = Amax · P / (P + Psat)` with the Levenberg-Marquardt
method. The data are first scaled to a maximum of 1, so the result is independent of the units. At least two points with
P > 0 are required.

Fluence is pulse energy divided by spot area:

> F [mJ/cm²] = 400 · P[mW] / (π · f[MHz] · d[µm]²)

If the repetition rate or the diameter is missing, no fluence is calculated.

## 17. Comparing two spectra

Wherever two traces are compared, their spectra are calculated directly from the time stamps:

> S(f) = Δt · Σ Eₙ · e^(−i2πf·tₙ)

This is slower than an FFT but can be evaluated at any frequency. Both traces are evaluated at the same frequencies and
share one time origin, so scans that start at different times or use different steps can be divided without
interpolation. Interpolating complex spectra would introduce large errors, because their phase varies rapidly with
frequency when the pulse lies late in the scan.

**Convolution** uses 2,000 frequencies from 0 to the lower of the two Nyquist frequencies. Chained cards are evaluated at
the same frequencies back to the original datasets.

The **phase** is made continuous in three steps. First, the slope that corresponds to the known delay is removed. The
remainder is unwrapped outwards from the strongest frequency, so noise at the ends cannot shift the central part.
Finally, a multiple of 2π is chosen such that the phase tends to zero at zero frequency.

## 18. Waveform arithmetic

If both traces have the same time grid, samples are added or subtracted directly. Otherwise, B is interpolated linearly at
the time stamps of A. Points outside the range of B are omitted.

## 19. Conductivity extraction

Fields are taken as e^(−iωt), so a Drude metal has σ₂ > 0. The Fourier sums above use the opposite sign, like the FFT in
numpy, so the measured ratio is conjugated first.

1. **Baseline.** The average of the samples before the window is subtracted from each trace.
2. **Delay.** The interval of ±3 ps around the reference pulse is cross-correlated with the sample, for delays from −5 to
   +30 ps. The maximum of the product is selected and refined by a parabola. A normalized correlation would be
   unsuitable: it ignores amplitude, so a substrate echo, which is a weak but exact copy of the pulse, could be selected.
3. **Window.** A Tukey window (α = 0.3) of the same length is placed around the pulse of each trace.
4. **Transmission.** T = S/R as in section 17, at the frequencies of a zero-padded FFT of the reference.
5. **Sheet conductance**, with Z₀ = 376.73 Ω and the substrate delay Δt:

   - bare substrate: G = (1+n)/Z₀ · [e^(iωΔt)/T − 1]
   - air: G = [4n·e^(iωΔt)/((n+1)·T) − (1+n)]/Z₀

   The conductivity is σ = G/d.

The delay corresponds to a thickness: Δt = (n−1)·ΔL/c with a bare substrate, and (n−1)·L/c with air.

**Echo** (air reference only). The sample trace is correlated with itself to locate the pulse that crossed the substrate
twice more, upright or inverted. Its spacing 2nL/c and the delay (n−1)L/c together yield n and L.

**Averages** in the band exclude shaded frequencies and points within 0.02 THz of a water-vapor line.

## 20. Drude fit

`fitDrude` fits three parameters to the complex transmission:

> T(ω) = A · e^(iωδ) / (1 + n + Z₀·G₀/(1 − iωτ))

with A = 1+n for a bare substrate and 4n/(n+1) for air. δ is the delay. It must be fitted together with τ because, for small
ωτ, the phase due to the film is proportional to ω, exactly like a delay. The two are separated by the decrease of |G| at
higher frequencies, which is a second-order effect. Removing a measured delay first would remove the phase due to the
film as well.

- **Points** are spaced by 1/(window length), because closer points would not be independent. By default, they extend from
  1.5 cycles per window to the frequency at which the reference falls below the shade level.
- **Weights** follow from the noise before the pulse, propagated through the window and the division.
- **Search.** τ is scanned from 0 to 1.2 ps, with G₀ and δ fitted at each step. From the best value, all three parameters
  are fitted with the Levenberg-Marquardt method.
- **Errors** follow from the curvature at the minimum. If the deviation exceeds the noise, they are scaled up accordingly.
- **Upper limit.** If τ = 0 is compatible with the data within two standard deviations (an increase in χ² of less than 4),
  the longest compatible τ is reported.

In simulations with known parameters, the true value lies within ±1 standard deviation in about two thirds of the cases, as
expected, and the upper limits hold in at least 95%. Values and errors agree with `scipy.optimize.least_squares` for the
same traces.

## 21. Plots, hovering and export

`usePlot` in `plot.jsx` holds the view of a plot: the selected range if there is one, otherwise the automatic one. Recharts
reports the x value under the cursor but only the pixel height, so the y value for the zoom rectangle is derived from the
position of the axis line.

Recharts looks up hover values by position in the concatenated data of all curves, which fails when curves have different x
values. `nearestPoints` therefore searches each curve separately, both for the hover box and for the dots.

Curves with more than 3,000 points are thinned for drawing, to no fewer than 1,500. Calculations and CSV files always use
all points.

For export, the plot is briefly resized to the selected size. Its SVG is then copied, stripped of hover marks, and given a
legend. PNG files are rendered from that SVG at double resolution.

## 22. Session file format

JSON, `version: 3`:

| Key | Contents |
|---|---|
| `name` | Session name |
| `datasets` | `name`, `color`, `visible`, `width`, `time`, `amplitude` |
| `settings` | All settings of TDS & FFT, and the selected axis ranges (`null` = automatic) |
| `snapshots` | Recorded points |
| `powerDependence` | Tables and laser parameters |
| `convolution`, `arithmetic` | Cards of Convolution and Waveform Math. Sources are `{ kind: "dataset" or "card", index }` |
| `conductivity` | Analyses. `sample`, `reference`, `idxSub`, and `idxAir` are positions in `datasets` |
| `conductivitySignConvention` | `physics` or `numpy` |

Datasets and cards receive new ids when a file is loaded, so references are stored as positions.

Earlier files can be loaded as well. Version 3 introduced the linear scale, so files from before version 3 open on the log
scale. A dB range selected for absolute spectra in such a file is discarded, because spectra are now multiplied by the time
step and the range would no longer apply.

## 23. Performance

Results are stored together with their inputs (`cache.js`) and recalculated only when an input changes. Typing in one card
does not recalculate the others, and switching tabs recalculates nothing. Data arrays are never modified, so comparing
references is sufficient to detect a change.

## 24. Tests

`npm test` runs the tests in `tests/`. They use signals for which the correct result is known: a pulse with an exact Fourier
transform, films on substrates with their echo, noise of known strength, and humid air. Run them after any change in
`src/lib`.

## 25. Known limitations

- Scans must be evenly spaced. Uneven scans should be resampled beforehand.
- The noise floor assumes white noise. Ringing or an echo in the signal-free part raises it.
- Deconvolution is not regularized. The shading indicates where the result is unreliable but does not correct it.
- The substrate is treated as transparent and free of dispersion. With an air reference, its absorption is attributed to the
  film.
- The thin-film formula neglects the propagation time through the film.
- The Drude model has a single scattering time. Granular or disordered films often require a different model.
- The fluence assumes a circular, uniformly illuminated spot.

## 26. Comparison with results from 2026

Spectra, and the FFT files exported from them, are linear by default since January 2027. For values in dB as before, set
**Scale** to **Log (dB)**.

Several calculations were corrected at the same time. When comparing with earlier results, note the following:

| Result | Difference |
|---|---|
| Absolute dB levels | Shifted by 20·log₁₀(Δt in ps), i.e. −26 dB for 0.05 ps steps. Differences between spectra with the same step are unchanged. |
| Frequencies | Changed for files with a rounded time column. For 5 µm stage steps saved to two decimals in ps, they were 11% too high. |
| Dynamic range with a window | No longer depends on the position of the pulse in the scan. It was too low, for example by 20 dB with a Hann window and a pulse at 10% of the scan. |
| Bandwidth | No longer ends at water-vapor lines and no longer depends on zero-padding. |
| Deconvolution | Was wrong by up to a factor of about 3 at low zero-padding or with a late pulse, and for scans with different start times or steps. |
| Conductivity | Changes of less than 0.15% of G₀ in ordinary cases. Films below about 6 mS could be strongly in error when the substrate echo was mistaken for the pulse. The same applies to scans on different time grids: 4% for an offset of half a step, more for different steps. |
| Psat | Changed if the table contained incomplete rows, because empty cells were counted as zero. |
