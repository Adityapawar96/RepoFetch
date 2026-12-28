(function () {
  try {
    var saved = localStorage.getItem("repofetch-theme");
    var theme = saved === "dark" ? "dark" : "light";
    var root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(theme);
    root.style.colorScheme = theme;
  } catch (e) {
    document.documentElement.classList.add("light");
  }
})();
