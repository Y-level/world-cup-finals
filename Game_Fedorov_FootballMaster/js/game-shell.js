(function () {
    "use strict";

    const playerName = document.getElementById("game-player-name");
    const difficultyLabel = document.getElementById("game-difficulty");

    if (!window.GameStorage) {
        window.location.replace("../index.html");
        return;
    }

    const session = window.GameStorage.getSession();
    if (!session || !session.name) {
        window.location.replace("../index.html");
        return;
    }

    playerName.textContent = session.name;
    difficultyLabel.textContent = session.difficultyLabel || "Обычный";
})();
