/**
 * DOM rendering layer for SkyPulse Weather Dashboard.
 * Safely renders nested JSON objects returned by Open-Meteo APIs
 * with zero HTML-injection risk (textContent for untrusted text).
 */
window.WeatherUI = (function () {
  "use strict";

  const { Helpers } = window.WeatherAPI;
  const { resolve, getIconSvg } = window.WeatherCodes;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatHourLabel(isoLocal, isNow = false) {
    if (isNow) return "Now";
    const timePart = String(isoLocal || "").split("T")[1] || "00:00";
    const hour = parseInt(timePart.split(":")[0], 10);
    if (Number.isNaN(hour)) return timePart;
    const suffix = hour >= 12 ? "PM" : "AM";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12} ${suffix}`;
  }

  function formatClockTime(isoLocal) {
    if (!isoLocal || !isoLocal.includes("T")) return "—";
    const timePart = isoLocal.split("T")[1];
    const [hStr, mStr] = timePart.split(":");
    const hour = parseInt(hStr, 10);
    if (Number.isNaN(hour)) return timePart;
    const suffix = hour >= 12 ? "PM" : "AM";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12}:${mStr} ${suffix}`;
  }

  function formatDaylight(sunriseIso, sunsetIso) {
    if (!sunriseIso || !sunsetIso) return "Daylight —";
    const toMins = (iso) => {
      const part = iso.split("T")[1];
      if (!part) return null;
      const [h, m] = part.split(":").map(Number);
      return h * 60 + m;
    };
    const r = toMins(sunriseIso);
    const s = toMins(sunsetIso);
    if (r === null || s === null || s < r) return "Daylight —";
    const diff = s - r;
    return `Daylight ${Math.floor(diff / 60)}h ${diff % 60}m`;
  }

  function formatDayName(dateIso, index) {
    if (index === 0) return "Today";
    const d = new Date(`${dateIso}T12:00:00`);
    if (Number.isNaN(d.getTime())) return dateIso;
    return d.toLocaleDateString("en-US", { weekday: "short" });
  }

  function formatLocalHeaderTime(timezone) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: timezone || undefined,
      }).format(new Date());
    } catch {
      return new Date().toLocaleString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    }
  }

  function findCurrentHourIndex(hourlyTimes, currentTimeIso) {
    if (!Array.isArray(hourlyTimes) || !hourlyTimes.length) return 0;
    if (!currentTimeIso) return 0;
    const prefix = currentTimeIso.slice(0, 13); // YYYY-MM-DDTHH
    const idx = hourlyTimes.findIndex((t) => t.startsWith(prefix));
    return idx >= 0 ? idx : 0;
  }

  function setNetworkStatus(state, label) {
    const pill = $("network-status");
    pill.className = `status-pill status-${state}`;
    pill.querySelector(".status-text").textContent = label;
  }

  function setLoading(isLoading) {
    $("loading-skeleton").hidden = !isLoading;
    $("search-submit-btn").disabled = isLoading;
    $("locate-btn").disabled = isLoading;
    $("refresh-btn").classList.toggle("spinning", isLoading);
    if (isLoading) {
      $("dashboard-content").hidden = true;
      setNetworkStatus("loading", "Fetching API...");
    }
  }

  function showError(title, message, meta = "", showRetry = true) {
    $("error-title").textContent = title;
    $("error-message").textContent = message;
    $("error-meta").textContent = meta;
    $("error-meta").hidden = !meta;
    $("retry-btn").hidden = !showRetry;
    $("error-banner").hidden = false;
    setNetworkStatus("error", "Request Failed");
  }

  function hideError() {
    $("error-banner").hidden = true;
  }

  function renderQuickCities(cities, activeLocationId, onSelect) {
    const container = $("quick-cities");
    container.innerHTML = "";
    cities.forEach((city) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chip-btn${city.id === activeLocationId ? " active" : ""}`;
      btn.textContent = city.countryCode ? `${city.name}, ${city.countryCode}` : city.name;
      btn.addEventListener("click", () => onSelect(city));
      container.appendChild(btn);
    });
  }

  function renderSuggestions(results, activeIndex, onSelect) {
    const list = $("suggestions-list");
    const input = $("city-input");

    if (!results.length) {
      list.hidden = true;
      list.innerHTML = "";
      input.setAttribute("aria-expanded", "false");
      return;
    }

    list.innerHTML = "";
    results.forEach((loc, idx) => {
      const li = document.createElement("li");
      li.className = `suggestion-item${idx === activeIndex ? " active" : ""}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", idx === activeIndex ? "true" : "false");

      const secondary = [loc.admin1, loc.country].filter(Boolean).join(", ");
      const left = document.createElement("div");
      const nameEl = document.createElement("div");
      nameEl.className = "suggestion-primary";
      nameEl.textContent = loc.name;
      const subEl = document.createElement("div");
      subEl.className = "suggestion-secondary";
      subEl.textContent = secondary || "Geographic location";
      left.appendChild(nameEl);
      left.appendChild(subEl);

      const coords = document.createElement("span");
      coords.className = "suggestion-coords";
      coords.textContent = `${loc.latitude.toFixed(2)}, ${loc.longitude.toFixed(2)}`;

      li.appendChild(left);
      li.appendChild(coords);
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        onSelect(loc);
      });
      list.appendChild(li);
    });

    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function hideSuggestions() {
    $("suggestions-list").hidden = true;
    $("city-input").setAttribute("aria-expanded", "false");
  }

  function renderHourlyChart(points, unit) {
    const svg = $("hourly-chart");
    const tooltip = $("chart-tooltip");
    if (!points.length) {
      svg.innerHTML = "";
      return;
    }

    const width = 800;
    const height = 175;
    const padX = 28;
    const padTop = 30;
    const padBottom = 30;
    const chartW = width - padX * 2;
    const chartH = height - padTop - padBottom;

    const temps = points.map((p) => (unit === "F" ? Helpers.cToF(p.tempC) : p.tempC));
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    const span = Math.max(maxT - minT, 4);

    const coords = points.map((p, i) => {
      const x = padX + (i / Math.max(points.length - 1, 1)) * chartW;
      const y = padTop + chartH - ((temps[i] - minT) / span) * chartH;
      return { ...p, x, y, displayTemp: Math.round(temps[i]) };
    });

    const linePath = coords
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(" ");

    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padTop + chartH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + chartH).toFixed(1)} Z`;

    const gridLines = [0, 0.5, 1]
      .map((frac) => {
        const y = padTop + chartH * frac;
        return `<line x1="${padX}" y1="${y.toFixed(1)}" x2="${width - padX}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 4"/>`;
      })
      .join("");

    // Labels every 3 hours
    const labels = coords
      .filter((_, i) => i % 3 === 0 || i === coords.length - 1)
      .map(
        (pt) => `
          <text x="${pt.x.toFixed(1)}" y="${(pt.y - 11).toFixed(1)}" text-anchor="middle" fill="#f1f5f9" font-size="12" font-weight="600">${pt.displayTemp}°</text>
          <text x="${pt.x.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="rgba(148,163,184,0.9)" font-size="11">${escapeHtml(pt.label)}</text>`
      )
      .join("");

    const dots = coords
      .map(
        (pt, i) => `
          <circle
            class="chart-dot"
            data-index="${i}"
            cx="${pt.x.toFixed(1)}"
            cy="${pt.y.toFixed(1)}"
            r="${i === 0 ? 5 : 3.5}"
            fill="${i === 0 ? "#fbbf24" : "#38bdf8"}"
            stroke="#0b1628"
            stroke-width="2"
          />
          <rect
            class="chart-hit"
            data-index="${i}"
            x="${(pt.x - chartW / points.length / 2).toFixed(1)}"
            y="0"
            width="${(chartW / points.length).toFixed(1)}"
            height="${height}"
            fill="transparent"
            style="cursor:pointer"
          />`
      )
      .join("");

    svg.innerHTML = `
      <defs>
        <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#tempAreaGrad)"/>
      <path d="${linePath}" fill="none" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      ${labels}
      ${dots}
    `;

    svg.querySelectorAll(".chart-hit").forEach((rect) => {
      rect.addEventListener("mouseenter", () => {
        const idx = Number(rect.getAttribute("data-index"));
        const pt = coords[idx];
        const wind = Helpers.formatWind(pt.windKmh, unit);
        tooltip.innerHTML = `
          <strong>${escapeHtml(pt.label)} · ${pt.displayTemp}°${unit}</strong>
          <div>${escapeHtml(resolve(pt.code, pt.isDay).label)}</div>
          <div>Rain: ${pt.precipProb}% · Wind: ${wind.value} ${wind.label}</div>
        `;
        tooltip.style.left = `${(pt.x / width) * 100}%`;
        tooltip.style.top = `${(pt.y / height) * 100}%`;
        tooltip.hidden = false;
      });
      rect.addEventListener("mouseleave", () => {
        tooltip.hidden = true;
      });
    });
  }

  function renderInspector(bundle, activeTab) {
    const { telemetry, forecast, location, airQuality } = bundle;
    const wallMs =
      typeof telemetry.totalWallMs === "number"
        ? telemetry.totalWallMs
        : Math.max(telemetry.forecast.latencyMs || 0, telemetry.airQuality.latencyMs || 0);
    $("inspector-latency").textContent = `${wallMs} ms parallel`;

    const metaEl = $("inspector-meta");
    metaEl.innerHTML = `
      <div class="endpoint-badge">
        <span class="ok">GET ${telemetry.forecast.status}</span> · Forecast (${telemetry.forecast.latencyMs} ms)
      </div>
      <div class="endpoint-badge">
        <span class="${airQuality ? "ok" : "warn"}">GET ${telemetry.airQuality.status}</span> · Air Quality${
          telemetry.airQuality.latencyMs ? ` (${telemetry.airQuality.latencyMs} ms)` : " (graceful fallback)"
        }
      </div>
      <div class="endpoint-badge">Parallel wall time: ${wallMs} ms</div>
    `;

    let payload = forecast;
    if (activeTab === "geocoding") payload = location.raw || location;
    if (activeTab === "air") {
      payload = airQuality || {
        notice: "Air Quality endpoint unavailable for this request.",
        error: telemetry.airQuality.error || null,
      };
    }

    $("json-viewer").textContent = JSON.stringify(payload, null, 2);
  }

  /**
   * Main dashboard render function driven by the fetched bundle and active unit.
   */
  function renderDashboard(bundle, unit, activeTab = "forecast") {
    const { location, forecast, airQuality, telemetry } = bundle;
    const cur = forecast.current;
    const daily = forecast.daily;
    const hourly = forecast.hourly;

    const wx = resolve(cur.weather_code, cur.is_day);
    document.body.setAttribute("data-theme", wx.theme);

    // Hero Section
    $("city-name").textContent = location.name;
    const regionParts = [location.admin1, location.country].filter(Boolean);
    $("region-name").textContent = regionParts.join(", ") || "Global Coordinates";
    $("local-time").textContent = `${formatLocalHeaderTime(forecast.timezone)} · ${forecast.timezone_abbreviation || forecast.timezone || "Local"}`;

    $("hero-icon").innerHTML = getIconSvg(cur.weather_code, cur.is_day, true);
    $("current-temp").textContent = Helpers.formatTemp(cur.temperature_2m, unit);
    $("current-unit").textContent = `°${unit}`;
    $("weather-condition").textContent = wx.label;
    $("feels-like").textContent = Helpers.formatTemp(cur.apparent_temperature, unit, true);

    const todayMax = daily.temperature_2m_max[0];
    const todayMin = daily.temperature_2m_min[0];
    $("high-low").textContent = `${Helpers.formatTemp(todayMax, unit, true)} / ${Helpers.formatTemp(todayMin, unit, true)}`;

    const usAqi = airQuality && airQuality.current ? airQuality.current.us_aqi : null;
    const aqiInfo = Helpers.describeAqi(usAqi);
    const aqiEl = $("aqi-value");
    aqiEl.textContent = aqiInfo.label;
    aqiEl.style.color = aqiInfo.color;

    $("coordinates-text").textContent = `Lat ${location.latitude.toFixed(3)}, Lon ${location.longitude.toFixed(3)}`;
    $("last-updated").textContent = `Updated ${telemetry.fetchedAt.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })}`;

    // Metrics Section
    $("elevation-badge").textContent =
      typeof location.elevation === "number" ? `Elevation ${location.elevation} m` : "Live Telemetry";

    const humidity = Math.round(cur.relative_humidity_2m);
    $("humidity-value").textContent = humidity;
    $("humidity-bar").style.width = `${Math.min(Math.max(humidity, 0), 100)}%`;
    $("humidity-desc").textContent = Helpers.describeHumidity(humidity);

    const wind = Helpers.formatWind(cur.wind_speed_10m, unit);
    const gusts = Helpers.formatWind(cur.wind_gusts_10m || 0, unit);
    const windDeg = cur.wind_direction_10m || 0;
    $("wind-value").textContent = wind.value;
    $("wind-unit").textContent = wind.label;
    $("wind-arrow").style.transform = `rotate(${windDeg}deg)`;
    $("wind-dir-text").textContent = `${Helpers.degreesToCompass(windDeg)} (${Math.round(windDeg)}°)`;
    $("wind-gusts").textContent = `Gusts ${gusts.value} ${gusts.label}`;

    const pressure = Math.round(cur.surface_pressure);
    $("pressure-value").textContent = pressure;
    const pressurePct = ((pressure - 970) / (1050 - 970)) * 100;
    $("pressure-bar").style.width = `${Math.min(Math.max(pressurePct, 4), 100)}%`;
    $("pressure-desc").textContent = Helpers.describePressure(pressure);

    const uvMax = daily.uv_index_max && typeof daily.uv_index_max[0] === "number" ? daily.uv_index_max[0] : 0;
    $("uv-value").textContent = uvMax.toFixed(1);
    $("uv-bar").style.width = `${Math.min((uvMax / 11) * 100, 100)}%`;
    $("uv-desc").textContent = Helpers.describeUV(uvMax);

    const cloud = Math.round(cur.cloud_cover || 0);
    $("cloud-value").textContent = cloud;
    $("cloud-bar").style.width = `${Math.min(Math.max(cloud, 0), 100)}%`;
    $("precip-desc").textContent = `Precip: ${cur.precipitation ?? 0} mm`;

    $("sunrise-time").textContent = formatClockTime(daily.sunrise[0]);
    $("sunset-time").textContent = formatClockTime(daily.sunset[0]);
    $("daylight-duration").textContent = formatDaylight(daily.sunrise[0], daily.sunset[0]);

    // Hourly Forecast (Next 24 Hours)
    $("timezone-badge").textContent = forecast.timezone || "Local Time";
    const startIdx = findCurrentHourIndex(hourly.time, cur.time);
    const hourlySlice = [];
    for (let i = startIdx; i < Math.min(startIdx + 24, hourly.time.length); i++) {
      hourlySlice.push({
        time: hourly.time[i],
        label: formatHourLabel(hourly.time[i], i === startIdx),
        tempC: hourly.temperature_2m[i],
        precipProb: hourly.precipitation_probability ? hourly.precipitation_probability[i] || 0 : 0,
        windKmh: hourly.wind_speed_10m ? hourly.wind_speed_10m[i] || 0 : 0,
        code: hourly.weather_code ? hourly.weather_code[i] : 0,
        isDay: hourly.is_day ? hourly.is_day[i] : cur.is_day,
        isNow: i === startIdx,
      });
    }

    renderHourlyChart(hourlySlice, unit);

    const strip = $("hourly-strip");
    strip.innerHTML = "";
    hourlySlice.forEach((item) => {
      const card = document.createElement("div");
      card.className = `hour-pill${item.isNow ? " now" : ""}`;
      card.setAttribute("role", "listitem");
      card.innerHTML = `
        <span class="hour-time">${escapeHtml(item.label)}</span>
        <div class="hour-icon">${getIconSvg(item.code, item.isDay, false)}</div>
        <span class="hour-temp">${Helpers.formatTemp(item.tempC, unit, true)}</span>
        <span class="hour-rain">${item.precipProb > 0 ? `${item.precipProb}%` : "0%"}</span>
      `;
      strip.appendChild(card);
    });

    // 7-Day Daily Forecast
    const weekMin = Math.min(...daily.temperature_2m_min);
    const weekMax = Math.max(...daily.temperature_2m_max);
    const weekSpan = Math.max(weekMax - weekMin, 1);

    const dailyList = $("daily-list");
    dailyList.innerHTML = "";
    daily.time.forEach((dateIso, i) => {
      const minC = daily.temperature_2m_min[i];
      const maxC = daily.temperature_2m_max[i];
      const rainProb = daily.precipitation_probability_max ? daily.precipitation_probability_max[i] || 0 : 0;
      const leftPct = ((minC - weekMin) / weekSpan) * 100;
      const widthPct = Math.max(((maxC - minC) / weekSpan) * 100, 8);

      const li = document.createElement("li");
      li.className = `daily-row${i === 0 ? " today" : ""}`;
      li.innerHTML = `
        <span class="daily-name">${escapeHtml(formatDayName(dateIso, i))}</span>
        <div class="daily-icon">${getIconSvg(daily.weather_code[i], 1, false)}</div>
        <span class="daily-precip">${rainProb > 0 ? `${rainProb}%` : ""}</span>
        <div class="daily-range">
          <span class="range-min">${Helpers.formatTemp(minC, unit)}°</span>
          <div class="range-track">
            <div class="range-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%"></div>
          </div>
          <span class="range-max">${Helpers.formatTemp(maxC, unit)}°</span>
        </div>
      `;
      dailyList.appendChild(li);
    });

    // API Response Inspector
    renderInspector(bundle, activeTab);

    // Reveal Dashboard & re-enable controls
    setLoading(false);
    $("dashboard-content").hidden = false;
    setNetworkStatus("online", airQuality ? "Live · API Connected" : "Live · AQI Degraded");
  }

  return {
    $,
    setNetworkStatus,
    setLoading,
    showError,
    hideError,
    renderQuickCities,
    renderSuggestions,
    hideSuggestions,
    renderInspector,
    renderDashboard,
  };
})();
