/**
 * Asynchronous REST API client for SkyPulse Weather Dashboard.
 * Uses Open-Meteo public REST APIs (no API key required) with modern
 * fetch(), async/await, AbortController timeouts, Promise.allSettled,
 * schema validation, and structured error reporting.
 */
window.WeatherAPI = (function () {
  "use strict";

  const ENDPOINTS = {
    geocoding: "https://geocoding-api.open-meteo.com/v1/search",
    forecast: "https://api.open-meteo.com/v1/forecast",
    airQuality: "https://air-quality-api.open-meteo.com/v1/air-quality",
    reverseGeocode: "https://nominatim.openstreetmap.org/reverse",
  };

  const DEFAULT_TIMEOUT_MS = 10000;

  /**
   * Custom error class representing API, network, timeout, or schema failures.
   */
  class WeatherApiError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = "WeatherApiError";
      this.code = options.code || "UNKNOWN_ERROR";
      this.status = options.status || null;
      this.endpoint = options.endpoint || null;
      this.retryable = Boolean(options.retryable);
      this.details = options.details || null;
    }
  }

  function mapHttpStatusMessage(status) {
    if (status === 400) return "The request parameters were invalid. Try a different city name.";
    if (status === 404) return "The requested weather resource could not be found (HTTP 404).";
    if (status === 429) return "Too many requests sent in a short time (rate limited). Please wait a moment and retry.";
    if (status >= 500) return `The weather API server encountered an error (HTTP ${status}). Please try again shortly.`;
    return `Unexpected HTTP error ${status} returned by the server.`;
  }

  /**
   * Core fetch wrapper using async/await + AbortController timeout.
   * Distinguishes user-triggered abort, timeout abort, offline errors,
   * HTTP error status codes, and malformed JSON payloads.
   */
  async function fetchJsonWithTimeout(url, { timeoutMs = DEFAULT_TIMEOUT_MS, signal = null } = {}) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new WeatherApiError(
        "No internet connection detected. Check your network and click Retry.",
        { code: "NETWORK_OFFLINE", endpoint: url, retryable: true }
      );
    }

    const controller = new AbortController();
    let timedOut = false;

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        window.clearTimeout(timeoutId);
        throw new WeatherApiError("Request cancelled.", { code: "CANCELLED", endpoint: url });
      }
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const startTime = performance.now();

    try {
      const response = await fetch(url, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      const latencyMs = Math.round(performance.now() - startTime);

      if (!response.ok) {
        let serverReason = "";
        try {
          const errJson = await response.json();
          serverReason = errJson.reason || errJson.error || "";
        } catch {
          // Response body was not JSON; rely on HTTP status description.
        }

        throw new WeatherApiError(
          serverReason || mapHttpStatusMessage(response.status),
          {
            code: `HTTP_${response.status}`,
            status: response.status,
            endpoint: url,
            retryable: response.status >= 500 || response.status === 429,
            details: `HTTP ${response.status} ${response.statusText} (${latencyMs} ms)`,
          }
        );
      }

      let data;
      try {
        data = await response.json();
      } catch (parseErr) {
        throw new WeatherApiError(
          "The API returned an invalid or corrupted JSON response.",
          {
            code: "INVALID_JSON",
            status: response.status,
            endpoint: url,
            retryable: true,
            details: parseErr.message,
          }
        );
      }

      if (data && data.error) {
        throw new WeatherApiError(
          data.reason || "The API reported an error in its response payload.",
          {
            code: "API_PAYLOAD_ERROR",
            status: response.status,
            endpoint: url,
            retryable: false,
          }
        );
      }

      return { data, status: response.status, latencyMs, url };
    } catch (err) {
      if (err instanceof WeatherApiError) {
        throw err;
      }

      if (err && err.name === "AbortError") {
        if (timedOut) {
          throw new WeatherApiError(
            `Request timed out after ${Math.round(timeoutMs / 1000)} seconds. The server may be slow or unreachable.`,
            {
              code: "TIMEOUT",
              endpoint: url,
              retryable: true,
              details: `Exceeded ${timeoutMs}ms timeout`,
            }
          );
        }
        throw new WeatherApiError("Request cancelled.", {
          code: "CANCELLED",
          endpoint: url,
          retryable: false,
        });
      }

      // Network/CORS/DNS failure typically surfaces as TypeError in Fetch API
      throw new WeatherApiError(
        "Unable to reach the weather API. Check your internet connection or firewall and try again.",
        {
          code: "NETWORK_ERROR",
          endpoint: url,
          retryable: true,
          details: err ? err.message : "Network request failed",
        }
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  /**
   * Search cities by name using Open-Meteo Geocoding API.
   */
  async function searchCities(query, { count = 6, signal = null } = {}) {
    const trimmed = String(query || "").trim();
    if (!trimmed) {
      throw new WeatherApiError("Please enter a city name before searching.", {
        code: "EMPTY_QUERY",
        retryable: false,
      });
    }
    if (trimmed.length < 2) {
      throw new WeatherApiError("Please enter at least 2 characters for the city name.", {
        code: "QUERY_TOO_SHORT",
        retryable: false,
      });
    }

    const params = new URLSearchParams({
      name: trimmed,
      count: String(count),
      language: "en",
      format: "json",
    });

    const url = `${ENDPOINTS.geocoding}?${params.toString()}`;
    const result = await fetchJsonWithTimeout(url, { signal, timeoutMs: 8000 });
    const list = Array.isArray(result.data && result.data.results) ? result.data.results : [];

    return {
      results: list.map(normalizeLocation),
      meta: result,
    };
  }

  function normalizeLocation(raw) {
    return {
      id: raw.id || `${raw.latitude},${raw.longitude}`,
      name: raw.name || "Unknown location",
      admin1: raw.admin1 || "",
      country: raw.country || "",
      countryCode: raw.country_code || "",
      latitude: Number(raw.latitude),
      longitude: Number(raw.longitude),
      timezone: raw.timezone || "auto",
      elevation: typeof raw.elevation === "number" ? Math.round(raw.elevation) : null,
      population: typeof raw.population === "number" ? raw.population : null,
      raw,
    };
  }

  /**
   * Reverse geocode device coordinates into a friendly location label.
   * Gracefully falls back to coordinates if Nominatim is unavailable.
   */
  async function reverseGeocode(lat, lon) {
    const fallback = {
      id: `${lat.toFixed(3)},${lon.toFixed(3)}`,
      name: "Your Location",
      admin1: "",
      country: `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`,
      countryCode: "",
      latitude: lat,
      longitude: lon,
      timezone: "auto",
      elevation: null,
      raw: { latitude: lat, longitude: lon, source: "browser-geolocation" },
    };

    try {
      const params = new URLSearchParams({
        lat: String(lat),
        lon: String(lon),
        format: "jsonv2",
        zoom: "10",
      });
      const res = await fetchJsonWithTimeout(`${ENDPOINTS.reverseGeocode}?${params.toString()}`, {
        timeoutMs: 5000,
      });
      const addr = (res.data && res.data.address) || {};
      const city = addr.city || addr.town || addr.village || addr.municipality || addr.county || res.data.name;
      return {
        id: `${lat.toFixed(3)},${lon.toFixed(3)}`,
        name: city || fallback.name,
        admin1: addr.state || addr.region || "",
        country: addr.country || "",
        countryCode: (addr.country_code || "").toUpperCase(),
        latitude: lat,
        longitude: lon,
        timezone: "auto",
        elevation: null,
        raw: res.data,
      };
    } catch {
      return fallback;
    }
  }

  /**
   * Validate required nested properties on the Forecast API JSON response.
   */
  function validateForecastPayload(data, url) {
    if (!data || typeof data !== "object") {
      throw new WeatherApiError("Weather response payload is empty or invalid.", {
        code: "SCHEMA_ERROR",
        endpoint: url,
        retryable: true,
      });
    }
    if (!data.current || typeof data.current.temperature_2m !== "number") {
      throw new WeatherApiError("Current weather metrics are missing from the API response.", {
        code: "SCHEMA_ERROR",
        endpoint: url,
        retryable: true,
      });
    }
    if (!data.hourly || !Array.isArray(data.hourly.time) || !Array.isArray(data.hourly.temperature_2m)) {
      throw new WeatherApiError("Hourly forecast data is missing from the API response.", {
        code: "SCHEMA_ERROR",
        endpoint: url,
        retryable: true,
      });
    }
    if (!data.daily || !Array.isArray(data.daily.time) || !Array.isArray(data.daily.temperature_2m_max)) {
      throw new WeatherApiError("Daily forecast data is missing from the API response.", {
        code: "SCHEMA_ERROR",
        endpoint: url,
        retryable: true,
      });
    }
  }

  /**
   * Fetch Forecast + Air Quality REST endpoints concurrently with Promise.allSettled.
   * Forecast is required; Air Quality degrades gracefully if unavailable.
   */
  async function fetchWeatherBundle(location, { signal = null } = {}) {
    const forecastParams = new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      current: [
        "temperature_2m",
        "relative_humidity_2m",
        "apparent_temperature",
        "is_day",
        "precipitation",
        "weather_code",
        "cloud_cover",
        "surface_pressure",
        "wind_speed_10m",
        "wind_direction_10m",
        "wind_gusts_10m",
      ].join(","),
      hourly: [
        "temperature_2m",
        "relative_humidity_2m",
        "precipitation_probability",
        "weather_code",
        "wind_speed_10m",
        "is_day",
      ].join(","),
      daily: [
        "weather_code",
        "temperature_2m_max",
        "temperature_2m_min",
        "sunrise",
        "sunset",
        "uv_index_max",
        "precipitation_sum",
        "precipitation_probability_max",
        "wind_speed_10m_max",
      ].join(","),
      timezone: "auto",
      forecast_days: "7",
    });

    const airParams = new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      current: "us_aqi,pm2_5,pm10,ozone",
      timezone: "auto",
    });

    const forecastUrl = `${ENDPOINTS.forecast}?${forecastParams.toString()}`;
    const airUrl = `${ENDPOINTS.airQuality}?${airParams.toString()}`;

    const bundleStart = performance.now();
    const [forecastResult, airResult] = await Promise.allSettled([
      fetchJsonWithTimeout(forecastUrl, { signal, timeoutMs: DEFAULT_TIMEOUT_MS }),
      fetchJsonWithTimeout(airUrl, { signal, timeoutMs: 8000 }),
    ]);
    const totalWallMs = Math.round(performance.now() - bundleStart);

    if (forecastResult.status === "rejected") {
      throw forecastResult.reason;
    }

    const forecastMeta = forecastResult.value;
    validateForecastPayload(forecastMeta.data, forecastUrl);

    const airMeta = airResult.status === "fulfilled" ? airResult.value : null;
    const airError = airResult.status === "rejected" ? airResult.reason : null;

    return {
      location: {
        ...location,
        elevation:
          typeof location.elevation === "number"
            ? Math.round(location.elevation)
            : typeof forecastMeta.data.elevation === "number"
              ? Math.round(forecastMeta.data.elevation)
              : null,
        timezone: forecastMeta.data.timezone || location.timezone,
      },
      forecast: forecastMeta.data,
      airQuality: airMeta ? airMeta.data : null,
      telemetry: {
        totalWallMs,
        forecast: {
          url: forecastMeta.url,
          status: forecastMeta.status,
          latencyMs: forecastMeta.latencyMs,
        },
        airQuality: airMeta
          ? {
              url: airMeta.url,
              status: airMeta.status,
              latencyMs: airMeta.latencyMs,
            }
          : {
              url: airUrl,
              status: airError && airError.status ? airError.status : "UNAVAILABLE",
              latencyMs: null,
              error: airError ? airError.message : "Failed to load air quality data.",
            },
        fetchedAt: new Date(),
      },
    };
  }

  /* Formatting & Unit Conversion Helpers */
  const Helpers = {
    cToF(c) {
      return (c * 9) / 5 + 32;
    },
    formatTemp(c, unit = "C", withSymbol = false) {
      const value = unit === "F" ? Helpers.cToF(c) : c;
      const rounded = Math.round(value);
      return withSymbol ? `${rounded}°${unit}` : `${rounded}`;
    },
    formatWind(kmh, unit = "C") {
      if (unit === "F") return { value: Math.round(kmh * 0.621371), label: "mph" };
      return { value: Math.round(kmh), label: "km/h" };
    },
    degreesToCompass(deg) {
      const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
      return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
    },
    describeHumidity(pct) {
      if (pct < 30) return "Dry air";
      if (pct < 60) return "Comfortable";
      if (pct < 80) return "Moderately humid";
      return "High humidity";
    },
    describePressure(hpa) {
      if (hpa < 1005) return "Low pressure (unsettled)";
      if (hpa <= 1020) return "Normal pressure";
      return "High pressure (stable)";
    },
    describeUV(uv) {
      if (uv < 3) return "Low risk";
      if (uv < 6) return "Moderate risk";
      if (uv < 8) return "High — use SPF";
      if (uv < 11) return "Very high — protect skin";
      return "Extreme — avoid midday sun";
    },
    describeAqi(aqi) {
      if (aqi == null || Number.isNaN(aqi)) return { label: "N/A", color: "#94a3b8" };
      if (aqi <= 50) return { label: `${Math.round(aqi)} · Good`, color: "#34d399" };
      if (aqi <= 100) return { label: `${Math.round(aqi)} · Moderate`, color: "#fbbf24" };
      if (aqi <= 150) return { label: `${Math.round(aqi)} · Sensitive`, color: "#fb923c" };
      if (aqi <= 200) return { label: `${Math.round(aqi)} · Unhealthy`, color: "#f87171" };
      return { label: `${Math.round(aqi)} · Hazardous`, color: "#c084fc" };
    },
  };

  return {
    WeatherApiError,
    searchCities,
    reverseGeocode,
    fetchWeatherBundle,
    Helpers,
  };
})();
