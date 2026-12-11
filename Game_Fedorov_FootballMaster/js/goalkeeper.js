(function () {
    "use strict";

    window.bootGoalkeeperGame = function () {
        const $ = (id) => document.getElementById(id);
        const session = window.GameStorage && window.GameStorage.getSession();

        if (!session || !session.name || session.mode !== "goalkeeper") {
            location.replace("./index.html");
            return;
        }

        document.body.classList.add("goalkeeper-mode");
        const field = $("field");
        const pauseOverlay = $("pauseOverlay");
        const resultOverlay = $("resultOverlay");
        const difficulty = session.difficulty || "normal";
        const difficultyScale = { easy: 0.82, normal: 1, hard: 1.18 }[difficulty] || 1;
        const scoreMultiplier = { easy: 1, normal: 1.5, hard: 2 }[difficulty] || 1.5;
        const LEVELS = [
            { time: 45, saves: 5, speed: 0.78 },
            { time: 45, saves: 6, speed: 0.96 },
            { time: 45, saves: 7, speed: 1.16 }
        ];

        const overlays = [pauseOverlay, resultOverlay];
        field.replaceChildren();
        field.append(
            Object.assign(document.createElement("img"), {
                id: "goalkeeperView",
                className: "goalkeeper-view",
                src: "./assets/goal.jpg",
                alt: "Вид изнутри футбольных ворот"
            }),
            Object.assign(document.createElement("img"), {
                id: "keeperBall",
                className: "goalkeeper-ball",
                src: "./assets/football.png",
                alt: "Футбольный мяч",
                draggable: false
            }),
            Object.assign(document.createElement("img"), {
                id: "keeperGloves",
                className: "goalkeeper-gloves",
                src: "./assets/gloves.png",
                alt: "Вратарские перчатки",
                draggable: false
            })
        );
        const resultLabel = document.createElement("div");
        resultLabel.id = "shotResult";
        resultLabel.className = "shot-result";
        resultLabel.setAttribute("aria-live", "assertive");
        field.appendChild(resultLabel);
        overlays.forEach((overlay) => field.appendChild(overlay));

        const ball = $("keeperBall");
        const gloves = $("keeperGloves");
        const levelEl = $("level");
        const scoreEl = $("score");
        const timerEl = $("timer");
        const goalsEl = $("goals");
        const savesEl = $("misses");
        const roundEl = $("round");
        const goalText = $("goalText");
        const feedback = $("feedback");
        const pauseBtn = $("pauseBtn");

        let level = Math.max(1, Math.min(3, Number(session.level) || 1));
        let score = Number(session.score) || 0;
        let saves = 0;
        let goals = 0;
        let shots = 0;
        let remaining = LEVELS[level - 1].time;
        let paused = false;
        let finished = false;
        let savingResult = false;
        let animationId = 0;
        let timerId = 0;
        let lastFrame = 0;
        let lastShotAt = 0;
        let flight = null;
        let pointer = { x: 0.5, y: 0.76 };
        let completedLevels = Array.isArray(session.completedLevels) ? session.completedLevels : [];

        $("player").textContent = session.name;
        $("mode").textContent = session.modeLabel || "Вратарь";
        const roundCaption = field.closest(".penalty-app").querySelector(".taskbar small");
        if (roundCaption) roundCaption.firstChild.textContent = "БРОСКИ ";
        const hint = field.closest(".penalty-app").querySelector(".hint");
        if (hint) hint.textContent = "Управление: перемещай курсор по игровому полю. Перчатки следуют за ним — подставь их под летящий мяч. На телефоне двигай палец по экрану.";
        $("powerValue").textContent = "ЛОВИ МЯЧ";
        $("powerFill").style.width = "0%";
        const powerWrap = field.querySelector(".power-wrap");
        if (powerWrap) powerWrap.remove();

        function clamp(value, min, max) {
            return Math.max(min, Math.min(max, value));
        }

        function cfg() {
            return LEVELS[level - 1];
        }

        function updateHud() {
            levelEl.textContent = level;
            scoreEl.textContent = score;
            timerEl.textContent = remaining;
            goalsEl.textContent = goals;
            savesEl.textContent = saves;
            roundEl.textContent = shots;
        }

        function saveSession() {
            Object.assign(session, {
                level,
                score,
                currentRound: shots + 1,
                completedLevels
            });
            window.GameStorage.saveSession(session);
        }

        function pointFromEvent(event) {
            const rect = field.getBoundingClientRect();
            pointer.x = clamp((event.clientX - rect.left) / rect.width, 0.04, 0.96);
            pointer.y = clamp((event.clientY - rect.top) / rect.height, 0.08, 0.94);
            renderGloves();
        }

        function renderGloves() {
            gloves.style.left = (pointer.x * 100) + "%";
            gloves.style.top = (pointer.y * 100) + "%";
        }

        function resetBall() {
            ball.classList.remove("is-flying");
            ball.style.opacity = "0";
            ball.style.left = "50%";
            ball.style.top = "22%";
            ball.style.width = "clamp(25px, 4.2vw, 48px)";
            ball.style.transform = "translate(-50%, -50%)";
        }

        function makeShot(now) {
            const shotResult = $("shotResult");
            shotResult.className = "shot-result";
            shotResult.textContent = "";
            const edge = Math.random();
            let sx;
            let sy;
            if (edge < 0.62) {
                sx = 0.18 + Math.random() * 0.64;
                sy = 0.04 + Math.random() * 0.13;
            } else {
                sx = edge < 0.81 ? 0.02 : 0.98;
                sy = 0.18 + Math.random() * 0.25;
            }

            const tx = clamp(0.14 + Math.random() * 0.72, 0.12, 0.88);
            const ty = clamp(0.27 + Math.random() * 0.53, 0.28, 0.84);
            const dx = tx - sx;
            const dy = ty - sy;
            const duration = (1050 + Math.random() * 420) / (cfg().speed * difficultyScale);

            flight = {
                sx, sy, tx, ty, dx, dy,
                duration: clamp(duration, 620, 1900),
                elapsed: 0,
                last: now,
                startSize: 13,
                endSize: 64 + Math.random() * 22,
                caught: false
            };
            shots++;
            ball.style.opacity = "1";
            ball.classList.add("is-flying");
            goalText.textContent = "Лови мяч перчатками!";
            feedback.textContent = "Следи за траекторией и подставляй руки";
            updateHud();
        }

        function renderBall(progress) {
            const eased = progress * progress * (3 - 2 * progress);
            const sideCurve = Math.sin(progress * Math.PI) * flight.dx * 0.12;
            const x = flight.sx + flight.dx * eased + sideCurve;
            const y = flight.sy + flight.dy * eased - Math.sin(progress * Math.PI) * 0.035;
            const size = flight.startSize + (flight.endSize - flight.startSize) * eased;
            ball.style.left = (x * 100) + "%";
            ball.style.top = (y * 100) + "%";
            ball.style.width = size + "px";
            ball.style.transform = "translate(-50%, -50%) rotate(" + (progress * 430) + "deg)";
        }

        function checkCatch() {
            const rect = field.getBoundingClientRect();
            const bx = parseFloat(ball.style.left) / 100 * rect.width;
            const by = parseFloat(ball.style.top) / 100 * rect.height;
            const gx = pointer.x * rect.width;
            const gy = pointer.y * rect.height;
            const ballRadius = ball.getBoundingClientRect().width * 0.38;
            const gloveRadiusX = Math.max(35, gloves.getBoundingClientRect().width * 0.34);
            const gloveRadiusY = Math.max(28, gloves.getBoundingClientRect().height * 0.29);
            const normalized = Math.hypot((bx - gx) / (gloveRadiusX + ballRadius), (by - gy) / (gloveRadiusY + ballRadius));
            return normalized <= 1;
        }

        function resolveShot(caught) {
            flight = null;
            resetBall();
            if (caught) {
                saves++;
                score += Math.round(100 * scoreMultiplier);
                feedback.textContent = "СЕЙВ! Отличная реакция.";
                goalText.textContent = "Мяч пойман — готовься к следующему удару";
                $("shotResult").textContent = "СЕЙВ!";
                $("shotResult").className = "shot-result visible is-save";
            } else {
                goals++;
                score = Math.max(0, score - Math.round(20 * scoreMultiplier));
                feedback.textContent = "ГОЛ! Попробуй поймать следующий мяч.";
                goalText.textContent = "Не пропусти следующий удар";
                $("shotResult").textContent = "ГОЛ!";
                $("shotResult").className = "shot-result visible is-goal";
            }
            updateHud();
            saveSession();
            lastShotAt = performance.now();
        }

        function updateGoalText() {
            goalText.textContent = "Поймай " + cfg().saves + " мячей за " + cfg().time + " секунд";
        }

        function finishLevel(timeUp) {
            if (finished) return;
            finished = true;
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            flight = null;
            const passed = saves >= cfg().saves;
            if (passed && !completedLevels.includes(level)) completedLevels.push(level);
            saveSession();

            $("resultOverlay").hidden = false;
            $("continueBtn").hidden = true;
            $("restartBtn").hidden = false;
            if (passed && level < 3) {
                $("resultTitle").textContent = "Уровень " + level + " пройден!";
                $("resultText").textContent = "Сейвы: " + saves + " из " + cfg().saves + ". На следующем уровне мячи будут лететь быстрее.";
                $("continueBtn").hidden = false;
                $("continueBtn").textContent = "Следующий уровень";
                $("continueBtn").onclick = function () {
                    level++;
                    saves = 0;
                    goals = 0;
                    shots = 0;
                    remaining = cfg().time;
                    finished = false;
                    $("resultOverlay").hidden = true;
                    session.level = level;
                    saveSession();
                    resetBall();
                    updateGoalText();
                    updateHud();
                    startTimer();
                    lastFrame = 0;
                    animationId = requestAnimationFrame(frameLoop);
                };
            } else if (passed && level === 3) {
                $("resultTitle").textContent = "Игра пройдена!";
                $("resultText").textContent = "Все три уровня завершены. Сейвы: " + saves + ". Итоговый счет: " + score + ".";
            } else {
                $("resultTitle").textContent = timeUp ? "Время вышло" : "Уровень завершен";
                $("resultText").textContent = "Уровень не пройден. Сейвы: " + saves + " из " + cfg().saves + ". Попробуй еще раз.";
            }
            updateHud();
        }

        function finishGame() {
            if (savingResult) return;
            savingResult = true;
            $("finishGameBtn").disabled = true;
            try {
                window.GameStorage.addResult({
                    name: session.name,
                    mode: "goalkeeper",
                    modeLabel: session.modeLabel || "Вратарь",
                    score,
                    difficulty,
                    difficultyLabel: session.difficultyLabel || difficulty,
                    completedLevels: completedLevels.length,
                    completedAt: new Date().toISOString()
                });
                session.status = "finished";
                window.GameStorage.saveSession(session);
                location.href = "./index.html";
            } catch (error) {
                savingResult = false;
                $("finishGameBtn").disabled = false;
                $("resultText").textContent = "Не удалось сохранить результат. Проверь доступ к сохранению данных сайта.";
            }
        }

        function restartSamePlayer() {
            Object.assign(session, {
                level: 1,
                score: 0,
                currentRound: 1,
                completedLevels: [],
                history: []
            });
            if (!window.GameStorage.saveSession(session)) {
                $("resultText").textContent = "Не удалось начать новую игру.";
                return;
            }
            location.href = "./game.html";
        }

        function pause() {
            if (paused || finished) return;
            paused = true;
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            $("pauseOverlay").hidden = false;
        }

        function resume() {
            if (!paused || finished) return;
            paused = false;
            $("pauseOverlay").hidden = true;
            startTimer();
            lastFrame = 0;
            animationId = requestAnimationFrame(frameLoop);
        }

        function startTimer() {
            clearInterval(timerId);
            timerId = setInterval(function () {
                if (paused || finished) return;
                remaining = Math.max(0, remaining - 1);
                updateHud();
                if (remaining <= 0) finishLevel(true);
            }, 1000);
        }

        function frameLoop(now) {
            if (paused || finished) return;
            if (!flight && now - lastShotAt > 720) {
                makeShot(now);
            }
            if (flight) {
                const dt = Math.min(50, now - flight.last);
                flight.last = now;
                flight.elapsed += dt;
                const progress = clamp(flight.elapsed / flight.duration, 0, 1);
                renderBall(progress);
                if (!flight.caught && checkCatch()) {
                    flight.caught = true;
                    resolveShot(true);
                } else if (progress >= 1) {
                    resolveShot(false);
                }
            }
            lastFrame = now;
            animationId = requestAnimationFrame(frameLoop);
        }

        field.addEventListener("pointermove", pointFromEvent);
        field.addEventListener("pointerdown", function (event) {
            pointFromEvent(event);
        });
        field.addEventListener("pointerleave", function () {
            if (!paused) {
                pointer.x = clamp(pointer.x, 0.08, 0.92);
                pointer.y = clamp(pointer.y, 0.18, 0.9);
                renderGloves();
            }
        });
        $("pauseBtn").addEventListener("click", function () {
            if (paused) resume();
            else pause();
        });
        $("resumeBtn").addEventListener("click", resume);
        $("restartBtn").addEventListener("click", restartSamePlayer);
        $("finishGameBtn").addEventListener("click", finishGame);
        $("finishBtn").addEventListener("click", function () {
            finishLevel(false);
        });

        updateGoalText();
        renderGloves();
        resetBall();
        updateHud();
        startTimer();
        animationId = requestAnimationFrame(frameLoop);
    };
})();
