(function () {
    "use strict";

    const PREFIX = "footballMaster.";
    const PLAYERS_KEY = PREFIX + "players";
    const SESSION_KEY = PREFIX + "session";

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

    function addResult(result) {
        const players = getPlayers();
        players.push(result);
        players.sort(function (a, b) {
            return Number(b.score || 0) - Number(a.score || 0);
        });
        if (players.length > 50) players.length = 50;
        savePlayers(players);
        return players;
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
        if (Number.isNaN(date.getTime())) return String(iso);
        const day = String(date.getDate()).padStart(2, "0");
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const year = date.getFullYear();
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");
        return day + "." + month + "." + year + " " + hours + ":" + minutes;
    }

    window.GameStorage = {
        getPlayers: getPlayers,
        savePlayers: savePlayers,
        addResult: addResult,
        getSession: getSession,
        saveSession: saveSession,
        clearSession: clearSession,
        formatDate: formatDate
    };
})();
