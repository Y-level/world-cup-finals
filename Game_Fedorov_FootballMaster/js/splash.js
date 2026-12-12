(function () {
    "use strict";

    const form = document.getElementById("login-form");
    if (!form) return;

    const nameInput = document.getElementById("player-name");
    const difficultySelect = document.getElementById("difficulty");
    const nameError = document.getElementById("name-error");
    const difficultyHint = document.getElementById("difficulty-hint");
    const formError = document.getElementById("form-error");
    const modeSelect = document.getElementById("game-mode");
    const playerNameLabel = document.querySelector('label[for="player-name"]');
    const player2Field = document.getElementById("player2-field");
    const player2Input = document.getElementById("player2-name");
    const player2Error = document.getElementById("player2-error");
    const difficultyField = document.getElementById("difficulty-field");

    const DIFFICULTIES = {
        easy: {
            label: "Легкий",
            timeLimitSeconds: 60,
            scoreMultiplier: 1,
            hint: "60 секунд; Ворота шире. Вратарь медленнее"
        },
        normal: {
            label: "Обычный",
            timeLimitSeconds: 40,
            scoreMultiplier: 1.5,
            hint: "40 секунд; множитель очков x1,5. Стандартные ворота"
        },
        hard: {
            label: "Сложный",
            timeLimitSeconds: 25,
            scoreMultiplier: 2,
            hint: "25 секунд; множитель очков x2. Ворота уже, вратарь быстрее"
        }
    };

    function isValidName(value) {
        const normalized = String(value || "").trim().replace(/\s+/g, " ");
        return normalized.length >= 2 && normalized.length <= 20;
    }

    function showNameError(show) {
        nameInput.classList.toggle("invalid", show);
        nameInput.setAttribute("aria-invalid", show ? "true" : "false");
        nameError.hidden = !show;
    }

    function updateDifficultyHint() {
        const settings = DIFFICULTIES[difficultySelect.value];
        const isMatch = modeSelect && modeSelect.value === "match1v1";
        difficultyHint.textContent = isMatch
            ? "2 игрока на одной клавиатуре · 120 секунд."
            : settings ? settings.hint : "";
    }

    function updateModeFields() {
        const isMatch = modeSelect && modeSelect.value === "match1v1";
        player2Field.hidden = !isMatch;
        if (difficultyField) difficultyField.hidden = Boolean(isMatch);
        player2Input.required = Boolean(isMatch);
        playerNameLabel.textContent = isMatch ? "Имя игрока 1" : "Имя игрока";
        if (!isMatch) {
            player2Error.hidden = true;
            player2Input.classList.remove("invalid");
            player2Input.setAttribute("aria-invalid", "false");
        }
        updateDifficultyHint();
    }

    function showPlayer2Error(show) {
        player2Input.classList.toggle("invalid", show);
        player2Input.setAttribute("aria-invalid", show ? "true" : "false");
        player2Error.hidden = !show;
    }

    function hideFormError() {
        formError.hidden = true;
    }

    try {
        const previousSession = window.GameStorage && window.GameStorage.getSession();
        if (previousSession) {
            if (typeof previousSession.name === "string") {
                nameInput.value = previousSession.name;
            }
            if (DIFFICULTIES[previousSession.difficulty]) {
                difficultySelect.value = previousSession.difficulty;
            }
            if (modeSelect && previousSession.mode) {
                modeSelect.value = previousSession.mode;
            }
            if (typeof previousSession.player2Name === "string") {
                player2Input.value = previousSession.player2Name;
            }
        }
    } catch (error) {
        nameInput.value = "";
    }

    updateModeFields();
    difficultySelect.addEventListener("change", updateDifficultyHint);
    if (modeSelect) modeSelect.addEventListener("change", updateModeFields);

    nameInput.addEventListener("input", function () {
        if (isValidName(nameInput.value)) showNameError(false);
        hideFormError();
    });

    player2Input.addEventListener("input", function () {
        if (isValidName(player2Input.value)) showPlayer2Error(false);
        hideFormError();
    });

    form.addEventListener("submit", function (event) {
        event.preventDefault();
        hideFormError();

        const name = nameInput.value.trim().replace(/\s+/g, " ");
        const difficulty = difficultySelect.value;
        const settings = DIFFICULTIES[difficulty];
        const mode = modeSelect ? modeSelect.value : "penalty";
        const modeLabel = modeSelect ? modeSelect.options[modeSelect.selectedIndex].text : "Пенальти";
        const player2Name = player2Input.value.trim().replace(/\s+/g, " ");

        if (!isValidName(name)) {
            showNameError(true);
            nameInput.focus();
            return;
        }

        showNameError(false);

        if (mode === "match1v1" && (!isValidName(player2Name) || player2Name.toLocaleLowerCase("ru-RU") === name.toLocaleLowerCase("ru-RU"))) {
            player2Error.textContent = isValidName(player2Name)
                ? "У игроков должны быть разные имена"
                : "Введи имя второго игрока длиной от 2 до 20 символов";
            showPlayer2Error(true);
            player2Input.focus();
            return;
        }

        player2Error.textContent = "Введи имя второго игрока длиной от 2 до 20 символов";
        showPlayer2Error(false);

        if (!settings) {
            formError.textContent = "Выбери один из доступных уровней сложности";
            formError.hidden = false;
            return;
        }

        if (!window.GameStorage || typeof window.GameStorage.saveSession !== "function") {
            formError.textContent = "Не удалось подключить модуль сохранения. Проверь файл js/storage.js";
            formError.hidden = false;
            return;
        }

        const session = {
            name: name,
            player2Name: mode === "match1v1" ? player2Name : "",
            mode: mode,
            modeLabel: modeLabel,
            difficulty: difficulty,
            difficultyLabel: settings.label,
            startedAt: new Date().toISOString(),
            level: 1,
            currentRound: 1,
            roundsPerLevel: 4,
            score: 0,
            timeLimitSeconds: settings.timeLimitSeconds,
            scoreMultiplier: settings.scoreMultiplier,
            history: [],
            completedLevels: [],
            status: "in-progress"
        };

        try {
            const saved = window.GameStorage.saveSession(session);
            if (!saved) {
                formError.hidden = false;
                return;
            }
            window.location.href = "./game.html";
        } catch (error) {
            formError.hidden = false;
        }
    });
})();