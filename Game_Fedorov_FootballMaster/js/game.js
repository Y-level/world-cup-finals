(function () {
    "use strict";

    const $ = (id) => document.getElementById(id);
    const session = window.GameStorage?.getSession();

    if (!session || !session.name) {
        location.replace("./index.html");
        return;
    }

    const VIEW_WIDTH = 1000;
    const VIEW_HEIGHT = 600;
    const BALL_START = { x: 500, y: 492 };
    const GOAL = { left: 195, right: 805, top: 55, bottom: 235 };
    const ROUNDS_PER_LEVEL = 10;
    const TARGET_RADIUS_X = 80;
    const TARGET_RADIUS_Y = 48;
    const POWER_DURATION = 1150;
    const LEVEL_REQUIREMENTS = [
        { goals: 5, targetGoals: 3 },
        { goals: 5, targetGoals: 3 },
        { goals: 5, targetGoals: 3 }
    ];

    const difficulty = session.difficulty || "normal";
    const config = {
        easy: {
            time: 120,
            multiplier: 1,
            reactionMs: 280,
            diveMs: 345,
            followX: 0.62,
            followY: 0.43,
            jitterX: 25,
            jitterY: 20,
            saveChance: 0.25
        },
        normal: {
            time: 120,
            multiplier: 1.15,
            reactionMs: 245,
            diveMs: 315,
            followX: 0.7,
            followY: 0.5,
            jitterX: 21,
            jitterY: 17,
            saveChance: 0.3
        },
        hard: {
            time: 120,
            multiplier: 1.3,
            reactionMs: 220,
            diveMs: 285,
            followX: 0.77,
            followY: 0.56,
            jitterX: 17,
            jitterY: 14,
            saveChance: 0.36
        }
    }[difficulty] || {
        time: 120,
        multiplier: 1.15,
        reactionMs: 245,
        diveMs: 315,
        followX: 0.7,
        followY: 0.5,
        jitterX: 21,
        jitterY: 17,
        saveChance: 0.3
    };

    const field = $("field");
    const ball = $("ball");
    const keeper = $("keeper");
    const path = $("aimPath");
    const powerFill = $("powerFill");
    const powerValue = $("powerValue");

    let level = Math.max(1, Math.min(3, Number(session.level) || 1));
    let score = Number(session.score) || 0;
    let round = 1;
    let goals = 0;
    let misses = 0;
    let targetHits = 0;
    let remaining = config.time;
    let paused = false;
    let finished = false;
    let phase = "ready";
    let holdStart = 0;
    let animationId = 0;
    let timerId = 0;
    let roundTimeout = 0;
    let advancePending = false;
    let flightState = null;
    let drag = null;
    let target = { x: 500, y: 145 };
    let keeperHome = 50;
    let completedLevels = Array.isArray(session.completedLevels)
        ? session.completedLevels
        : [];

    if (!Array.isArray(session.history)) session.history = [];

    $("player").textContent = session.name;
    $("level").textContent = level;
    $("score").textContent = score;

    path.style.strokeDasharray = "1 12";
    path.style.strokeLinecap = "round";
    path.style.strokeLinejoin = "round";

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function randomBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    function setText(id, value) {
        $(id).textContent = value;
    }

    function currentRequirements() {
        return LEVEL_REQUIREMENTS[level - 1];
    }

    function updateHud() {
        setText("score", score);
        setText("goals", goals);
        setText("misses", misses);
        setText("targetHits", targetHits);
        setText("timer", remaining);
        setText("round", Math.min(round, ROUNDS_PER_LEVEL));
        setText("level", level);
    }

    function save() {
        Object.assign(session, {
            level,
            score,
            currentRound: round,
            completedLevels,
            history: session.history
        });
        window.GameStorage.saveSession(session);
    }

    function setPath(points) {
        if (!points || points.length < 2) {
            path.setAttribute("d", "");
            return;
        }

        const d = points.map((point, index) => {
            const command = index === 0 ? "M" : "L";
            return `${command} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
        }).join(" ");

        path.setAttribute("d", d);
    }

    function clearPower() {
        powerFill.style.width = "0%";
        setText("powerValue", "0%");
    }

    function resetBall() {
        ball.classList.remove("flying");
        ball.style.transition = "none";
        ball.style.left = "50%";
        ball.style.top = "82%";
        ball.style.width = "";
        ball.style.transform = "translate(-50%, -50%) rotate(0deg) scale(1)";
        void ball.offsetWidth;
        ball.style.transition = "";
    }

    function resetKeeper() {
        keeper.style.transition = "left .22s ease, top .22s ease, transform .22s ease";
        keeper.style.left = `${keeperHome}%`;
        keeper.style.top = "17%";
        keeper.style.transform = "translateX(-50%)";
    }

    function newRound() {
        if (finished || paused) return;
        if (roundTimeout) {
            clearTimeout(roundTimeout);
            roundTimeout = 0;
        }
        advancePending = false;

        phase = "ready";
        drag = null;
        flightState = null;
        cancelAnimationFrame(animationId);
        animationId = 0;

        resetBall();
        resetKeeper();
        setPath([]);
        clearPower();

        const requirements = currentRequirements();
        setText(
            "goalText",
            `Забей минимум ${requirements.goals} из ${ROUNDS_PER_LEVEL}, из них не менее ${requirements.targetGoals} — в подсвеченную область`
        );

        target.x = randomBetween(30, 70) * 10;
        target.y = randomBetween(17, 27) * 6;

        keeperHome = randomBetween(38, 62);
        resetKeeper();
        $("targetGlow").style.left = `${target.x / VIEW_WIDTH * 100}%`;
        $("targetGlow").style.top = `${target.y / VIEW_HEIGHT * 100}%`;

        setText("feedback", "Зажми мяч, веди курсор к воротам и отпусти");
        updateHud();
    }

    function pointFromEvent(event) {
        const rect = field.getBoundingClientRect();
        return {
            x: clamp((event.clientX - rect.left) / rect.width * VIEW_WIDTH, 0, VIEW_WIDTH),
            y: clamp((event.clientY - rect.top) / rect.height * VIEW_HEIGHT, 0, VIEW_HEIGHT)
        };
    }

    function isNearBall(event) {
        const rect = ball.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const radius = Math.max(rect.width, rect.height) * 0.8 + 10;
        return Math.hypot(event.clientX - centerX, event.clientY - centerY) <= radius;
    }

    function appendAimPoint(point) {
        if (!drag) return;
        const previous = drag.points[drag.points.length - 1];
        if (Math.hypot(point.x - previous.x, point.y - previous.y) < 2.5) return;

        drag.points.push(point);
        if (drag.points.length > 240) {
            drag.points = drag.points.filter((item, index) => index === 0 || index % 2 === 0);
        }
        drag.last = point;
    }

    function startAim(event) {
        if (paused || finished || phase !== "ready") return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (!isNearBall(event)) return;

        event.preventDefault();
        try {
            field.setPointerCapture(event.pointerId);
        } catch (error) {
        }

        phase = "aim";
        holdStart = performance.now();
        drag = {
            pointerId: event.pointerId,
            points: [{ x: BALL_START.x, y: BALL_START.y }],
            last: { x: BALL_START.x, y: BALL_START.y }
        };

        setPath([]);
        powerLoop();
    }

    function powerLoop() {
        if (phase !== "aim" || !drag) return;
        const heldMs = performance.now() - holdStart;
        const percent = clamp(heldMs / POWER_DURATION * 100, 0, 100);
        powerFill.style.width = `${percent}%`;
        setText("powerValue", `${Math.round(percent)}%`);
        animationId = requestAnimationFrame(powerLoop);
    }

    function moveAim(event) {
        if (phase !== "aim" || !drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();

        appendAimPoint(pointFromEvent(event));
        setPath(drag.points);
    }

    function calculateShotAim(points) {
        const origin = points[0] || BALL_START;
        const endpoint = points[points.length - 1] || BALL_START;
        let pathLength = 0;
        let initialVector = null;
        let previousDirection = null;
        let directionChanges = 0;

        for (let index = 1; index < points.length; index++) {
            const point = points[index];
            const previous = points[index - 1];
            const dx = point.x - previous.x;
            const dy = point.y - previous.y;
            const segmentLength = Math.hypot(dx, dy);
            pathLength += segmentLength;

            if (!initialVector && pathLength >= 24) {
                initialVector = {
                    x: point.x - origin.x,
                    y: point.y - origin.y
                };
            }

            if (segmentLength >= 7) {
                const direction = { x: dx / segmentLength, y: dy / segmentLength };
                if (previousDirection) {
                    const dot = previousDirection.x * direction.x + previousDirection.y * direction.y;
                    if (dot < 0.55) directionChanges++;
                }
                previousDirection = direction;
            }
        }

        const directVector = { x: endpoint.x - origin.x, y: endpoint.y - origin.y };
        if (!initialVector) initialVector = directVector;

        const directLength = Math.hypot(directVector.x, directVector.y);
        const initialLength = Math.hypot(initialVector.x, initialVector.y);
        const initialUnit = initialLength
            ? { x: initialVector.x / initialLength, y: initialVector.y / initialLength }
            : { x: 0, y: -1 };
        const directUnit = directLength
            ? { x: directVector.x / directLength, y: directVector.y / directLength }
            : initialUnit;
        const directionDot = initialUnit.x * directUnit.x + initialUnit.y * directUnit.y;
        const curveRatio = pathLength / Math.max(directLength, 1);

        let signedDeviation = 0;
        let maxDeviation = 0;
        for (const point of points) {
            const relativeX = point.x - origin.x;
            const relativeY = point.y - origin.y;
            const cross = directVector.x * relativeY - directVector.y * relativeX;
            const deviation = directLength ? cross / directLength : 0;
            if (Math.abs(deviation) > maxDeviation) {
                maxDeviation = Math.abs(deviation);
                signedDeviation = deviation;
            }
        }

        const directionReversed = directionDot < 0.48 || directionChanges >= 3;
        const excessiveCurve = curveRatio > 1.52 || directionReversed || directLength < pathLength * 0.48;
        let aimX = endpoint.x;
        let aimY = endpoint.y;
        let curveX = clamp(signedDeviation * 1.35, -92, 92);
        let unstable = false;

        if (excessiveCurve) {
            const goalPlaneY = 160;
            if (initialUnit.y < -0.12) {
                const scale = (goalPlaneY - BALL_START.y) / initialVector.y;
                aimX = BALL_START.x + initialVector.x * scale;
            } else {
                aimX = BALL_START.x + Math.sign(initialUnit.x || signedDeviation || 1) * 900;
            }
            aimY = goalPlaneY;
            const side = Math.sign(signedDeviation || initialUnit.x || 1);
            const lossOfControl = clamp((curveRatio - 1.25) * 115 + maxDeviation * 0.22, 50, 175);
            aimX += side * lossOfControl;
            curveX = side * clamp(45 + maxDeviation * 0.35, 45, 105);
            unstable = true;
        } else {
            const smoothCurve = clamp(maxDeviation / 110, 0, 1);
            curveX *= smoothCurve;
        }

        return {
            x: aimX,
            y: aimY,
            curveX,
            arcHeight: clamp(76 + (1 - (aimY / VIEW_HEIGHT)) * 34, 72, 112),
            unstable
        };
    }

    function getShotPosition(aim, progress) {
        const arc = Math.sin(Math.PI * progress);
        return {
            x: BALL_START.x + (aim.x - BALL_START.x) * progress + aim.curveX * arc,
            y: BALL_START.y + (aim.y - BALL_START.y) * progress - aim.arcHeight * arc
        };
    }

    function buildShotPath(aim) {
        const points = [];
        for (let index = 0; index <= 28; index++) {
            points.push(getShotPosition(aim, index / 28));
        }
        return points;
    }

    function keeperSettings() {
        const levelStep = level - 1;
        return {
            reactionMs: Math.max(190, config.reactionMs - levelStep * 13),
            diveMs: Math.max(225, config.diveMs - levelStep * 20),
            followX: Math.min(0.88, config.followX + levelStep * 0.045),
            followY: Math.min(0.68, config.followY + levelStep * 0.035),
            jitterX: Math.max(12, config.jitterX - levelStep * 3),
            jitterY: Math.max(10, config.jitterY - levelStep * 2),
            saveChance: Math.min(0.42, config.saveChance + levelStep * 0.03)
        };
    }

    function makeKeeperPlan(aim) {
        const settings = keeperSettings();
        const homeX = keeperHome * 10;
        const homeY = 174;

        const lateralDirection = Math.sign(aim.x - homeX) || (Math.random() < 0.5 ? -1 : 1);
        const extraStep = Math.abs(aim.x - homeX) > 45 ? lateralDirection * randomBetween(8, 24) : lateralDirection * randomBetween(4, 13);
        const lateralTravel = Math.max(Math.abs(aim.x - homeX) * settings.followX, 52);
        const predictedX = clamp(
            homeX + lateralDirection * lateralTravel + extraStep + randomBetween(-settings.jitterX, settings.jitterX),
            205,
            795
        );
        const predictedY = clamp(
            homeY + (aim.y - homeY) * settings.followY + randomBetween(-settings.jitterY, settings.jitterY),
            70,
            220
        );

        const leftPercent = clamp(predictedX / 10, 23, 77);
        const topPercent = clamp(predictedY / 6 - 12, 4, 23);
        const centerX = leftPercent * 10;
        const centerY = (topPercent + 12) * 6;
        const direction = Math.sign(predictedX - homeX) || Math.sign(aim.x - homeX) || 1;
        const reachesBall =
            Math.abs(aim.x - centerX) <= 72 &&
            Math.abs(aim.y - centerY) <= 62;

        return {
            reactionMs: settings.reactionMs,
            diveMs: settings.diveMs,
            leftPercent,
            topPercent,
            centerX,
            centerY,
            direction,
            canSave: reachesBall && Math.random() < settings.saveChance
        };
    }

    function applyKeeperDive(plan) {
        keeper.style.transition = `left ${plan.diveMs}ms cubic-bezier(.18,.7,.25,1), top ${plan.diveMs}ms cubic-bezier(.18,.7,.25,1), transform ${plan.diveMs}ms ease`;
        keeper.style.left = `${plan.leftPercent}%`;
        keeper.style.top = `${plan.topPercent}%`;
        keeper.style.transform = `translateX(-50%) rotate(${plan.direction * 31}deg) scale(1.1, 1.06)`;
    }

    function finishAim(event) {
        if (phase !== "aim" || !drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();

        appendAimPoint(pointFromEvent(event));
        cancelAnimationFrame(animationId);
        animationId = 0;

        const points = drag.points.slice();
        const heldMs = performance.now() - holdStart;
        drag = null;

        const furthestPoint = points.reduce((best, point) => {
            return Math.hypot(point.x - BALL_START.x, point.y - BALL_START.y) >
                Math.hypot(best.x - BALL_START.x, best.y - BALL_START.y) ? point : best;
        }, points[0]);
        const furthestDistance = Math.hypot(
            furthestPoint.x - BALL_START.x,
            furthestPoint.y - BALL_START.y
        );
        const aimPoint = calculateShotAim(points);

        if (furthestDistance < 32 || aimPoint.y > BALL_START.y - 18) {
            phase = "ready";
            setPath([]);
            clearPower();
            setText("feedback", "Веди курсор от мяча вверх, в сторону ворот");
            return;
        }

        const strength = clamp(heldMs / POWER_DURATION, 0.32, 1);
        const aim = { ...aimPoint, strength };

        powerFill.style.width = `${Math.round(strength * 100)}%`;
        setText("powerValue", `${Math.round(strength * 100)}%`);
        setPath(buildShotPath(aim));

        phase = "flight";
        launch(aim);
    }

    function launch(aim) {
        ball.classList.add("flying");
        const duration = 650 - aim.strength * 190;
        const keeperPlan = makeKeeperPlan(aim);

        flightState = {
            elapsed: 0,
            lastFrame: 0,
            duration,
            keeperPlan,
            keeperReacted: false,
            frame: null
        };

        function animate(now) {
            const state = flightState;
            if (!state || paused || phase !== "flight") return;

            if (state.lastFrame) state.elapsed += now - state.lastFrame;
            state.lastFrame = now;

            if (!state.keeperReacted && state.elapsed >= state.keeperPlan.reactionMs) {
                applyKeeperDive(state.keeperPlan);
                state.keeperReacted = true;
            }

            const progress = clamp(state.elapsed / state.duration, 0, 1);
            const rect = field.getBoundingClientRect();
            const position = getShotPosition(aim, progress);
            const x = position.x;
            const y = position.y;
            const scale = 1 - 0.48 * progress;
            const rotation = 760 * progress + aim.curveX * progress * 0.8;

            ball.style.left = `${x / VIEW_WIDTH * rect.width}px`;
            ball.style.top = `${y / VIEW_HEIGHT * rect.height}px`;
            ball.style.transform = `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`;

            if (progress < 1) {
                animationId = requestAnimationFrame(animate);
            } else {
                animationId = 0;
                const completedPlan = state.keeperPlan;
                flightState = null;
                resolveShot(aim, completedPlan);
            }
        }

        flightState.frame = animate;
        animationId = requestAnimationFrame(animate);
    }

    function isInsideTarget(aim) {
        const normalizedX = (aim.x - target.x) / TARGET_RADIUS_X;
        const normalizedY = (aim.y - target.y) / TARGET_RADIUS_Y;
        return normalizedX * normalizedX + normalizedY * normalizedY <= 1;
    }

    function resolveShot(aim, keeperPlan) {
        phase = "settle";

        const inGoal =
            aim.x >= GOAL.left && aim.x <= GOAL.right &&
            aim.y >= GOAL.top && aim.y <= GOAL.bottom;
        const saved = inGoal && keeperPlan.canSave;
        const inTarget = inGoal && isInsideTarget(aim);

        let outcome;
        let points = 0;
        let targetGoal = false;

        if (!inGoal) {
            outcome = "Мимо ворот";
            points = -8;
        } else if (saved) {
            outcome = "Вратарь отбил мяч";
            points = -5;

            const rect = field.getBoundingClientRect();
            ball.style.transition = "left .14s ease, top .14s ease, transform .14s ease";
            ball.style.left = `${keeperPlan.centerX / VIEW_WIDTH * rect.width}px`;
            ball.style.top = `${keeperPlan.centerY / VIEW_HEIGHT * rect.height}px`;
            ball.style.transform = "translate(-50%, -50%) rotate(720deg) scale(.52)";
        } else {
            outcome = "Гол";
            goals++;
            if (inTarget) {
                targetHits++;
                targetGoal = true;
                points = 110;
            } else {
                points = 55;
            }
        }

        if (outcome !== "Гол") misses++;

        points = Math.round(points * config.multiplier);
        score += points;
        session.history.push({
            level,
            round,
            outcome,
            points,
            targetHit: targetGoal
        });

        const feedback = targetGoal
            ? `Гол в цель! · +${points} очков`
            : outcome === "Гол"
                ? `Гол! Попади в подсвеченную область для бонуса · +${points} очков`
                : `${outcome} · ${points} очков`;

        setText("feedback", feedback);
        updateHud();
        save();

        roundTimeout = setTimeout(() => {
            roundTimeout = 0;
            if (finished) return;
            if (paused) {
                advancePending = true;
                return;
            }
            advanceAfterShot();
        }, 900);
    }

    function advanceAfterShot() {
        if (finished || paused) return;
        if (round >= ROUNDS_PER_LEVEL) {
            finishLevel(false);
        } else {
            round++;
            newRound();
        }
    }

    function cancelAim(message) {
        if (phase !== "aim") return;
        if (drag && field.hasPointerCapture?.(drag.pointerId)) {
            try {
                field.releasePointerCapture(drag.pointerId);
            } catch (error) {
            }
        }
        cancelAnimationFrame(animationId);
        animationId = 0;
        drag = null;
        phase = "ready";
        setPath([]);
        clearPower();
        if (message) setText("feedback", message);
    }

    function pause() {
        if (finished || paused) return;
        if (phase === "aim") {
            cancelAim("Удар отменён. Нажми на мяч, чтобы попробовать ещё раз");
        }

        paused = true;
        if (flightState) flightState.lastFrame = 0;
        cancelAnimationFrame(animationId);
        animationId = 0;
        $("pauseOverlay").hidden = false;
        $("pauseBtn").textContent = "Продолжить";
        if (timerId) {
            clearInterval(timerId);
            timerId = 0;
        }
    }

    function resume() {
        if (!paused) return;
        paused = false;
        $("pauseOverlay").hidden = true;
        $("pauseBtn").textContent = "Пауза";

        if (phase === "flight" && flightState) {
            flightState.lastFrame = 0;
            animationId = requestAnimationFrame(flightState.frame);
        }
        if (advancePending) {
            advancePending = false;
            advanceAfterShot();
        }
        if (!finished) startTimer();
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
        advancePending = false;
        cancelAnimationFrame(animationId);
        animationId = 0;
        flightState = null;
        phase = "done";

        const requirements = currentRequirements();
        const passed =
            goals >= requirements.goals &&
            targetHits >= requirements.targetGoals;

        if (passed && !completedLevels.includes(level)) {
            completedLevels.push(level);
        }
        save();

        const overlay = $("resultOverlay");
        overlay.hidden = false;
        const resultDetails = `Голы: ${goals} из ${ROUNDS_PER_LEVEL} (нужно ${requirements.goals}). Голы в подсвеченную область: ${targetHits} (нужно ${requirements.targetGoals}).`;

        $("continueBtn").hidden = false;
        $("restartBtn").hidden = true;
        if (level < 3 && passed) {
            setText("resultTitle", `Уровень ${level} пройден!`);
            setText("resultText", `${resultDetails} Открыт следующий уровень.`);
            $("continueBtn").textContent = "Следующий уровень";
            $("continueBtn").onclick = () => {
                level++;
                round = 1;
                goals = 0;
                misses = 0;
                targetHits = 0;
                remaining = config.time;
                finished = false;
                overlay.hidden = true;
                session.level = level;
                save();
                newRound();
                startTimer();
            };
        } else if (level === 3 && passed) {
            setText("resultTitle", "Игра пройдена!");
            setText("resultText", `Все три уровня завершены. ${resultDetails} Итоговый счёт: ${score}.`);
            $("continueBtn").hidden = true;
            $("restartBtn").hidden = false;
        } else {
            setText("resultTitle", timeUp ? "Время вышло" : "Уровень завершён");
            setText("resultText", `Уровень не пройден. ${resultDetails} Следующий уровень останется закрытым.`);
            $("continueBtn").hidden = true;
            $("restartBtn").hidden = false;
        }
    }

    function finishGame() {
        const result = {
            name: session.name,
            score,
            difficulty,
            difficultyLabel: session.difficultyLabel || difficulty,
            completedLevels: completedLevels.length,
            completedAt: new Date().toISOString()
        };
        window.GameStorage.addResult(result);
        window.GameStorage.clearSession();
        location.href = "./rating.html";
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
            setText("resultText", "Не удалось начать новую игру. Проверь доступ к сохранению данных сайта и попробуй ещё раз.");
            return;
        }
        location.href = "./game.html";
    }

    $("pauseBtn").addEventListener("click", () => paused ? resume() : pause());
    $("resumeBtn").addEventListener("click", resume);
    $("restartBtn").addEventListener("click", restartSamePlayer);
    $("finishBtn").addEventListener("click", () => finishLevel(false));

    field.addEventListener("pointerdown", startAim);
    field.addEventListener("pointermove", moveAim);
    field.addEventListener("pointerup", finishAim);
    field.addEventListener("pointercancel", () => {
        cancelAim("Жест отменён. Попробуй ещё раз");
    });

    window.addEventListener("blur", () => {
        cancelAim("Удар отменён. Нажми на мяч, чтобы попробовать ещё раз");
    });

    newRound();
    startTimer();
})();
