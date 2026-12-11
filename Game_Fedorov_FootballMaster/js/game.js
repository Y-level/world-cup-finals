(function () {
    "use strict";

    function boot() {
        const $ = (id) => document.getElementById(id);
        const session = window.GameStorage?.getSession();

        if (!session || !session.name) {
            location.replace("./index.html");
            return;
        }

        const mode = session.mode || "penalty";
        if (mode === "goalkeeper" || mode === "match1v1") {
            const isMatch = mode === "match1v1";
            const script = document.createElement("script");
            script.src = isMatch ? "./js/match1v1.js" : "./js/goalkeeper.js";
            script.onload = function () {
                const bootGame = isMatch ? window.bootMatch1v1Game : window.bootGoalkeeperGame;
                if (typeof bootGame === "function") bootGame();
                else location.replace("./index.html");
            };
            script.onerror = function () {
                location.replace("./index.html");
            };
            document.body.appendChild(script);
            return;
        }
        if (mode !== "penalty") {
            location.replace("./index.html");
            return;
        }

        const W = 1000;
        const H = 600;
        const BALL_START = { x: 500, y: 462 };
        const LEVELS = [
            { time: 45, goals: 5, goalHalf: 350, keeperSpeed: 200, keeperAccel: 28, keeperStartSpeed: 120,  previewPoints: 14, keeperReach: 1.05 },
            { time: 45, goals: 6, goalHalf: 325, keeperSpeed: 230, keeperAccel: 34, keeperStartSpeed: 110,  previewPoints: 10, keeperReach: 1.12 },
            { time: 45, goals: 7, goalHalf: 300, keeperSpeed: 260, keeperAccel: 40, keeperStartSpeed: 110, previewPoints: 7,  keeperReach: 1.18 }
        ];

        const difficulty = session.difficulty || "normal";
        const difficultyScale = { easy: 0.82, normal: 1, hard: 1.12 }[difficulty] || 1;
        const scoreMultiplier = { easy: 1, normal: 1.15, hard: 1.3 }[difficulty] || 1.15;

        const field = $("field");
        const ball = $("ball");
        const keeper = $("keeper");
        const path = $("aimPath");
        const powerFill = $("powerFill");
        const powerValue = $("powerValue");
        const goalEl = $("goal");

        let level = Math.max(1, Math.min(3, Number(session.level) || 1));
        let score = Number(session.score) || 0;
        let goals = 0;
        let misses = 0;
        let shots = 0;
        let remaining = LEVELS[level - 1].time;
        let levelTime = 0;
        let paused = false;
        let finished = false;
        let savingResult = false;
        let phase = "ready";
        let drag = null;
        let animationId = 0;
        let timerId = 0;
        let roundTimeout = 0;
        let resultTimeout = 0;
        let flight = null;
        let lastFrame = 0;
        let keeperX = 500;
        let keeperVelocity = 0;
        let keeperDirection = Math.random() < 0.5 ? -1 : 1;
        let keeperTargetX = null;
        let keeperReactionAt = 0;
        let keeperDiving = false;
        let completedLevels = Array.isArray(session.completedLevels) ? session.completedLevels : [];
        if (!Array.isArray(session.history)) session.history = [];

        $("player").textContent = session.name;
        if ($("mode")) $("mode").textContent = session.modeLabel || "Пенальти";
        $("level").textContent = level;
        $("score").textContent = score;

        path.style.strokeDasharray = "1 12";
        path.style.strokeLinecap = "round";
        path.style.strokeLinejoin = "round";

        function cfg() { return LEVELS[level - 1]; }
        function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
        function rand(min, max) { return min + Math.random() * (max - min); }
        function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }
        function setText(id, value) { $(id).textContent = value; }
        function goalBounds() {
            return { left: 500 - cfg().goalHalf, right: 500 + cfg().goalHalf, top: 55, bottom: 235 };
        }

        function updateGoalSize() {
            const bounds = goalBounds();
            goalEl.style.left = `${(bounds.left - 15) / W * 100}%`;
            goalEl.style.width = `${((bounds.right - bounds.left) + 30) / W * 100}%`;
        }

        function updateHud() {
            setText("score", score);
            setText("goals", goals);
            setText("misses", misses);
            setText("timer", remaining);
            setText("round", shots);
            setText("level", level);
        }

        function save() {
            Object.assign(session, {
                level, score, currentRound: shots + 1, completedLevels,
                history: session.history
            });
            window.GameStorage.saveSession(session);
        }

        function setPath(points) {
            if (!points || points.length < 2) {
                path.setAttribute("d", "");
                return;
            }
            path.setAttribute("d", points.map((p, i) =>
                `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
            ).join(" "));
        }

        function clearPower() {
            powerFill.style.width = "0%";
            setText("powerValue", "0%");
        }

        function resetBall() {
            ball.classList.remove("flying");
            ball.style.transition = "none";
            ball.style.left = "50%";
            ball.style.top = "77%";
            ball.style.width = "";
            ball.style.transform = "translate(-50%, -50%) rotate(0deg) scale(1)";
            void ball.offsetWidth;
            ball.style.transition = "";
        }

        function keeperRender() {
            keeper.style.transition = "none";
            keeper.style.left = `${keeperX / W * 100}%`;
            keeper.style.top = "6%";
            keeper.style.transform = "translateX(-50%)";
        }

        function resetKeeper() {
            keeperX = rand(430, 570);
            keeperDirection = Math.random() < 0.5 ? -1 : 1;
            keeperVelocity = 0;
            keeperTargetX = null;
            keeperDiving = false;
            keeperRender();
        }

        function resetShotScene() {
            phase = "ready";
            drag = null;
            flight = null;
            setPath([]);
            clearPower();
            resetBall();
            keeperTargetX = null;
            keeperDiving = false;
            const result = $("shotResult");
            if (result) result.className = "shot-result";
        }

        function newRound() {
            if (finished || paused) return;
            if (roundTimeout) {
                clearTimeout(roundTimeout);
                roundTimeout = 0;
            }
            resetShotScene();
            updateGoalSize();
            setText("goalText", `Забей ${cfg().goals} голов за ${cfg().time} секунд. Вратарь ускоряется, а ворота становятся уже.`);
            setText("feedback", "Оттяни мяч назад, чтобы зарядить удар");
            updateHud();
        }

        function pointFromEvent(event) {
            const rect = field.getBoundingClientRect();
            return {
                x: clamp((event.clientX - rect.left) / rect.width * W, 0, W),
                y: clamp((event.clientY - rect.top) / rect.height * H, 0, H)
            };
        }

        function nearBall(event) {
            const rect = ball.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            return Math.hypot(event.clientX - cx, event.clientY - cy) <= Math.max(rect.width, rect.height) * 0.85 + 12;
        }

        function calculateAim(pointer) {
            const dx = pointer.x - BALL_START.x;
            const dy = pointer.y - BALL_START.y;
            const pullY = Math.max(0, dy);
            const pullX = dx;
            const pullLength = Math.hypot(pullX, pullY);
            const strength = clamp((pullLength - 8) / 96, 0.18, 1);

            const lateralRatio = pullX / Math.max(75, pullY + 45);
            const targetX = clamp(500 - lateralRatio * 260, 500 - cfg().goalHalf - 95, 500 + cfg().goalHalf + 95);
            const targetY = clamp(214 - strength * 185, 20, 214);
            const curve = clamp(-pullX / 210, -1, 1) * (8 + strength * 13);

            return { x: targetX, y: targetY, strength, curve };
        }

        function buildTrajectory(aim) {
            const start = { ...BALL_START };
            const end = { x: aim.x, y: aim.y };
            const control = {
                x: (start.x + end.x) / 2 + aim.curve,
                y: (start.y + end.y) / 2 - 42 - aim.strength * 35
            };
            const points = [];
            for (let i = 0; i <= 80; i++) {
                const t = i / 80;
                const mt = 1 - t;
                points.push({
                    x: mt * mt * start.x + 2 * mt * t * control.x + t * t * end.x,
                    y: mt * mt * start.y + 2 * mt * t * control.y + t * t * end.y
                });
            }
            return points;
        }

        function drawAimPreview(aim) {
            const trajectory = buildTrajectory(aim);
            const previewEnd = Math.floor(trajectory.length * 0.31);
            const count = cfg().previewPoints;
            const preview = [];
            for (let i = 0; i < count; i++) {
                const index = Math.round(previewEnd * i / (count - 1));
                preview.push(trajectory[index]);
            }
            setPath(preview);
        }

        function startAim(event) {
            if (paused || finished || phase !== "ready") return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            if (!nearBall(event)) return;
            event.preventDefault();
            try { field.setPointerCapture(event.pointerId); } catch (_) {}

            phase = "aim";
            drag = { pointerId: event.pointerId, point: { ...BALL_START } };
            setPath([]);
            setText("feedback", "Отпусти мяч, чтобы выполнить удар");
        }

        function moveAim(event) {
            if (phase !== "aim" || !drag || event.pointerId !== drag.pointerId) return;
            event.preventDefault();
            drag.point = pointFromEvent(event);
            const aim = calculateAim(drag.point);
            const percent = Math.round(aim.strength * 100);
            powerFill.style.width = `${percent}%`;
            setText("powerValue", `${percent}%`);
            drawAimPreview(aim);
        }

        function finishAim(event) {
            if (phase !== "aim" || !drag || event.pointerId !== drag.pointerId) return;
            event.preventDefault();
            drag.point = pointFromEvent(event);
            const pointer = drag.point;
            drag = null;

            const pullY = pointer.y - BALL_START.y;
            const pullX = pointer.x - BALL_START.x;
            if (pullY < 12 && Math.hypot(pullX, pullY) < 55) {
                phase = "ready";
                setPath([]);
                clearPower();
                setText("feedback", "Оттяни мяч назад, а не толкай его к воротам");
                return;
            }

            const aim = calculateAim(pointer);
            if (aim.strength < 0.2) {
                phase = "ready";
                setPath([]);
                clearPower();
                setText("feedback", "Оттяни мяч немного дальше для более сильного удара");
                return;
            }

            shots++;
            aim.trajectory = buildTrajectory(aim);
            aim.flightLength = aim.trajectory.reduce((sum, p, i) => i ? sum + dist(aim.trajectory[i - 1], p) : sum, 0);
            setPath([]);
            phase = "flight";
            ball.classList.add("flying");
            const duration = clamp(760 - aim.strength * 260 + aim.flightLength * 0.08, 430, 760);

            flight = {
                aim,
                duration,
                elapsed: 0,
                last: 0,
                stallRemaining: 0,
                collisionChecked: false
            };
            keeperDiving = false;
            setText("feedback", "Удар!");
            updateHud();
        }

        function pointOnFlight(progress) {
            const points = flight.aim.trajectory;
            const scaled = progress * (points.length - 1);
            const i = Math.floor(scaled);
            const t = scaled - i;
            const a = points[i];
            const b = points[Math.min(points.length - 1, i + 1)];
            return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        }

        function keeperStep(dt, elapsed = 0, ballPoint = null) {
            const bounds = goalBounds();
            const minX = bounds.left + 50;
            const maxX = bounds.right - 50;
            let targetX = null;

            if (phase === "flight" && flight && ballPoint && ballPoint.y < 330) {
                targetX = clamp(ballPoint.x, minX, maxX);
            }

            if (targetX !== null) {
                const dx = targetX - keeperX;
                const acceleration = cfg().keeperAccel * 2.1 * difficultyScale;
                const maxSpeed = cfg().keeperSpeed * 2.15 * difficultyScale;
                keeperVelocity += Math.sign(dx) * acceleration * dt;
                keeperVelocity = clamp(keeperVelocity, -maxSpeed, maxSpeed);
                if (Math.abs(dx) < 5) keeperVelocity *= 0.72;
                const step = clamp(keeperVelocity * dt, -Math.abs(dx), Math.abs(dx));
                keeperX = clamp(keeperX + step, minX, maxX);
            } else {
                const speed = (cfg().keeperStartSpeed + cfg().keeperAccel * levelTime) * difficultyScale;
                keeperVelocity = keeperDirection * speed;
                keeperX += keeperVelocity * dt;

                if (keeperX <= minX) {
                    keeperX = minX;
                    keeperDirection = 1;
                } else if (keeperX >= maxX) {
                    keeperX = maxX;
                    keeperDirection = -1;
                }
            }
            keeperRender();
        }

        function renderBall(progress) {
            const point = pointOnFlight(progress);
            const rect = field.getBoundingClientRect();
            const scale = 1 - 0.42 * progress;
            const rotation = 900 * progress + flight.aim.curve * progress * 2;
            ball.style.left = `${point.x / W * rect.width}px`;
            ball.style.top = `${point.y / H * rect.height}px`;
            ball.style.transform = `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`;
        }

        function showShotResult(outcome) {
            const result = $("shotResult");
            if (!result) return;
            if (resultTimeout) clearTimeout(resultTimeout);
            result.textContent = outcome === "Гол" ? "ГОЛ" : outcome === "Вратарь отбил мяч" ? "СЕЙВ" : "МИМО";
            result.className = `shot-result visible ${outcome === "Гол" ? "is-goal" : outcome === "Вратарь отбил мяч" ? "is-save" : "is-miss"}`;
            resultTimeout = setTimeout(() => {
                result.classList.remove("visible");
                resultTimeout = 0;
            }, 700);
        }

        function resolveShot(aim) {
            phase = "settle";
            const bounds = goalBounds();
            const inGoal = aim.x >= bounds.left && aim.x <= bounds.right && aim.y >= bounds.top && aim.y <= bounds.bottom;
            const keeperCenterY = 165;
            const horizontalGap = Math.abs(aim.x - keeperX);
            const verticalGap = Math.abs(aim.y - keeperCenterY);
            const saved = inGoal && horizontalGap < 112 * cfg().keeperReach && verticalGap < 76;
            let outcome;
            let points = 0;

            if (!inGoal) {
                outcome = "Мимо ворот";
                points = -4;
            } else if (saved) {
                outcome = "Вратарь отбил мяч";
                points = -2;
                const rect = field.getBoundingClientRect();
                ball.style.transition = "left .16s ease, top .16s ease, transform .16s ease";
                ball.style.left = `${keeperX / W * rect.width}px`;
                ball.style.top = `${keeperCenterY / H * rect.height}px`;
                ball.style.transform = "translate(-50%, -50%) rotate(720deg) scale(.5)";
            } else {
                outcome = "Гол";
                goals++;
                points = 60;
            }

            if (outcome !== "Гол") misses++;
            points = Math.round(points * scoreMultiplier);
            score += points;
            session.history.push({ level, round: shots, outcome, points });
            setText("feedback", `${points > 0 ? "+" : ""}${points} очков`);
            showShotResult(outcome);
            updateHud();
            save();

            roundTimeout = setTimeout(function tick() {
                roundTimeout = 0;
                if (finished) return;
                if (paused) {
                    roundTimeout = setTimeout(tick, 100);
                    return;
                }
                if (goals >= cfg().goals) {
                    finishLevel(false);
                    return;
                }
                newRound();
            }, 850);
        }

        function cancelAim(message) {
            if (phase !== "aim") return;
            if (drag && field.hasPointerCapture?.(drag.pointerId)) {
                try { field.releasePointerCapture(drag.pointerId); } catch (_) {}
            }
            drag = null;
            phase = "ready";
            setPath([]);
            clearPower();
            if (message) setText("feedback", message);
        }

        function pause() {
            if (finished || paused) return;
            if (phase === "aim") cancelAim("Удар отменен. Попробуй еще раз");
            paused = true;
            if (flight) flight.last = 0;
            lastFrame = 0;
            cancelAnimationFrame(animationId);
            animationId = 0;
            $("pauseOverlay").hidden = false;
            $("pauseBtn").textContent = "Продолжить";
            if (timerId) clearInterval(timerId);
            timerId = 0;
        }

        function resume() {
            if (!paused) return;
            paused = false;
            $("pauseOverlay").hidden = true;
            $("pauseBtn").textContent = "Пауза";
            lastFrame = 0;
            if (!finished) {
                animationId = requestAnimationFrame(frameLoop);
                startTimer();
            }
        }

        function startTimer() {
            if (timerId) clearInterval(timerId);
            timerId = setInterval(() => {
                if (paused || finished) return;
                remaining--;
                setText("timer", remaining);
                if (remaining <= 0) finishLevel(true);
            }, 1000);
        }

        function finishLevel(timeUp) {
            if (finished) return;
            finished = true;
            paused = false;
            clearInterval(timerId);
            timerId = 0;
            if (roundTimeout) clearTimeout(roundTimeout);
            roundTimeout = 0;
            cancelAnimationFrame(animationId);
            animationId = 0;
            flight = null;
            phase = "done";

            const passed = goals >= cfg().goals;
            if (passed && !completedLevels.includes(level)) completedLevels.push(level);
            save();

            $("resultOverlay").hidden = false;
            const details = `Голы: ${goals} (нужно ${cfg().goals}). Удары: ${shots}.`;
            $("continueBtn").hidden = false;
            $("restartBtn").hidden = true;

            if (level < 3 && passed) {
                setText("resultTitle", `Уровень ${level} пройден!`);
                setText("resultText", `${details} Ворота на следующем уровне станут немного уже, а вратарь — быстрее.`);
                $("continueBtn").textContent = "Следующий уровень";
                $("continueBtn").onclick = () => {
                    level++;
                    goals = 0;
                    misses = 0;
                    shots = 0;
                    remaining = cfg().time;
                    levelTime = 0;
                    finished = false;
                    $("resultOverlay").hidden = true;
                    session.level = level;
                    updateGoalSize();
                    resetKeeper();
                    save();
                    newRound();
                    startTimer();
                    cancelAnimationFrame(animationId);
                    lastFrame = 0;
                    animationId = requestAnimationFrame(frameLoop);
                };
            } else if (level === 3 && passed) {
                setText("resultTitle", "Игра пройдена!");
                setText("resultText", `Все три уровня завершены. ${details} Итоговый счет: ${score}.`);
                $("continueBtn").hidden = true;
                $("restartBtn").hidden = false;
            } else {
                setText("resultTitle", timeUp ? "Время вышло" : "Уровень завершен");
                setText("resultText", `Уровень не пройден. ${details} Попробуй еще раз.`);
                $("continueBtn").hidden = true;
                $("restartBtn").hidden = false;
            }
            updateHud();
        }

        function finishGame() {
            if (savingResult) return;
            savingResult = true;
            const button = $("finishGameBtn");
            if (button) button.disabled = true;
            const result = {
                name: session.name,
                mode,
                modeLabel: session.modeLabel || "Пенальти",
                score,
                difficulty,
                difficultyLabel: session.difficultyLabel || difficulty,
                completedLevels: completedLevels.length,
                completedAt: new Date().toISOString()
            };
            try {
                window.GameStorage.addResult(result);
                session.status = "finished";
                window.GameStorage.saveSession(session);
                location.href = "./index.html";
            } catch (_) {
                savingResult = false;
                if (button) button.disabled = false;
                setText("resultText", "Не удалось сохранить результат. Проверь доступ к сохранению данных сайта.");
            }
        }

        function restartSamePlayer() {
            Object.assign(session, {
                level: 1, score: 0, currentRound: 1,
                completedLevels: [], history: []
            });
            if (!window.GameStorage.saveSession(session)) {
                setText("resultText", "Не удалось начать новую игру. Проверь доступ к сохранению данных сайта.");
                return;
            }
            location.href = "./game.html";
        }

        $("pauseBtn").addEventListener("click", () => paused ? resume() : pause());
        $("resumeBtn").addEventListener("click", resume);
        $("restartBtn").addEventListener("click", restartSamePlayer);
        $("finishGameBtn").addEventListener("click", finishGame);
        $("finishBtn").addEventListener("click", () => finishLevel(false));
        field.addEventListener("pointerdown", startAim);
        field.addEventListener("pointermove", moveAim);
        field.addEventListener("pointerup", (event) => {
            finishAim(event);
            if (phase === "flight" && flight) {
                flight.last = 0;
                lastFrame = 0;
            }
        });
        field.addEventListener("pointercancel", () => cancelAim("Жест отменен. Попробуй еще раз"));
        window.addEventListener("blur", () => cancelAim("Удар отменен. Попробуй еще раз"));

        function frameLoop(now) {
            if (paused || finished) return;
            const dt = lastFrame ? Math.min(0.04, (now - lastFrame) / 1000) : 0.016;
            levelTime += dt;

            if (phase === "flight" && flight) {
                const frameMs = flight.last ? now - flight.last : 0;
                flight.last = now;
                if (flight.stallRemaining > 0) {
                    flight.stallRemaining = Math.max(0, flight.stallRemaining - frameMs);
                } else {
                    flight.elapsed += frameMs;
                    const progress = clamp(flight.elapsed / flight.duration, 0, 1);
                    const ballPoint = pointOnFlight(progress);
                    keeperStep(dt, flight.elapsed, ballPoint);
                    if (!flight.collisionChecked && ballPoint.y <= 235 && Math.abs(ballPoint.x - keeperX) < 58 && Math.abs(ballPoint.y - 165) < 58) {
                        flight.collisionChecked = true;
                        flight.stallRemaining = 145;
                    }
                    renderBall(progress);
                    if (progress >= 1) {
                        const completedAim = flight.aim;
                        flight = null;
                        resolveShot(completedAim);
                    }
                }
            } else if (phase === "ready" || phase === "aim") {
                keeperStep(dt, 0);
                keeperRender();
            }
            lastFrame = now;
            animationId = requestAnimationFrame(frameLoop);
        }

        newRound();
        resetKeeper();
        updateHud();
        startTimer();
        lastFrame = 0;
        animationId = requestAnimationFrame(frameLoop);
    }

    function runWhenReady() {
        if (window.__pageReady && typeof window.__pageReady.then === "function") {
            window.__pageReady.then(boot);
        } else {
            boot();
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", runWhenReady, { once: true });
    } else {
        runWhenReady();
    }
})();
