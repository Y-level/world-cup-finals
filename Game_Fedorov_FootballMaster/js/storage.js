(function () {
    "use strict";

    const PREFIX = "footballMaster.";
    const PLAYERS_KEY = PREFIX + "players";
    const SESSION_KEY = PREFIX + "session";
    const VALID_MODES = ["penalty", "goalkeeper", "match1v1"];
    const RATING_MODES = ["penalty", "goalkeeper"];

    const MODE_LABELS = {
        penalty: "Пенальти",
        goalkeeper: "Вратарь",
        match1v1: "Матч 1 на 1"
    };

    const DIFFICULTY_LABELS = {
        easy: "Легкий",
        normal: "Обычный",
        hard: "Сложный"
    };

    function safeGet(key) {
        try {
            return localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    function safeSet(key, value) {
        try {
            localStorage.setItem(key, value);
            return true;
        } catch (error) {
            return false;
        }
    }

    function safeRemove(key) {
        try {
            localStorage.removeItem(key);
        } catch (error) {
            return false;
        }
        return true;
    }

    function readJSON(key, fallback) {
        const raw = safeGet(key);
        if (!raw) return fallback;

        try {
            return JSON.parse(raw);
        } catch (error) {
            return fallback;
        }
    }

    function writeJSON(key, value) {
        return safeSet(key, JSON.stringify(value));
    }

    function getPlayers() {
        const list = readJSON(PLAYERS_KEY, []);
        return Array.isArray(list) ? list : [];
    }

    function savePlayers(players) {
        return writeJSON(PLAYERS_KEY, players);
    }

    function normalizeName(value) {
        return String(value || "")
            .trim()
            .replace(/\s+/g, " ")
            .normalize("NFKC");
    }

    function nameKey(value) {
        return normalizeName(value).toLocaleLowerCase("ru-RU");
    }

    function normalizeMode(value) {
        return VALID_MODES.includes(value) ? value : "penalty";
    }

    function getModeLabel(value) {
        return MODE_LABELS[normalizeMode(value)] || "";
    }

    function getDifficultyLabel(value) {
        return DIFFICULTY_LABELS[value] || "";
    }

    function isRatingMode(value) {
        return RATING_MODES.includes(value);
    }

    function normalizeResult(result) {
        if (!result || typeof result !== "object") return null;

        const name = normalizeName(result.name);
        if (!name) return null;

        return Object.assign({}, result, {
            name: name,
            mode: normalizeMode(result.mode),
            modeLabel: result.modeLabel || getModeLabel(result.mode) || result.mode || "",
            difficultyLabel: result.difficultyLabel || getDifficultyLabel(result.difficulty) || result.difficulty || "",
            score: Number.isFinite(Number(result.score)) ? Number(result.score) : 0,
            completedLevels: Math.max(0, Number(result.completedLevels) || 0)
        });
    }

    function resultTime(result) {
        const value = new Date(result.completedAt || 0).getTime();
        return Number.isFinite(value) ? value : 0;
    }

    function isBetterResult(candidate, current) {
        const candidateScore = Number(candidate.score) || 0;
        const currentScore = Number(current.score) || 0;
        if (candidateScore !== currentScore) return candidateScore > currentScore;

        const candidateLevels = Number(candidate.completedLevels) || 0;
        const currentLevels = Number(current.completedLevels) || 0;
        if (candidateLevels !== currentLevels) return candidateLevels > currentLevels;

        return resultTime(candidate) > resultTime(current);
    }

    function buildLeaderboard(records, mode) {
        const selectedMode = !mode || mode === "all" ? null : normalizeMode(mode);
        const bestByPlayer = new Map();

        records.forEach(function (rawResult) {
            const result = normalizeResult(rawResult);
            if (!result) return;
            if (!isRatingMode(result.mode)) return;
            if (selectedMode && result.mode !== selectedMode) return;

            const key = result.mode + "::" + nameKey(result.name);
            const current = bestByPlayer.get(key);

            if (!current || isBetterResult(result, current)) {
                bestByPlayer.set(key, result);
            }
        });

        return Array.from(bestByPlayer.values()).sort(function (a, b) {
            const scoreDifference = (Number(b.score) || 0) - (Number(a.score) || 0);
            if (scoreDifference) return scoreDifference;

            const levelDifference = (Number(b.completedLevels) || 0) - (Number(a.completedLevels) || 0);
            if (levelDifference) return levelDifference;

            const nameDifference = a.name.localeCompare(b.name, "ru");
            if (nameDifference) return nameDifference;

            return resultTime(b) - resultTime(a);
        });
    }

    function getLeaderboard(mode) {
        return buildLeaderboard(getPlayers(), mode);
    }

    function addResult(result) {
        const normalized = normalizeResult(result);
        if (!normalized) return null;
        if (!isRatingMode(normalized.mode)) return null;

        const existing = getPlayers();
        const merged = existing
            .filter(function (item) {
                const normalizedItem = normalizeResult(item);
                return normalizedItem && !isRatingMode(normalizedItem.mode);
            })
            .concat(existing.filter(function (item) {
                const normalizedItem = normalizeResult(item);
                return normalizedItem && isRatingMode(normalizedItem.mode);
            }));

        const leaderboard = buildLeaderboard(merged.concat(normalized));
        const ratingKeys = new Set(leaderboard.map(function (item) {
            return item.mode + "::" + nameKey(item.name);
        }));
        const preservedNonRating = existing.filter(function (item) {
            const normalizedItem = normalizeResult(item);
            return normalizedItem && !isRatingMode(normalizedItem.mode);
        });
        const stored = preservedNonRating.concat(leaderboard);
        if (!savePlayers(stored)) return null;
        return leaderboard;
    }

    function getSession() {
        return readJSON(SESSION_KEY, null);
    }

    function saveSession(session) {
        return writeJSON(SESSION_KEY, session);
    }

    function clearSession() {
        safeRemove(SESSION_KEY);
    }

    function formatDate(iso) {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return String(iso || "-");

        const day = String(date.getDate()).padStart(2, "0");
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const year = date.getFullYear();
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");

        return day + "." + month + "." + year + " " + hours + ":" + minutes;
    }

    window.GameStorage = {
        getPlayers: getPlayers,
        getLeaderboard: getLeaderboard,
        savePlayers: savePlayers,
        addResult: addResult,
        getSession: getSession,
        saveSession: saveSession,
        clearSession: clearSession,
        formatDate: formatDate,
        getModeLabel: getModeLabel,
        getDifficultyLabel: getDifficultyLabel
    };
})();