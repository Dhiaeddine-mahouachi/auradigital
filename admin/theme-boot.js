/* Applies the saved admin theme before first paint (external file: CSP forbids inline scripts). */
(() => {
  let saved = "system";
  try { saved = localStorage.getItem("aura-admin-theme") || "system"; } catch { /* storage blocked */ }
  const dark = saved === "dark" || (saved === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.themePref = saved;
})();
