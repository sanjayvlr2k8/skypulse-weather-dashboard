/**
 * SkyPulse Application Controller
 * Coordinates user interactions, debounced city autocomplete,
 * AbortController request cancellation, localStorage history,
 * unit switching, geolocation, and resilient error recovery.
 */
(function () {
  "use strict";

  const API = window.WeatherAPI;
  const UI = window.WeatherUI;
  const $ = UI.$;

  const STORAGE_KEYS = {
    unit: "skypulse_unit",
    recent: "skypulse_recent_cities",
  };

  const DEFAULT_CITIES = [
    { id: "tokyo", name: "Tokyo", admin1: "Tokyo", country: "Japan", countryCode: "JP", latitude: 35.6895, longitude: 139.6917, timezone: "Asia/Tokyo" },
    { id: "london", name: "London", admin1: "England", country: "United Kingdom", countryCode: "GB", latitude: 51.5085, longitude: -0.1257, timezone: "Europe/London" },
    { id: "newyork", name: "New York", admin1: "New York", country: "United States", countryCode: "US", latitude: 40.7143, longitude: -74.006, timezone: "America/New_York" },
    { id: "mumbai", name: "Mumbai", admin1: "Maharashtra", country: "India", countryCode: "IN", latitude: 19.0728, longitude: 72.8826, timezone: "Asia/Kolkata" },
    { id: "sydney", name: "Sydney", admin1: "New South Wales", country: "Australia", countryCode: "AU", latitude: -33.8678, longitude: 151.2073, timezone: "Australia/Sydney" },
  ];

  const state = {
    unit: loadUnit(),
    recentCities: loadRecentCities(),
    currentLocation: null,
    currentBundle: null,
    suggestions: [],
    activeSuggestionIndex: -1,
    activeInspectorTab: "forecast",
    suggestAbortController: null,
    weatherAbortController: null,
    suggestDebounceTimer: null,
    lastFailedAction: null,
  };

  function loadUnit() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEYS.unit);
      return saved === "F" ? "F" : "C";
    } catch {
      return "C";
    }
  }

  function saveUnit(unit) {
    try {
      window.localStorage.setItem(STORAGE_KEYS.unit, unit);
    } catch {
      // Ignore storage quota/privacy restrictions
    }
  }

  function loadRecentCities() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.recent);
      if (!raw) return [...DEFAULT_CITIES];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length ? parsed.slice(0, 6) : [...DEFAULT_CITIES];
    } catch {
      return [...DEFAULT_CITIES];
    }
  }

  function rememberCity(location) {
    const clean = {
      id: location.id,
      name: location.name,
      admin1: location.admin1,
      country: location.country,
      countryCode: location.countryCode,
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
    };
    const filtered = state.recentCities.filter(
      (c) => !(Math.abs(c.latitude - clean.latitude) < 0.05 && Math.abs(c.longitude - clean.longitude) < 0.05)
    );
    state.recentCities = [clean, ...filtered].slice(0, 6);
    try {
      window.localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(state.recentCities));
    } catch {
      // Ignore storage restrictions
    }
    UI.renderQuickCities(state.recentCities, clean.id, loadWeatherForLocation);
  }

  function updateUnitButtons() {
    document.querySelectorAll(".unit-btn").forEach((btn) => {
      const isActive = btn.dataset.unit === state.unit;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }

  function formatErrorMeta(err) {
    const parts = [];
    if (err.code) parts.push(`Code: ${err.code}`);
    if (err.status) parts.push(`HTTP ${err.status}`);
    if (err.details) parts.push(err.details);
    return parts.join(" · ");
  }

  function cancelPendingSuggestions() {
    window.clearTimeout(state.suggestDebounceTimer);
    if (state.suggestAbortController) {
      state.suggestAbortController.abort();
      state.suggestAbortController = null;
    }
    state.suggestions = [];
    state.activeSuggestionIndex = -1;
    UI.hideSuggestions();
  }

  /**
   * Load full weather bundle for a resolved location object.
   */
  async function loadWeatherForLocation(location) {
    cancelPendingSuggestions();
    if (state.weatherAbortController) {
      state.weatherAbortController.abort();
    }
    const controller = new AbortController();
    state.weatherAbortController = controller;

    UI.hideError();
    UI.setLoading(true);
    state.lastFailedAction = () => loadWeatherForLocation(location);

    try {
      const bundle = await API.fetchWeatherBundle(location, { signal: controller.signal });
      state.currentLocation = bundle.location;
      state.currentBundle = bundle;
      rememberCity(bundle.location);
      UI.renderDashboard(bundle, state.unit, state.activeInspectorTab);
      $("city-input").value = "";
      $("clear-input-btn").hidden = true;
    } catch (err) {
      if (err && err.code === "CANCELLED") return;

      const title =
        err.code === "NETWORK_OFFLINE"
          ? "You appear to be offline"
          : err.code === "TIMEOUT"
            ? "Weather API request timed out"
            : err.status >= 500
              ? "Weather service temporarily unavailable"
              : "Could not load weather data";

      UI.showError(
        title,
        err.message || "An unexpected error occurred while fetching weather metrics.",
        formatErrorMeta(err),
        err.retryable !== false
      );

      // Keep previous data visible if available so user isn't left on a blank screen
      $("loading-skeleton").hidden = true;
      if (state.currentBundle) {
        $("dashboard-content").hidden = false;
      }
      $("search-submit-btn").disabled = false;
      $("locate-btn").disabled = false;
      $("refresh-btn").classList.remove("spinning");
    } finally {
      if (state.weatherAbortController === controller) {
        state.weatherAbortController = null;
        UI.setLoading(false);
        if (state.currentBundle) {
          $("dashboard-content").hidden = false;
        }
      }
    }
  }

  /**
   * Search by typed city name (submit flow).
   */
  async function handleCitySearch(rawQuery) {
    const query = String(rawQuery || "").trim();
    cancelPendingSuggestions();
    UI.hideError();
    state.lastFailedAction = () => handleCitySearch(query);

    try {
      UI.setLoading(true);
      const { results } = await API.searchCities(query);
      if (!results.length) {
        throw new API.WeatherApiError(
          `No city matched "${query}". Check spelling or try adding the country name.`,
          { code: "CITY_NOT_FOUND", retryable: false }
        );
      }
      await loadWeatherForLocation(results[0]);
    } catch (err) {
      if (err && err.code === "CANCELLED") return;

      const title =
        err.code === "EMPTY_QUERY" || err.code === "QUERY_TOO_SHORT"
          ? "Invalid search input"
          : err.code === "CITY_NOT_FOUND"
            ? "City not found"
            : "Search request failed";

      UI.showError(
        title,
        err.message,
        formatErrorMeta(err),
        err.retryable !== false
      );

      $("loading-skeleton").hidden = true;
      if (state.currentBundle) {
        $("dashboard-content").hidden = false;
      }
      $("search-submit-btn").disabled = false;
      $("locate-btn").disabled = false;
      $("refresh-btn").classList.remove("spinning");
    }
  }

  /**
   * Debounced autocomplete suggestions with stale-request cancellation.
   */
  async function fetchAutocomplete(query) {
    if (state.suggestAbortController) {
      state.suggestAbortController.abort();
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      state.suggestions = [];
      state.activeSuggestionIndex = -1;
      UI.hideSuggestions();
      return;
    }

    const controller = new AbortController();
    state.suggestAbortController = controller;

    try {
      const { results } = await API.searchCities(trimmed, { count: 5, signal: controller.signal });
      state.suggestions = results;
      state.activeSuggestionIndex = -1;
      UI.renderSuggestions(results, -1, (loc) => loadWeatherForLocation(loc));
    } catch {
      // Silently ignore aborted or transient errors during live typing
      state.suggestions = [];
      UI.hideSuggestions();
    }
  }

  /**
   * Fetch weather using browser Geolocation API + reverse geocoding.
   */
  function handleGeolocation() {
    if (!navigator.geolocation) {
      UI.showError(
        "Geolocation unsupported",
        "Your browser does not support location detection. Please search by city name instead.",
        "Code: GEOLOCATION_UNSUPPORTED",
        false
      );
      return;
    }

    UI.hideError();
    UI.setNetworkStatus("loading", "Locating...");
    $("locate-btn").disabled = true;

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const location = await API.reverseGeocode(latitude, longitude);
          await loadWeatherForLocation(location);
        } catch (err) {
          UI.showError("Location lookup failed", err.message, formatErrorMeta(err), true);
          $("locate-btn").disabled = false;
        }
      },
      (geoErr) => {
        $("locate-btn").disabled = false;
        const msgMap = {
          1: "Location permission was denied. Allow location access or search for a city manually.",
          2: "Unable to determine your current position right now.",
          3: "Location detection timed out. Please try again or search manually.",
        };
        UI.showError(
          "Could not access your location",
          msgMap[geoErr.code] || "Location detection failed.",
          `Code: GEOLOCATION_${geoErr.code}`,
          false
        );
      },
      { timeout: 10000, enableHighAccuracy: false }
    );
  }

  function bindEvents() {
    const form = $("search-form");
    const input = $("city-input");
    const clearBtn = $("clear-input-btn");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (state.activeSuggestionIndex >= 0 && state.suggestions[state.activeSuggestionIndex]) {
        loadWeatherForLocation(state.suggestions[state.activeSuggestionIndex]);
      } else {
        handleCitySearch(input.value);
      }
    });

    input.addEventListener("input", () => {
      clearBtn.hidden = !input.value;
      window.clearTimeout(state.suggestDebounceTimer);
      state.suggestDebounceTimer = window.setTimeout(() => {
        fetchAutocomplete(input.value);
      }, 260);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        cancelPendingSuggestions();
        return;
      }
      if (!state.suggestions.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.activeSuggestionIndex = (state.activeSuggestionIndex + 1) % state.suggestions.length;
        UI.renderSuggestions(state.suggestions, state.activeSuggestionIndex, loadWeatherForLocation);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.activeSuggestionIndex =
          (state.activeSuggestionIndex - 1 + state.suggestions.length) % state.suggestions.length;
        UI.renderSuggestions(state.suggestions, state.activeSuggestionIndex, loadWeatherForLocation);
      }
    });

    input.addEventListener("blur", () => {
      window.setTimeout(() => UI.hideSuggestions(), 150);
    });

    document.addEventListener("click", (e) => {
      if (!form.contains(e.target)) {
        UI.hideSuggestions();
      }
    });

    clearBtn.addEventListener("click", () => {
      input.value = "";
      clearBtn.hidden = true;
      cancelPendingSuggestions();
      input.focus();
    });

    $("locate-btn").addEventListener("click", handleGeolocation);

    $("refresh-btn").addEventListener("click", () => {
      if (state.currentLocation) {
        loadWeatherForLocation(state.currentLocation);
      }
    });

    $("retry-btn").addEventListener("click", () => {
      if (typeof state.lastFailedAction === "function") {
        state.lastFailedAction();
      }
    });

    $("dismiss-error-btn").addEventListener("click", () => {
      UI.hideError();
      if (state.currentBundle) {
        UI.setNetworkStatus("online", "Live · API Connected");
      }
    });

    document.querySelectorAll(".unit-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextUnit = btn.dataset.unit;
        if (nextUnit === state.unit) return;
        state.unit = nextUnit;
        saveUnit(nextUnit);
        updateUnitButtons();
        if (state.currentBundle) {
          UI.renderDashboard(state.currentBundle, state.unit, state.activeInspectorTab);
        }
      });
    });

    // Collapsible API JSON Inspector
    const toggleBtn = $("inspector-toggle");
    const panel = $("inspector-panel");
    toggleBtn.addEventListener("click", () => {
      const expanded = toggleBtn.getAttribute("aria-expanded") === "true";
      toggleBtn.setAttribute("aria-expanded", String(!expanded));
      panel.hidden = expanded;
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeInspectorTab = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach((t) => {
          const active = t === btn;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        if (state.currentBundle) {
          UI.renderInspector(state.currentBundle, state.activeInspectorTab);
        }
      });
    });

    // Live browser online / offline detection
    window.addEventListener("offline", () => {
      UI.showError(
        "Internet connection lost",
        "Your device went offline. Weather updates will resume once connectivity returns.",
        "Code: NETWORK_OFFLINE",
        true
      );
    });

    window.addEventListener("online", () => {
      UI.hideError();
      if (state.currentLocation) {
        loadWeatherForLocation(state.currentLocation);
      } else {
        UI.setNetworkStatus("online", "API Ready");
      }
    });
  }

  function init() {
    updateUnitButtons();
    bindEvents();
    const initialCity = state.recentCities[0] || DEFAULT_CITIES[0];
    UI.renderQuickCities(state.recentCities, initialCity.id, loadWeatherForLocation);
    loadWeatherForLocation(initialCity);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
