(function () {
    "use strict";

    const form = document.getElementById("login-form");
    if (!form) return;

    const nameInput = document.getElementById("player-name");
    const difficultySelect = document.getElementById("difficulty");
    const nameError = document.getElementById("name-error");
    const difficultyHint = document.getElementById("difficulty-hint");
    const formError = document.getElementById("form-error");

    const DIFFICULTIES = {
        easy: {
            label: "Легкий",
            timeLimitSeconds: 90,
            scoreMultiplier: 1,
            hint: "90 секунд на уровень; множитель очков x1. Мяч движется медленнее, допуск по силе удара шире"
        },
        normal: {
            label: "Обычный",
            timeLimitSeconds: 60,
            scoreMultiplier: 1.5,
            hint: "60 секунд на уровень; множитель очков x1,5. Сбалансированная скорость и точность"
        },
        hard: {
            label: "Сложный",
            timeLimitSeconds: 40,
            scoreMultiplier: 2,
            hint: "40 секунд на уровень; множитель очков x2. Мяч быстрее, допустимая погрешность меньше"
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
        difficultyHint.textContent = settings ? settings.hint : "";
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
        }
    } catch (error) {
        nameInput.value = "";
    }

    updateDifficultyHint();
    difficultySelect.addEventListener("change", updateDifficultyHint);

    nameInput.addEventListener("input", function () {
        if (isValidName(nameInput.value)) showNameError(false);
        hideFormError();
    });

    form.addEventListener("submit", function (event) {
        event.preventDefault();
        hideFormError();

        const name = nameInput.value.trim().replace(/\s+/g, " ");
        const difficulty = difficultySelect.value;
        const settings = DIFFICULTIES[difficulty];

        if (!isValidName(name)) {
            showNameError(true);
            nameInput.focus();
            return;
        }

        showNameError(false);

        if (!settings) {
            formError.textContent = "Выбери один из доступных уровней сложности.";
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
