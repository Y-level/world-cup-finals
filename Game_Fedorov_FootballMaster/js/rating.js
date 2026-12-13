(function () {
    "use strict";

    const MATCH_MODE = "match1v1";
    const RATING_MODES = ["penalty", "goalkeeper", MATCH_MODE];

    function getStorage() {
        const storage = window.GameStorage;
        if (!storage || typeof storage.getPlayers !== "function") {
            throw new Error("Модуль хранения результатов не загружен.");
        }
        return storage;
    }

    function isRatingRecord(record) {
        return Boolean(record) && RATING_MODES.includes(record.mode);
    }

    function matchScoreOf(record) {
        const matchScore = record && record.matchScore ? record.matchScore : {};
        const leftValue = matchScore.left != null ? matchScore.left : record && record.leftScore;
        const rightValue = matchScore.right != null ? matchScore.right : record && record.rightScore;
        return {
            left: Number(leftValue) || 0,
            right: Number(rightValue) || 0
        };
    }

    function leftPlayerName(record) {
        return (record && record.name) || "Игрок 1";
    }

    function rightPlayerName(record) {
        return (record && (record.player2Name || record.opponentName)) || "Игрок 2";
    }

    function winnerOf(record) {
        const score = matchScoreOf(record);
        if (score.left === score.right) {
            return { side: "draw", name: "Ничья" };
        }
        return score.left > score.right
            ? { side: "left", name: leftPlayerName(record) }
            : { side: "right", name: rightPlayerName(record) };
    }

    function dateValue(record) {
        const value = new Date(record && record.completedAt || 0).getTime();
        return Number.isFinite(value) ? value : 0;
    }

    function sortByDate(records) {
        return records.sort(function (a, b) {
            return dateValue(b) - dateValue(a);
        });
    }

    function createCell(value, className) {
        const cell = document.createElement("td");
        cell.textContent = value == null ? "-" : String(value);
        if (className) cell.className = className;
        return cell;
    }

    function createTable(headers) {
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        headers.forEach(function (header) {
            const th = document.createElement("th");
            th.scope = "col";
            th.textContent = header;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);
        table.appendChild(document.createElement("tbody"));
        return table;
    }

    function showEmpty(wrap, message) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = message;
        wrap.replaceChildren(empty);
    }

    function renderMatchTable(wrap, records, storage) {
        if (!records.length) {
            showEmpty(wrap, "Пока нет сыгранных матчей 1 на 1");
            return;
        }

        const table = createTable(["#", "Игрок 1", "Игрок 2", "Счет", "Победитель", "Дата"]);
        const body = table.querySelector("tbody");

        records.forEach(function (record, index) {
            const score = matchScoreOf(record);
            const winner = winnerOf(record);
            const row = document.createElement("tr");
            if (winner.side === "draw") row.classList.add("is-draw");

            row.appendChild(createCell(index + 1));
            row.appendChild(createCell(leftPlayerName(record)));
            row.appendChild(createCell(rightPlayerName(record)));
            row.appendChild(createCell(score.left + " : " + score.right));
            row.appendChild(createCell(winner.name, "rating-winner"));
            row.appendChild(createCell(storage.formatDate(record.completedAt)));
            body.appendChild(row);
        });

        wrap.replaceChildren(table);
    }

    function renderClassicTable(wrap, records, storage) {
        if (!records.length) {
            showEmpty(wrap, "Таблица пока пуста");
            return;
        }

        const table = createTable(["#", "Игрок", "Очки", "Режим", "Сложность", "Уровни", "Дата"]);
        const body = table.querySelector("tbody");

        records.forEach(function (record, index) {
            const row = document.createElement("tr");
            const values = [
                index + 1,
                record.name,
                record.score,
                record.modeLabel || storage.getModeLabel(record.mode) || record.mode,
                record.difficultyLabel || storage.getDifficultyLabel(record.difficulty) || record.difficulty,
                record.completedLevels || 0,
                storage.formatDate(record.completedAt)
            ];
            values.forEach(function (value) {
                row.appendChild(createCell(value));
            });
            body.appendChild(row);
        });

        wrap.replaceChildren(table);
    }

    function updateLastResult(element, records) {
        const last = sortByDate(records.slice())[0];
        if (!last) {
            element.textContent = "Пока нет завершенных игр. Сыграй первый матч!";
            return;
        }

        if (last.mode === MATCH_MODE) {
            const score = matchScoreOf(last);
            const winner = winnerOf(last);
            const outcome = winner.side === "draw" ? "Ничья." : "Победил " + winner.name + ".";
            element.textContent = "Последний сохраненный матч 1 на 1: " +
                leftPlayerName(last) + " " + score.left + " : " + score.right + " " +
                rightPlayerName(last) + ". " + outcome;
            return;
        }

        element.textContent = "Последний сохраненный результат: " +
            (last.name || "Игрок") + " - " + (Number(last.score) || 0) +
            " очков, пройдено уровней: " + (Number(last.completedLevels) || 0) + ".";
    }

    function initRating() {
        const filter = document.getElementById("mode-filter");
        const wrap = document.getElementById("table-wrap");
        const lastResult = document.getElementById("last-result");

        if (!filter || !wrap || !lastResult) return;

        try {
            const storage = getStorage();
            const allRecords = storage.getPlayers();
            const records = Array.isArray(allRecords) ? allRecords.filter(isRatingRecord) : [];

            updateLastResult(lastResult, records);

            Array.from(filter.options).forEach(function (option) {
                const label = storage.getModeLabel(option.value);
                if (label) option.textContent = label;
            });

            if (!RATING_MODES.includes(filter.value)) filter.value = "penalty";

            function render() {
                const mode = filter.value;
                if (mode === MATCH_MODE) {
                    const matches = records.filter(function (record) {
                        return record.mode === MATCH_MODE;
                    });
                    renderMatchTable(wrap, sortByDate(matches), storage);
                    return;
                }

                const leaderboard = typeof storage.getLeaderboard === "function"
                    ? storage.getLeaderboard(mode)
                    : [];
                const list = Array.isArray(leaderboard) ? leaderboard.slice() : [];
                list.sort(function (a, b) {
                    const scoreDifference = (Number(b.score) || 0) - (Number(a.score) || 0);
                    if (scoreDifference) return scoreDifference;

                    const levelDifference = (Number(b.completedLevels) || 0) - (Number(a.completedLevels) || 0);
                    if (levelDifference) return levelDifference;

                    const nameDifference = String(a.name || "").localeCompare(String(b.name || ""), "ru");
                    if (nameDifference) return nameDifference;
                    return dateValue(b) - dateValue(a);
                });
                renderClassicTable(wrap, list, storage);
            }

            filter.addEventListener("change", render);
            render();
        } catch (error) {
            console.error("Не удалось загрузить рейтинг:", error);
            lastResult.textContent = "Не удалось загрузить результаты игр.";
            showEmpty(wrap, "Проверь подключение js/storage.js и попробуй обновить страницу.");
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initRating, { once: true });
    } else {
        initRating();
    }
})();
