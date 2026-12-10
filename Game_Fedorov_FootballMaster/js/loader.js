(function () {
    "use strict";

    const FADE_MS = 350;
    const MIN_SHOW_MS = 250;
    const TIMEOUT_MS = 10000;

    function preloadImage(src) {
        return new Promise(function (resolve) {
            const img = new Image();
            img.onload = function () { resolve(src); };
            img.onerror = function () { resolve(src); };
            img.src = src;
        });
    }

    function getImageList() {
        const el = document.getElementById("page-loader");
        const data = el && el.dataset ? el.dataset.preload : "";
        if (!data) return [];
        return data.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    }

    function hideLoader() {
        const el = document.getElementById("page-loader");
        if (!el || el.classList.contains("is-hidden")) return;
        el.classList.add("is-hidden");
        el.setAttribute("aria-busy", "false");
        setTimeout(function () { el.style.display = "none"; }, FADE_MS);
    }

    const startedAt = Date.now();
    const images = getImageList();
    const allLoaded = Promise.all(images.map(preloadImage));
    const timeout = new Promise(function (resolve) { setTimeout(resolve, TIMEOUT_MS); });

    window.__pageReady = Promise.race([allLoaded, timeout]).then(function () {
        const wait = Math.max(0, MIN_SHOW_MS - (Date.now() - startedAt));
        return new Promise(function (resolve) {
            setTimeout(function () {
                hideLoader();
                resolve();
            }, wait);
        });
    });
})();