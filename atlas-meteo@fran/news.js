/*
 * Atlas Meteo — notes de version, de la plus récente à la plus ancienne.
 * À compléter à chaque nouvelle version : la première doit être celle de metadata.json.
 * Chaque ligne commence par son type : "new" (nouveau), "improved" (amélioré) ou "fixed" (corrigé).
 */

const N_ = s => s;      // texte à traduire, traduit à l'affichage

const NEWS = [
    { version: "1.9", date: "2026-12-24", title: N_("Every country on the map"), notes: [
        ["new", N_("Click anywhere on the globe to see the forecast there, in any country.")],
        ["improved", N_("The globe moves straight to the chosen city and zooms in on it.")],
        ["improved", N_("No more umbrella in the panel when it is already raining: the weather icon shows it.")],
        ["fixed", N_("Texts no longer overlap when the page scrolls on a small screen.")],
    ] },
    { version: "1.8", date: "2026-12-24", title: N_("Tooltips"), notes: [
        ["new", N_("Hover over a weather icon or the confidence bars to see what they mean.")],
    ] },
    { version: "1.7", date: "2026-12-24", title: N_("Colour themes"), notes: [
        ["new", N_("Eight colour themes, including two light ones: click the palette next to the size slider.")],
    ] },
    { version: "1.6", date: "2026-12-24", title: N_("Release notes"), notes: [
        ["new", N_("Release notes: click the version number to see what has changed.")],
        ["improved", N_("Brighter size slider, easier to spot and to grab.")],
    ] },
    { version: "1.5", date: "2026-12-24", title: N_("The window at your size"), notes: [
        ["new", N_("Three window sizes: compact, medium and full, with the slider at the bottom right.")],
        ["new", N_("Compact view: current weather, rain in the next hour and the next 5 days at a glance.")],
    ] },
    { version: "1.4", date: "2026-12-24", title: N_("More reliable, everywhere"), notes: [
        ["new", N_("“Report a problem” page: it prepares a report for GitHub, without your places or searches.")],
        ["improved", N_("Better display on small screens and on Cinnamon 6.0.")],
        ["fixed", N_("The window closes properly when the applet is removed from the panel.")],
    ] },
    { version: "1.3", date: "2026-12-24", title: N_("Six languages"), notes: [
        ["new", N_("German, Spanish, Italian and Portuguese, in addition to English and French.")],
        ["fixed", N_("Cinnamon could crash when the map was closed right after being opened.")],
    ] },
    { version: "1.2", date: "2026-12-24", title: N_("Official warnings and your units"), notes: [
        ["new", N_("Official weather warnings in Europe and the United States.")],
        ["new", N_("Choice of units and time format, according to your region by default.")],
        ["new", N_("Keyboard shortcut, weather in words and monochrome icon in the panel.")],
        ["improved", N_("Backup forecast from MET Norway, and refresh as soon as the network is back.")],
    ] },
    { version: "1.1", date: "2026-12-24", title: N_("The world on a globe"), notes: [
        ["new", N_("Animated globe and weather of the main cities worldwide.")],
        ["new", N_("New name, Atlas Meteo, and new logo.")],
    ] },
    { version: "1.0", date: "2026-12-14", title: N_("First version"), notes: [
        ["new", N_("15-day forecast, rain in the next hour, confidence index and map of France.")],
    ] },
];

const TYPES = { new: N_("New"), improved: N_("Improved"), fixed: N_("Fixed") };

module.exports = { NEWS, TYPES };
