# SkyPulse — Real-Time Weather Dashboard

A responsive real-time weather dashboard built with vanilla HTML5, CSS3, and modern asynchronous JavaScript (`fetch`, `async/await`, `AbortController`, and `Promise.allSettled`) consuming live public REST APIs from **Open-Meteo** (no API key required).

## Features

- **Real-Time Fetch & Async/Await**: Fetches live current weather, 24-hour forecast, 7-day daily forecast, and Air Quality (AQI) concurrently via `Promise.allSettled`.
- **Comprehensive Error Handling**:
  - Empty / too-short query validation
  - City-not-found detection
  - Network offline detection (`navigator.onLine`, `online`/`offline` listeners, `TypeError` network failures)
  - Request timeouts and stale-request cancellation via `AbortController`
  - HTTP status mapping (`400`, `404`, `429`, `5xx`)
  - JSON parsing & nested schema validation
  - Graceful degradation if Air Quality endpoint fails while weather succeeds
  - Retry button preserving the previous valid state
- **City Search & Autocomplete**: Debounced live search dropdown with keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), disambiguated by region/country/coordinates.
- **Dynamic Nested JSON Rendering**: Parses nested `current`, `hourly`, `daily`, and `airQuality` objects into metrics, an interactive SVG 24-hour temperature chart with hover tooltips, 7-day temperature range bars, and dynamic weather-driven themes.
- **REST API & Nested JSON Inspector**: Collapsible telemetry panel showing HTTP status codes, latency (ms), and formatted JSON payloads.
- **Unit Toggle & Geolocation**: Instant `°C` / `°F` (`km/h` / `mph`) conversion and browser geolocation with reverse geocoding.
- **Recent Cities**: Persisted in `localStorage` for quick one-click switching.

## Running Locally

Because the scripts use standard ordered `<script defer>` tags (no build step or CORS-blocked ES modules), you can either:

1. **Open directly**: Double-click `index.html` in your browser.
2. **Serve locally**:
   ```bash
   npx serve .
   # or
   python -m http.server 8000
   ```
   Then visit `http://localhost:8000`.

## Project Structure

```
weather-dashboard/
├── index.html          # Semantic dashboard markup & accessibility landmarks
├── styles.css          # Glassmorphic design system, dynamic weather themes, responsive layout
├── js/
│   ├── weatherCodes.js # WMO weather codes → labels, themes, animated inline SVG icons
│   ├── api.js          # Fetch wrapper, timeout/abort handling, Open-Meteo REST client, helpers
│   ├── ui.js           # Safe DOM rendering, interactive SVG chart, JSON inspector
│   └── app.js          # State management, search autocomplete, geolocation, event wiring
└── README.md
```

## Public APIs Used

- **Geocoding API**: `https://geocoding-api.open-meteo.com/v1/search`
- **Weather Forecast API**: `https://api.open-meteo.com/v1/forecast`
- **Air Quality API**: `https://air-quality-api.open-meteo.com/v1/air-quality`
- **Reverse Geocoding (optional for Locate button)**: `https://nominatim.openstreetmap.org/reverse`
