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
    const MAX_DRAW_LENGTH = 680;
    const MAX_DRAW_POINTS = 240;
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
        if (resultTimeout) { clearTimeout(resultTimeout); resultTimeout = 0; }
        const shotResult = $("shotResult");
        if (shotResult) shotResult.className = "shot-result";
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

        setText("feedback", "");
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
        if (!drag || drag.length >= MAX_DRAW_LENGTH) return false;
        const previous = drag.points[drag.points.length - 1];
        const distance = pointDistance(previous, point);
        if (distance < 2.5) return false;

        const remaining = MAX_DRAW_LENGTH - drag.length;
        const acceptedDistance = Math.min(distance, remaining);
        const ratio = acceptedDistance / distance;
        const acceptedPoint = {
            x: previous.x + (point.x - previous.x) * ratio,
            y: previous.y + (point.y - previous.y) * ratio
        };

        drag.points.push(acceptedPoint);
        drag.length += acceptedDistance;
        if (drag.points.length > MAX_DRAW_POINTS) {
            const reduced = [];
            const step = (drag.points.length - 1) / (MAX_DRAW_POINTS - 1);
            for (let index = 0; index < MAX_DRAW_POINTS; index++) {
                reduced.push(drag.points[Math.round(index * step)]);
            }
            drag.points = reduced;
        }
        drag.last = acceptedPoint;
        drag.limitReached = acceptedDistance < distance || drag.length >= MAX_DRAW_LENGTH;
        return true;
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
            last: { x: BALL_START.x, y: BALL_START.y },
            length: 0,
            limitReached: false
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

        if (appendAimPoint(pointFromEvent(event))) {
            setPath(smoothStroke(drag.points));
        }
    }

    function pointDistance(a, b) {
        return Math.hypot(b.x - a.x, b.y - a.y);
    }

    function resamplePath(points, count) {
        if (!points || points.length < 2) return points ? points.slice() : [];

        const lengths = [0];
        let totalLength = 0;
        for (let index = 1; index < points.length; index++) {
            totalLength += pointDistance(points[index - 1], points[index]);
            lengths.push(totalLength);
        }

        if (totalLength < 0.001) return Array.from({ length: count }, () => ({ ...points[0] }));

        const result = [];
        let segment = 1;
        for (let index = 0; index < count; index++) {
            const wanted = totalLength * index / (count - 1);
            while (segment < lengths.length - 1 && lengths[segment] < wanted) segment++;
            const startLength = lengths[segment - 1];
            const segmentLength = Math.max(0.001, lengths[segment] - startLength);
            const t = clamp((wanted - startLength) / segmentLength, 0, 1);
            const a = points[segment - 1];
            const b = points[segment];
            result.push({
                x: a.x + (b.x - a.x) * t,
                y: a.y + (b.y - a.y) * t
            });
        }
        result[0] = { ...points[0] };
        result[result.length - 1] = { ...points[points.length - 1] };
        return result;
    }

    function catmullRomPoint(p0, p1, p2, p3, t) {
        const t2 = t * t;
        const t3 = t2 * t;
        return {
            x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
            y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        };
    }

    function smoothStroke(points) {
        const cleaned = [];
        for (const point of points || []) {
            if (!cleaned.length || pointDistance(cleaned[cleaned.length - 1], point) >= 3.5) {
                cleaned.push({ x: point.x, y: point.y });
            }
        }

        if (cleaned.length < 2) return [{ ...BALL_START }, { ...BALL_START }];

        if (cleaned.length > 84) {
            const reduced = [];
            const step = (cleaned.length - 1) / 83;
            for (let index = 0; index < 84; index++) {
                reduced.push(cleaned[Math.round(index * step)]);
            }
            cleaned.splice(0, cleaned.length, ...reduced);
        }

        const filtered = cleaned.map((point, index) => {
            if (index === 0 || index === cleaned.length - 1) return { ...point };
            const previous = cleaned[index - 1];
            const next = cleaned[index + 1];
            return {
                x: previous.x * 0.2 + point.x * 0.6 + next.x * 0.2,
                y: previous.y * 0.2 + point.y * 0.6 + next.y * 0.2
            };
        });

        const dense = [filtered[0]];
        for (let index = 0; index < filtered.length - 1; index++) {
            const p0 = filtered[Math.max(0, index - 1)];
            const p1 = filtered[index];
            const p2 = filtered[index + 1];
            const p3 = filtered[Math.min(filtered.length - 1, index + 2)];
            for (let step = 1; step <= 6; step++) {
                dense.push(catmullRomPoint(p0, p1, p2, p3, step / 6));
            }
        }

        return resamplePath(dense, 64);
    }

    function analyzeStrokeCurvature(stroke) {
        const start = BALL_START;
        const end = stroke[stroke.length - 1] || BALL_START;
        const chordX = end.x - start.x;
        const chordY = end.y - start.y;
        const chordLen = Math.max(Math.hypot(chordX, chordY), 1);

        let maxAbsDeviation = 0;
        let signedMaxDeviation = 0;

        for (let index = 1; index < stroke.length - 1; index++) {
            const p = stroke[index];
            const deviation = (chordX * (p.y - start.y) - chordY * (p.x - start.x)) / chordLen;
            if (Math.abs(deviation) > maxAbsDeviation) {
                maxAbsDeviation = Math.abs(deviation);
                signedMaxDeviation = deviation;
            }
        }

        const curveRatio = signedMaxDeviation / Math.max(chordLen * 0.15, 50);
        return clamp(curveRatio, -1.3, 1.3);
    }

    function applyAimAssist(rawX, rawY) {
        let aimX = rawX;
        let aimY = rawY;

        const assistXRange = 70;
        const assistYRange = 55;

        if (aimX < GOAL.left) {
            const gap = GOAL.left - aimX;
            if (gap < assistXRange) {
                const weight = 1 - gap / assistXRange;
                const target = GOAL.left + 25;
                aimX += (target - aimX) * weight;
            }
        } else if (aimX > GOAL.right) {
            const gap = aimX - GOAL.right;
            if (gap < assistXRange) {
                const weight = 1 - gap / assistXRange;
                const target = GOAL.right - 25;
                aimX += (target - aimX) * weight;
            }
        }

        if (aimY > GOAL.bottom) {
            const gap = aimY - GOAL.bottom;
            if (gap < assistYRange) {
                const weight = 1 - gap / assistYRange;
                const target = GOAL.bottom - 22;
                aimY += (target - aimY) * weight;
            }
        } else if (aimY < GOAL.top) {
            const gap = GOAL.top - aimY;
            if (gap < assistYRange) {
                const weight = 1 - gap / assistYRange;
                const target = GOAL.top + 20;
                aimY += (target - aimY) * weight;
            }
        }

        aimX = clamp(aimX, GOAL.left - 95, GOAL.right + 95);
        aimY = clamp(aimY, GOAL.top - 45, GOAL.bottom + 85);

        return { x: aimX, y: aimY };
    }

    function calculateShotAim(points) {
        const stroke = smoothStroke(points);
        const endpoint = stroke[stroke.length - 1] || BALL_START;
        const curvature = analyzeStrokeCurvature(stroke);
        const assisted = applyAimAssist(endpoint.x, endpoint.y);
        const chordLen = pointDistance(BALL_START, endpoint);

        return {
            x: assisted.x,
            y: assisted.y,
            stroke,
            strokeLength: chordLen,
            magnusBase: curvature * 11,
            usedFallback: false
        };
    }

    function buildShotPath(aim) {
        const start = { x: BALL_START.x, y: BALL_START.y };
        const end = { x: aim.x, y: aim.y };
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.max(Math.hypot(dx, dy), 1);
        const perpX = -dy / length;
        const perpY = dx / length;
        const midX = (start.x + end.x) / 2;
        const midY = (start.y + end.y) / 2;
        const bend = clamp(aim.magnus * 8, -80, 80);
        const lift = aim.lift;
        const ctrlX = midX + perpX * bend;
        const ctrlY = midY + perpY * bend - lift * 2;

        const dense = [];
        const samples = 96;
        for (let index = 0; index <= samples; index++) {
            const t = index / samples;
            const mt = 1 - t;
            dense.push({
                x: mt * mt * start.x + 2 * mt * t * ctrlX + t * t * end.x,
                y: mt * mt * start.y + 2 * mt * t * ctrlY + t * t * end.y
            });
        }

        const trajectory = resamplePath(dense, 64);
        trajectory[0] = { ...BALL_START };
        trajectory[trajectory.length - 1] = { x: aim.x, y: aim.y };
        return trajectory;
    }

    function getShotPosition(aim, progress) {
        const trajectory = aim.trajectory;
        const scaled = clamp(progress, 0, 1) * (trajectory.length - 1);
        const index = Math.floor(scaled);
        const nextIndex = Math.min(trajectory.length - 1, index + 1);
        const mix = scaled - index;
        const a = trajectory[index];
        const b = trajectory[nextIndex];
        return {
            x: a.x + (b.x - a.x) * mix,
            y: a.y + (b.y - a.y) * mix
        };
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
        const aim = {
            ...aimPoint,
            strength,
            lift: 10 + strength * 16,
            magnus: aimPoint.magnusBase * (0.68 + strength * 0.32)
        };
        aim.trajectory = buildShotPath(aim);
        aim.flightLength = aim.trajectory.reduce((length, point, index) => {
            return index ? length + pointDistance(aim.trajectory[index - 1], point) : length;
        }, 0);

        powerFill.style.width = `${Math.round(strength * 100)}%`;
        setText("powerValue", `${Math.round(strength * 100)}%`);
        setPath(aim.trajectory);

        phase = "flight";
        launch(aim);
    }

    function launch(aim) {
        ball.classList.add("flying");
        const duration = clamp(440 + aim.flightLength * 0.38 - aim.strength * 125, 470, 780);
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
            const scale = 1 - 0.4 * progress;
            const rotation = 760 * progress + aim.magnus * progress * 3.2;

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

    let resultTimeout = 0;

    function showShotResult(outcome) {
        const result = $("shotResult");
        if (!result) return;
        if (resultTimeout) clearTimeout(resultTimeout);
        result.textContent = outcome === "Гол" ? "ГОЛ" : outcome === "Вратарь отбил мяч" ? "СЕЙВ" : "МИМО";
        result.className = `shot-result visible ${outcome === "Гол" ? "is-goal" : outcome === "Вратарь отбил мяч" ? "is-save" : "is-miss"}`;
        resultTimeout = setTimeout(() => {
            result.classList.remove("visible");
            resultTimeout = 0;
        }, 720);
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

        setText("feedback", `+${points} очков`);
        showShotResult(outcome);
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