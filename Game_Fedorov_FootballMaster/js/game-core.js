(function () {
    "use strict";

    function requireSession(mode) {
        const session = window.GameStorage && window.GameStorage.getSession();
        if (!session || !session.name) return null;
        if (mode && session.mode !== mode) return null;
        return session;
    }

    function redirectToStart() {
        location.replace("./index.html");
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function setText(id, value) {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    function makeFinishGame(config) {
        let saving = false;
        return function () {
            if (saving) return;
            saving = true;
            const button = document.getElementById("finishGameBtn");
            if (button) button.disabled = true;
            const session = config.session;
            const result = {
                name: session.name,
                mode: config.mode,
                modeLabel: session.modeLabel || config.modeLabel,
                score: config.getScore(),
                difficulty: config.getDifficulty(),
                difficultyLabel: session.difficultyLabel || config.getDifficulty(),
                completedLevels: config.getCompletedLevels(),
                completedAt: new Date().toISOString()
            };
            try {
                window.GameStorage.addResult(result);
                session.status = "finished";
                window.GameStorage.saveSession(session);
                location.href = "./index.html";
            } catch (_) {
                saving = false;
                if (button) button.disabled = false;
                setText("resultText", "Не удалось сохранить результат. Проверь доступ к сохранению данных сайта.");
            }
        };
    }

    function restartSamePlayer(session) {
        Object.assign(session, {
            level: 1,
            score: 0,
            currentRound: 1,
            completedLevels: [],
            history: []
        });
        if (!window.GameStorage.saveSession(session)) {
            setText("resultText", "Не удалось начать новую игру. Проверь доступ к сохранению данных сайта.");
            return;
        }
        location.href = "./game.html";
    }

    window.GameCore = {
        requireSession,
        redirectToStart,
        clamp,
        setText,
        makeFinishGame,
        restartSamePlayer
    };

    window.GameSounds = {
        play: function (name) {
            const sounds = {
                goal: "./assets/audio/goal.mp3",
                safe: "./assets/audio/safe.mp3",
                miss: "./assets/audio/miss.mp3"
            };

            if (!sounds[name]) return;

            const audio = new Audio(sounds[name]);
            audio.volume = 0.8;
            audio.play().catch(function (error) {
                console.warn("Не удалось воспроизвести звук:", error);
            });
        }
    };
})();