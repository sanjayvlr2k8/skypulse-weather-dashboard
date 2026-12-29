/**
 * WMO Weather interpretation codes mapped to labels, visual themes,
 * and crisp inline SVG iconography (works offline and over file://).
 */
window.WeatherCodes = (function () {
  "use strict";

  const CODE_MAP = {
    0: { label: "Clear sky", icon: "clear", themeDay: "clear-day", themeNight: "clear-night" },
    1: { label: "Mainly clear", icon: "mainly-clear", themeDay: "clear-day", themeNight: "clear-night" },
    2: { label: "Partly cloudy", icon: "partly-cloudy", themeDay: "clear-day", themeNight: "clear-night" },
    3: { label: "Overcast", icon: "cloudy", themeDay: "cloudy", themeNight: "cloudy" },
    45: { label: "Fog", icon: "fog", themeDay: "cloudy", themeNight: "cloudy" },
    48: { label: "Depositing rime fog", icon: "fog", themeDay: "cloudy", themeNight: "cloudy" },
    51: { label: "Light drizzle", icon: "drizzle", themeDay: "rain", themeNight: "rain" },
    53: { label: "Moderate drizzle", icon: "drizzle", themeDay: "rain", themeNight: "rain" },
    55: { label: "Dense drizzle", icon: "drizzle", themeDay: "rain", themeNight: "rain" },
    56: { label: "Light freezing drizzle", icon: "snow", themeDay: "snow", themeNight: "snow" },
    57: { label: "Dense freezing drizzle", icon: "snow", themeDay: "snow", themeNight: "snow" },
    61: { label: "Slight rain", icon: "rain", themeDay: "rain", themeNight: "rain" },
    63: { label: "Moderate rain", icon: "rain", themeDay: "rain", themeNight: "rain" },
    65: { label: "Heavy rain", icon: "heavy-rain", themeDay: "rain", themeNight: "rain" },
    66: { label: "Light freezing rain", icon: "snow", themeDay: "snow", themeNight: "snow" },
    67: { label: "Heavy freezing rain", icon: "snow", themeDay: "snow", themeNight: "snow" },
    71: { label: "Slight snow fall", icon: "snow", themeDay: "snow", themeNight: "snow" },
    73: { label: "Moderate snow fall", icon: "snow", themeDay: "snow", themeNight: "snow" },
    75: { label: "Heavy snow fall", icon: "snow", themeDay: "snow", themeNight: "snow" },
    77: { label: "Snow grains", icon: "snow", themeDay: "snow", themeNight: "snow" },
    80: { label: "Slight rain showers", icon: "rain", themeDay: "rain", themeNight: "rain" },
    81: { label: "Moderate rain showers", icon: "rain", themeDay: "rain", themeNight: "rain" },
    82: { label: "Violent rain showers", icon: "heavy-rain", themeDay: "storm", themeNight: "storm" },
    85: { label: "Slight snow showers", icon: "snow", themeDay: "snow", themeNight: "snow" },
    86: { label: "Heavy snow showers", icon: "snow", themeDay: "snow", themeNight: "snow" },
    95: { label: "Thunderstorm", icon: "storm", themeDay: "storm", themeNight: "storm" },
    96: { label: "Thunderstorm with hail", icon: "storm", themeDay: "storm", themeNight: "storm" },
    99: { label: "Severe thunderstorm with hail", icon: "storm", themeDay: "storm", themeNight: "storm" },
  };

  function resolve(code, isDay = 1) {
    const entry = CODE_MAP[code] || {
      label: "Variable conditions",
      icon: "partly-cloudy",
      themeDay: "cloudy",
      themeNight: "clear-night",
    };
    const daytime = Number(isDay) === 1;
    return {
      label: entry.label,
      icon: entry.icon,
      theme: daytime ? entry.themeDay : entry.themeNight,
      isDay: daytime,
    };
  }

  function svgSun(cx = 32, cy = 32, r = 12, animated = true) {
    return `
      <g class="${animated ? "wx-spin" : ""}" style="transform-origin:${cx}px ${cy}px">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#fbbf24"/>
        <g stroke="#fbbf24" stroke-width="2.8" stroke-linecap="round">
          <line x1="${cx}" y1="${cy - r - 9}" x2="${cx}" y2="${cy - r - 4}"/>
          <line x1="${cx}" y1="${cy + r + 4}" x2="${cx}" y2="${cy + r + 9}"/>
          <line x1="${cx - r - 9}" y1="${cy}" x2="${cx - r - 4}" y2="${cy}"/>
          <line x1="${cx + r + 4}" y1="${cy}" x2="${cx + r + 9}" y2="${cy}"/>
          <line x1="${cx - r * 0.72 - 6}" y1="${cy - r * 0.72 - 6}" x2="${cx - r * 0.72 - 2.5}" y2="${cy - r * 0.72 - 2.5}"/>
          <line x1="${cx + r * 0.72 + 2.5}" y1="${cy + r * 0.72 + 2.5}" x2="${cx + r * 0.72 + 6}" y2="${cy + r * 0.72 + 6}"/>
          <line x1="${cx + r * 0.72 + 2.5}" y1="${cy - r * 0.72 - 2.5}" x2="${cx + r * 0.72 + 6}" y2="${cy - r * 0.72 - 6}"/>
          <line x1="${cx - r * 0.72 - 6}" y1="${cy + r * 0.72 + 6}" x2="${cx - r * 0.72 - 2.5}" y2="${cy + r * 0.72 + 2.5}"/>
        </g>
      </g>`;
  }

  function svgMoon(cx = 32, cy = 32) {
    return `
      <g class="wx-float">
        <path d="M${cx + 8} ${cy - 14}A16 16 0 1 0 ${cx + 15} ${cy + 9}A12 12 0 1 1 ${cx + 8} ${cy - 14}Z" fill="#e2e8f0"/>
        <circle cx="${cx + 14}" cy="${cy - 8}" r="1.8" fill="#a5b4fc"/>
        <circle cx="${cx + 20}" cy="${cy}" r="1.2" fill="#e2e8f0"/>
      </g>`;
  }

  function svgCloud(fill = "#e2e8f0", yShift = 0, animated = true) {
    return `
      <g class="${animated ? "wx-float" : ""}" transform="translate(0,${yShift})">
        <path d="M18 44h28a10 10 0 0 0 1.4-19.9A13 13 0 0 0 22.8 21a10 10 0 0 0-4.8 23Z" fill="${fill}"/>
      </g>`;
  }

  function getIconSvg(code, isDay = 1, animate = true) {
    const info = resolve(code, isDay);
    let inner = "";

    switch (info.icon) {
      case "clear":
        inner = info.isDay ? svgSun(32, 32, 12, animate) : svgMoon(32, 32);
        break;
      case "mainly-clear":
      case "partly-cloudy":
        inner = info.isDay
          ? `${svgSun(24, 24, 9, animate)}${svgCloud("#f1f5f9", 2, animate)}`
          : `${svgMoon(24, 22)}${svgCloud("#cbd5e1", 3, animate)}`;
        break;
      case "cloudy":
        inner = `${svgCloud("#94a3b8", -5, false)}${svgCloud("#cbd5e1", 3, animate)}`;
        break;
      case "fog":
        inner = `
          ${svgCloud("#cbd5e1", -4, animate)}
          <g stroke="#94a3b8" stroke-width="3" stroke-linecap="round">
            <line x1="14" y1="47" x2="50" y2="47"/>
            <line x1="18" y1="53" x2="46" y2="53"/>
          </g>`;
        break;
      case "drizzle":
      case "rain":
        inner = `
          ${svgCloud("#cbd5e1", -5, animate)}
          <g stroke="#38bdf8" stroke-width="2.8" stroke-linecap="round">
            <line class="wx-drop" x1="22" y1="43" x2="19" y2="50"/>
            <line class="wx-drop" x1="33" y1="43" x2="30" y2="50"/>
            <line class="wx-drop" x1="44" y1="43" x2="41" y2="50"/>
          </g>`;
        break;
      case "heavy-rain":
        inner = `
          ${svgCloud("#94a3b8", -5, animate)}
          <g stroke="#0ea5e9" stroke-width="3" stroke-linecap="round">
            <line class="wx-drop" x1="20" y1="42" x2="16" y2="53"/>
            <line class="wx-drop" x1="31" y1="42" x2="27" y2="54"/>
            <line class="wx-drop" x1="42" y1="42" x2="38" y2="53"/>
          </g>`;
        break;
      case "snow":
        inner = `
          ${svgCloud("#e2e8f0", -5, animate)}
          <g fill="#bae6fd">
            <circle class="wx-drop" cx="22" cy="46" r="2.6"/>
            <circle class="wx-drop" cx="32" cy="48" r="2.6"/>
            <circle class="wx-drop" cx="42" cy="46" r="2.6"/>
          </g>`;
        break;
      case "storm":
        inner = `
          ${svgCloud("#64748b", -6, animate)}
          <polygon points="34,37 24,50 32,50 28,60 41,45 33,45" fill="#fbbf24"/>`;
        break;
      default:
        inner = svgSun(32, 32, 12, animate);
    }

    return `<svg viewBox="0 0 64 64" aria-hidden="true">${inner}</svg>`;
  }

  return { resolve, getIconSvg };
})();
