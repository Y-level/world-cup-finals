(function () {
    "use strict";

    window.bootGoalkeeperGame = function () {
        const { requireSession, redirectToStart, clamp, setText, makeFinishGame, restartSamePlayer } = window.GameCore;
        const $ = (id) => document.getElementById(id);
        const session = requireSession("goalkeeper");

        if (!session) {
            redirectToStart();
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
        const CATCH_PROGRESS = 0.88;
        const SAVE_PROGRESS = 0.18;

        const MOUTH_IMG = { left: 0.0907, right: 0.9088, top: 0.1736, bottom: 1.0 };

        const overlays = [pauseOverlay, resultOverlay];
        field.replaceChildren();
        field.append(
            Object.assign(document.createElement("img"), {
                id: "goalkeeperGoal",
                className: "goalkeeper-goal",
                src: "./assets/goal2.png",
                alt: "Футбольные ворота",
                draggable: false
            }),
            Object.assign(document.createElement("img"), {
                id: "keeperBall",
                className: "goalkeeper-ball",
                src: "./assets/football.png",
                alt: "Футбольный мяч",
                draggable: false
            }),
            Object.assign(document.createElement("div"), {
                id: "keeperGloves",
                className: "goalkeeper-gloves",
                "aria-label": "Вратарские перчатки"
            })
        );

        const gloves = $("keeperGloves");
        const gloveRightHand = document.createElement("div");
        gloveRightHand.id = "keeperGloveRightHand";
        gloveRightHand.className = "goalkeeper-glove-right-hand";
        gloveRightHand.append(
            Object.assign(document.createElement("img"), {
                id: "keeperGloveRight",
                className: "goalkeeper-glove-face goalkeeper-glove-front",
                src: "./assets/glove_right.png",
                alt: "",
                draggable: false
            }),
            Object.assign(document.createElement("img"), {
                id: "keeperGloveRightBack",
                className: "goalkeeper-glove-face goalkeeper-glove-back",
                src: "./assets/glove_right_back.png",
                alt: "",
                draggable: false
            })
        );

        gloves.append(
            Object.assign(document.createElement("img"), {
                id: "keeperGloveLeft",
                src: "./assets/glove_left.png",
                alt: "",
                draggable: false
            }),
            gloveRightHand
        );

        const resultLabel = document.createElement("div");
        resultLabel.id = "shotResult";
        resultLabel.className = "shot-result";
        resultLabel.setAttribute("aria-live", "assertive");
        field.appendChild(resultLabel);
        overlays.forEach((overlay) => field.appendChild(overlay));

        const ball = $("keeperBall");
        const gloveLeft = $("keeperGloveLeft");
        const gloveRight = $("keeperGloveRightHand");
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
        let animationId = 0;
        let timerId = 0;
        let lastFrame = 0;
        let lastShotAt = 0;
        let flight = null;
        let resultPauseActive = false;
        let resultPauseElapsed = 0;
        let resultBallHidden = false;
        let pointer = { x: 0.5, y: 0.76 };
        let completedLevels = Array.isArray(session.completedLevels) ? session.completedLevels : [];

        let mouthBounds = { left: 0, right: 1, top: 0, bottom: 1 };

        $("player").textContent = session.name;
        $("mode").textContent = session.modeLabel || "Вратарь";
        const roundCaption = field.closest(".penalty-app").querySelector(".taskbar small");
        if (roundCaption) roundCaption.firstChild.textContent = "БРОСОК ";
        const hint = field.closest(".penalty-app").querySelector(".hint");
        if (hint) {
            hint.innerHTML =
                'Перчатки следуют за курсором - подставь его под летящий мяч. ' +
                'Двойной клик по мячу - сейв. ' +
                '<strong>Не двигай мышкой во время двойного клика!</strong>';
        }

        function cfg() {
            return LEVELS[level - 1];
        }

        function getImageRect() {
            const img = document.getElementById("goalkeeperGoal");
            if (!img || !img.naturalWidth || !img.naturalHeight) return null;
            const rect = field.getBoundingClientRect();
            const cw = rect.width;
            const ch = rect.height;
            if (!cw || !ch) return null;
            const nw = img.naturalWidth;
            const nh = img.naturalHeight;
            const scale = Math.min(cw / nw, ch / nh);
            const dw = nw * scale;
            const dh = nh * scale;
            return {
                dx: (cw - dw) / 2,
                dy: ch - dh,
                dw: dw,
                dh: dh,
                cw: cw,
                ch: ch
            };
        }

        function recomputeMouthBounds() {
            const r = getImageRect();
            if (!r) return;
            mouthBounds = {
                left: (r.dx + MOUTH_IMG.left * r.dw) / r.cw,
                right: (r.dx + MOUTH_IMG.right * r.dw) / r.cw,
                top: (r.dy + MOUTH_IMG.top * r.dh) / r.ch,
                bottom: (r.dy + MOUTH_IMG.bottom * r.dh) / r.ch
            };
        }

        function isOutsideGoalMouth(x, y, rx, ry) {
            return x - rx <= mouthBounds.left ||
                x + rx >= mouthBounds.right ||
                y - ry <= mouthBounds.top;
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
                level: level,
                score: score,
                currentRound: shots + 1,
                completedLevels: completedLevels
            });
            window.GameStorage.saveSession(session);
        }

        function pointFromEvent(event) {
            if (paused || finished) return;
            const rect = field.getBoundingClientRect();
            pointer.x = clamp((event.clientX - rect.left) / rect.width, 0.04, 0.96);
            pointer.y = clamp((event.clientY - rect.top) / rect.height, 0.08, 0.94);
            renderGloves();
        }

        function renderGloves() {
            gloves.style.left = (pointer.x * 100) + "%";
            gloves.style.top = (pointer.y * 100) + "%";
        }

        function playGloveClap() {
            gloves.classList.remove("is-clapping");
            // Force style recalculation so consecutive saves restart the animation.
            void gloveLeft.offsetWidth;
            gloves.classList.add("is-clapping");
        }

        gloveLeft.addEventListener("animationend", function (event) {
            if (event.animationName === "goalkeeper-clap-left") {
                gloves.classList.remove("is-clapping");
            }
        });

        function resetBall() {
            ball.classList.remove("is-flying", "is-caught");
            ball.style.opacity = "0";
            ball.style.left = "50%";
            ball.style.top = "22%";
            ball.style.width = "clamp(25px, 4.2vw, 48px)";
            ball.style.transform = "translate(-50%, -50%)";
        }

        function makeShot() {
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

            resultPauseActive = false;
            resultPauseElapsed = 0;
            resultBallHidden = false;
            flight = {
                sx: sx, sy: sy, tx: tx, ty: ty, dx: dx, dy: dy,
                duration: clamp(duration, 620, 1900),
                elapsed: 0,
                progress: 0,
                startSize: 13,
                endSize: 64 + Math.random() * 22
            };
            shots++;
            ball.style.opacity = "1";
            ball.classList.add("is-flying");
            goalText.textContent = "Лови мяч перчатками!";
            feedback.textContent = "Следи за траекторией и подставляй руки";
            updateHud();
        }

        function renderBall(progress) {
            if (!flight) return;
            flight.progress = progress;
            const travel = progress;
            const sideCurve = Math.sin(progress * Math.PI) * flight.dx * 0.12;
            const x = flight.sx + flight.dx * travel + sideCurve;
            const y = flight.sy + flight.dy * travel - Math.sin(progress * Math.PI) * 0.035;
            const size = flight.startSize + (flight.endSize - flight.startSize) * travel;
            ball.style.left = (x * 100) + "%";
            ball.style.top = (y * 100) + "%";
            ball.style.width = size + "px";
            ball.style.transform = "translate(-50%, -50%) rotate(" + (progress * 430) + "deg)";
        }

        function checkCatch() {
            if (!flight) return false;

            const fieldRect = field.getBoundingClientRect();
            const ballRect = ball.getBoundingClientRect();
            const gloveRect = gloves.getBoundingClientRect();
            const bx = ballRect.left + ballRect.width / 2 - fieldRect.left;
            const by = ballRect.top + ballRect.height / 2 - fieldRect.top;
            const gx = gloveRect.left + gloveRect.width / 2 - fieldRect.left;
            const gy = gloveRect.top + gloveRect.height / 2 - fieldRect.top;
            const ballRadius = ballRect.width * 0.38;
            const gloveRadiusX = Math.max(35, gloveRect.width * 0.34);
            const gloveRadiusY = Math.max(28, gloveRect.height * 0.29);
            const normalized = Math.hypot(
                (bx - gx) / (gloveRadiusX + ballRadius),
                (by - gy) / (gloveRadiusY + ballRadius)
            );
            return normalized <= 1;
        }

        function beginGloveContact() {
            if (!flight || flight.contact) return;

            const fieldRect = field.getBoundingClientRect();
            const ballRect = ball.getBoundingClientRect();
            const startX = (ballRect.left + ballRect.width / 2 - fieldRect.left) / fieldRect.width;
            const startY = (ballRect.top + ballRect.height / 2 - fieldRect.top) / fieldRect.height;
            const angle = Math.random() * Math.PI * 2;
            const travelX = Math.min(0.17, 150 / fieldRect.width);
            const travelY = Math.min(0.15, 120 / fieldRect.height);

            const endX = clamp(startX + Math.cos(angle) * travelX, 0.035, 0.965);
            const endY = clamp(startY + Math.sin(angle) * travelY, 0.035, 0.965);

            const rx = (ballRect.width / 2) / fieldRect.width;
            const ry = (ballRect.height / 2) / fieldRect.height;

            flight.contact = {
                elapsed: 0,
                duration: 420,
                startX: startX,
                startY: startY,
                endX: endX,
                endY: endY,
                escapedGoal: isOutsideGoalMouth(endX, endY, rx, ry)
            };
        }

        function renderSlippingBall() {
            if (!flight || !flight.contact) return;

            const contact = flight.contact;
            const progress = clamp(contact.elapsed / contact.duration, 0, 1);
            const movement = 1 - Math.pow(1 - progress, 2);
            const x = contact.startX + (contact.endX - contact.startX) * movement;
            const y = contact.startY + (contact.endY - contact.startY) * movement;

            ball.style.left = (x * 100) + "%";
            ball.style.top = (y * 100) + "%";
            ball.style.transform = "translate(-50%, -50%) rotate(" + (flight.progress * 430 + progress * 260) + "deg)";
        }

        function clickIsOnBall(event) {
            const rect = ball.getBoundingClientRect();
            const padding = Math.max(7, rect.width * 0.12);
            return event.clientX >= rect.left - padding &&
                event.clientX <= rect.right + padding &&
                event.clientY >= rect.top - padding &&
                event.clientY <= rect.bottom + padding;
        }

        function attemptSave(event) {
            if (paused || finished || resultPauseActive || !flight) return;
            if (event.isPrimary === false) return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            if (!clickIsOnBall(event)) return;

            // Двойной клик по мячу засчитывает сейв сразу после открытия окна SAVE_PROGRESS.
            // Проверку положения перчаток не используем: она не даёт сейвить раньше.
            // CATCH_PROGRESS и beginGloveContact не меняем — промах сохраняет прежнюю траекторию и точку отскока.
            const saveWindowOpen = flight.progress >= SAVE_PROGRESS || Boolean(flight.contact);
            if (!saveWindowOpen) return;

            event.preventDefault();
            resolveShot(true);
        }

        function resolveShot(caught) {
            if (!flight || paused || finished) return;

            flight = null;
            resultPauseActive = true;
            resultPauseElapsed = 0;
            resultBallHidden = false;

            if (caught) {
                playGloveClap();
                saves++;
                score += Math.round(100 * scoreMultiplier);
                window.GameSounds.play("safe");
                feedback.textContent = "Сейв! Отличная реакция";
                goalText.textContent = "Сейв! Готовься к следующему удару";
                $("shotResult").textContent = "СЕЙВ!";
                $("shotResult").className = "shot-result visible is-save";
                ball.classList.add("is-caught");
            } else {
                goals++;
                score = Math.max(0, score - Math.round(20 * scoreMultiplier));
                window.GameSounds.play("goal");
                feedback.textContent = "Гол! Попробуй поймать следующий мяч";
                goalText.textContent = "Не пропусти следующий удар";
                $("shotResult").textContent = "ГОЛ!";
                $("shotResult").className = "shot-result visible is-goal";
                ball.classList.remove("is-caught");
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
            resultPauseActive = false;
            resultPauseElapsed = 0;
            resultBallHidden = false;
            const passed = saves >= cfg().saves;
            if (passed && completedLevels.indexOf(level) === -1) completedLevels.push(level);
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
                    resultPauseActive = false;
                    resultPauseElapsed = 0;
                    resultBallHidden = false;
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

        function pause() {
            if (paused || finished) return;
            paused = true;
            field.classList.add("is-paused");
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            $("pauseOverlay").hidden = false;
        }

        function resume() {
            if (!paused || finished) return;
            paused = false;
            field.classList.remove("is-paused");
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

            const frameDelta = lastFrame ? Math.min(50, now - lastFrame) : 16;

            if (flight) {
                if (flight.contact) {
                    flight.contact.elapsed += frameDelta;
                    renderSlippingBall();
                    if (flight.contact.elapsed >= flight.contact.duration) {
                        resolveShot(flight.contact.escapedGoal);
                    }
                } else {
                    flight.elapsed += frameDelta;
                    const progress = clamp(flight.elapsed / flight.duration, 0, 1);
                    renderBall(progress);

                    if (progress >= CATCH_PROGRESS && checkCatch()) {
                        beginGloveContact();
                    } else if (progress >= 1) {
                        resolveShot(false);
                    }
                }
            }

            if (resultPauseActive) {
                resultPauseElapsed += frameDelta;

                if (!resultBallHidden && resultPauseElapsed >= 1500) {
                    resetBall();
                    resultBallHidden = true;
                    $("shotResult").classList.remove("visible");
                }

                if (resultPauseElapsed >= 1500) {
                    resultPauseActive = false;
                }
            }

            if (!flight && !resultPauseActive && now - lastShotAt > 720) {
                makeShot();
            }

            lastFrame = now;
            animationId = requestAnimationFrame(frameLoop);
        }

        const finishGame = makeFinishGame({
            session,
            mode: "goalkeeper",
            modeLabel: "Вратарь",
            getScore: () => score,
            getDifficulty: () => difficulty,
            getCompletedLevels: () => completedLevels.length
        });

        field.addEventListener("pointermove", pointFromEvent);
        field.addEventListener("dblclick", attemptSave);
        field.addEventListener("pointerleave", function () {
            if (!paused && !finished && !resultPauseActive) {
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
        $("restartBtn").addEventListener("click", () => restartSamePlayer(session));
        $("finishGameBtn").addEventListener("click", finishGame);
        $("finishBtn").addEventListener("click", function () {
            finishLevel(false);
        });

        window.addEventListener("resize", recomputeMouthBounds);

        const goalImg = document.getElementById("goalkeeperGoal");
        function start() {
            recomputeMouthBounds();
            updateGoalText();
            renderGloves();
            resetBall();
            updateHud();
            startTimer();
            lastFrame = 0;
            animationId = requestAnimationFrame(frameLoop);
        }
        if (goalImg && goalImg.complete && goalImg.naturalWidth) {
            start();
        } else if (goalImg) {
            goalImg.addEventListener("load", start, { once: true });
            goalImg.addEventListener("error", start, { once: true });
        } else {
            start();
        }
    };
})();
