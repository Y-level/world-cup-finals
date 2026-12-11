(function () {
    "use strict";

    window.bootMatch1v1Game = function () {
        const $ = function (id) { return document.getElementById(id); };
        const session = window.GameStorage && window.GameStorage.getSession();

        if (!session || !session.name) {
            location.replace("./index.html");
            return;
        }

        const playerNames = {
            left: String(session.name || "Игрок 1"),
            right: String(session.player2Name || "Игрок 2")
        };
        const MATCH_SECONDS = 120;
        const GRAVITY_FACTOR = 3.1;
        const BALL_FRICTION = 1.85;
        const MAX_LEAN = 25;
        const GOAL_SETTLE_MS = 720;
        const GOAL_RESET_DELAY_MS = 280;
        const GOAL_RESET_DURATION_MS = 460;
        const GOAL_MAX_WAIT_MS = 2600;
        const AIR_SPEED_RATIO = 0.25;
        const AIR_SPEED_MIN = 160;
        const AIR_SPEED_MAX = 320;
        const AIR_ACCEL_PRESSED = 24;
        const AIR_ACCEL_RELEASED = 14;
        const AIR_LEAN_RATE_PRESSED = 16;
        const AIR_LEAN_RATE_RELEASED = 10;
        const keys = new Set();
        const field = $("field");
        const ball = $("ball");
        const resultLabel = $("shotResult");
        const pauseOverlay = $("pauseOverlay");
        const resultOverlay = $("resultOverlay");
        const pauseButton = $("pauseBtn");
        const finishButton = $("finishBtn");
        const resumeButton = $("resumeBtn");
        const restartButton = $("restartBtn");
        const finishGameButton = $("finishGameBtn");
        const timerElement = $("timer");
        const scoreElement = $("score");
        const playerElement = $("player");
        const modeElement = $("mode");
        const roundElement = $("round");
        const goalText = $("goalText");
        const feedback = $("feedback");
        const fieldShell = field.closest(".penalty-app");
        const hint = fieldShell.querySelector(".hint");
        const taskCaption = fieldShell.querySelector(".taskbar small");
        const levelElement = $("level");
        const goalsElement = $("goals");
        const missesElement = $("misses");

        document.body.classList.add("match1v1-mode");

        [$("goal"), $("keeper"), $("trajectory"), fieldShell.querySelector(".power-wrap")].forEach(function (element) {
            if (element) element.hidden = true;
        });

        if (levelElement && levelElement.parentElement) levelElement.parentElement.hidden = true;
        if (goalsElement && goalsElement.parentElement) goalsElement.parentElement.hidden = true;
        if (missesElement && missesElement.parentElement) missesElement.parentElement.hidden = true;

        playerElement.parentElement.firstChild.textContent = "Игроки ";
        playerElement.textContent = playerNames.left + " / " + playerNames.right;
        modeElement.textContent = "Матч 1 на 1";
        scoreElement.parentElement.firstChild.textContent = "Счёт ";
        scoreElement.setAttribute("aria-live", "polite");
        roundElement.textContent = "1 НА 1";
        if (taskCaption) taskCaption.firstChild.textContent = "МАТЧ ";
        if (goalText) goalText.textContent = "Забейте мяч в ворота соперника.";
        if (hint) hint.textContent = "Игрок 1: A / D — наклон, W — прыжок в сторону наклона, F — поднять ногу / ударить. Игрок 2: ← / → — наклон, ↑ — прыжок в сторону наклона, Enter — поднять ногу / ударить.";
        if (finishButton) finishButton.textContent = "Завершить матч";
        if (finishGameButton) finishGameButton.textContent = "На старт";
        if (restartButton) restartButton.textContent = "Сыграть ещё раз";

        function createImage(className, src, alt) {
            const image = document.createElement("img");
            image.className = className;
            image.src = src;
            image.alt = alt || "";
            image.draggable = false;
            image.decoding = "async";
            return image;
        }

        const leftGoal = createImage("match-goal match-goal-left", "./assets/goal_left.png", "Левые футбольные ворота");
        const rightGoal = createImage("match-goal match-goal-right", "./assets/goal_right.png", "Правые футбольные ворота");
        const leftPlayer = document.createElement("div");
        leftPlayer.className = "match-player match-player-left";
        leftPlayer.setAttribute("aria-label", playerNames.left);
        const leftBody = createImage("match-player__body", "./assets/player_left.png", "");
        const leftLeg = createImage("match-player__leg", "./assets/player_left_leg.png", "");
        leftPlayer.append(leftBody, leftLeg);
        const rightPlayer = document.createElement("div");
        rightPlayer.className = "match-player match-player-right";
        rightPlayer.setAttribute("aria-label", playerNames.right);
        const rightBody = createImage("match-player__body", "./assets/player_right.png", "");
        const rightLeg = createImage("match-player__leg", "./assets/player_right_leg.png", "");
        rightPlayer.append(rightBody, rightLeg);

        field.insertBefore(leftGoal, ball);
        field.insertBefore(rightGoal, ball);
        field.insertBefore(leftPlayer, ball);
        field.insertBefore(rightPlayer, ball);

        const scores = { left: 0, right: 0 };
        const players = {
            left: {
                side: "left",
                element: leftPlayer,
                leg: leftLeg,
                x: 0,
                jump: 0,
                jumpVelocity: 0,
                jumpVX: 0,
                jumpStartX: 0,
                jumpLean: 0,
                jumpElapsed: 0,
                jumpDuration: 0,
                lean: 0,
                cooldown: 0,
                kickUntil: 0,
                moving: false,
                previousX: 0
            },
            right: {
                side: "right",
                element: rightPlayer,
                leg: rightLeg,
                x: 0,
                jump: 0,
                jumpVelocity: 0,
                jumpVX: 0,
                jumpStartX: 0,
                jumpLean: 0,
                jumpElapsed: 0,
                jumpDuration: 0,
                lean: 0,
                cooldown: 0,
                kickUntil: 0,
                moving: false,
                previousX: 0
            }
        };
        const ballState = {
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            rotation: 0,
            lastKicker: null,
            ignoreKickerUntil: 0
        };

        let width = 0;
        let height = 0;
        let remaining = MATCH_SECONDS;
        let paused = false;
        let finished = false;
        let savingResult = false;
        let timerId = 0;
        let animationId = 0;
        let lastFrame = 0;
        let goalSequence = null;
        let lastGoalLabelTimer = 0;
        let goalBoxesCache = null;
        let goalBoxesCacheKey = "";
        let debugEnabled = false;
        let debugLayer = null;
        let debugEls = null;

        function clamp(value, min, max) {
            return Math.max(min, Math.min(max, value));
        }

        function fieldFloor() {
            return height * 0.815;
        }

        function ballRadius() {
            return Math.max(14, (ball.offsetWidth || width * 0.044) * 0.42);
        }

        function airSpeed() {
            return clamp(width * AIR_SPEED_RATIO, AIR_SPEED_MIN, AIR_SPEED_MAX);
        }

        function measureGoalBoxes() {
            if (!width || !height || !leftGoal || !rightGoal) return null;
            const key = width + "x" + height + "_" + (leftGoal.complete ? 1 : 0) + (rightGoal.complete ? 1 : 0);
            if (goalBoxesCache && goalBoxesCacheKey === key) return goalBoxesCache;
            const fieldRect = field.getBoundingClientRect();
            function boxOf(img) {
                const r = img.getBoundingClientRect();
                if (!r.width || !r.height) return null;
                const nw = img.naturalWidth;
                const nh = img.naturalHeight;
                if (!nw || !nh) {
                    return {
                        left: r.left - fieldRect.left,
                        right: r.right - fieldRect.left,
                        top: r.top - fieldRect.top,
                        bottom: r.bottom - fieldRect.top
                    };
                }
                const scale = Math.min(r.width / nw, r.height / nh);
                const contentW = nw * scale;
                const contentH = nh * scale;
                const offX = (r.width - contentW) / 2;
                const offY = r.height - contentH;
                const left = r.left - fieldRect.left + offX;
                const top = r.top - fieldRect.top + offY;
                return {
                    left: left,
                    right: left + contentW,
                    top: top,
                    bottom: top + contentH
                };
            }
            const left = boxOf(leftGoal);
            const right = boxOf(rightGoal);
            goalBoxesCache = left && right ? { left: left, right: right } : null;
            goalBoxesCacheKey = key;
            return goalBoxesCache;
        }

        function playerBoundsX(playerWidth) {
            const half = (playerWidth || 0) * 0.5;
            const goals = measureGoalBoxes();
            if (!goals) {
                return { min: half + 2, max: Math.max(half + 2, width - half - 2) };
            }
            const min = goals.left.right + half + 2;
            const max = goals.right.left - half - 2;
            if (max <= min) {
                return { min: half + 2, max: Math.max(half + 2, width - half - 2) };
            }
            return { min: min, max: max };
        }

        function initDebugLayer() {
            debugLayer = document.createElement("div");
            debugLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:9999;display:none;";
            field.appendChild(debugLayer);

            function mk(color, dashed) {
                const el = document.createElement("div");
                el.style.cssText = "position:absolute;border:1px solid " + color + ";" +
                    (dashed ? "border-style:dashed;" : "") +
                    "box-sizing:border-box;pointer-events:none;";
                debugLayer.appendChild(el);
                return el;
            }

            function mkLine(color) {
                const el = document.createElement("div");
                el.style.cssText = "position:absolute;width:2px;background:" + color + ";pointer-events:none;";
                debugLayer.appendChild(el);
                return el;
            }

            debugEls = {
                leftGoal: mk("#ff3b3b"),
                rightGoal: mk("#ff3b3b"),
                leftPocket: mk("#ffd23b", true),
                rightPocket: mk("#ffd23b", true),
                leftGoalLine: mkLine("#ff8c1a"),
                rightGoalLine: mkLine("#ff8c1a"),
                playerMin: mkLine("#3bff6e"),
                playerMax: mkLine("#3bff6e"),
                leftPlayerBox: mk("#3bd4ff", true),
                rightPlayerBox: mk("#3bd4ff", true),
                ballRadius: mk("#ff3bdf", true)
            };
            debugEls.ballRadius.style.borderRadius = "50%";

            const legend = document.createElement("div");
            legend.style.cssText = "position:absolute;left:8px;top:8px;padding:6px 8px;background:rgba(0,0,0,0.72);color:#fff;font:12px/1.4 monospace;border-radius:4px;pointer-events:none;white-space:pre;";
            legend.textContent = [
                "DEBUG [~] toggle",
                "red   — реальный rect ворот",
                "orange — линия ворот (goal line)",
                "yellow — pocket (мяч тут лежит)",
                "green — границы центра игроков",
                "cyan  — hitbox игроков",
                "magenta — радиус мяча"
            ].join("\n");
            debugLayer.appendChild(legend);
        }

        function updateDebugLayer() {
            if (!debugEnabled || !debugEls) return;
            const goals = measureGoalBoxes();
            const radius = ballRadius();
            const fieldRect = field.getBoundingClientRect();

            function setRect(el, box) {
                el.style.display = "block";
                el.style.left = box.left + "px";
                el.style.top = box.top + "px";
                el.style.width = Math.max(0, box.right - box.left) + "px";
                el.style.height = Math.max(0, box.bottom - box.top) + "px";
            }

            if (goals) {
                setRect(debugEls.leftGoal, goals.left);
                setRect(debugEls.rightGoal, goals.right);

                const floorY = fieldFloor();
                const lp = {
                    left: goals.left.left + radius + 1,
                    right: goals.left.right - radius - 1,
                    top: goals.left.top + radius,
                    bottom: Math.min(goals.left.bottom - radius, floorY)
                };
                const rp = {
                    left: goals.right.left + radius + 1,
                    right: goals.right.right - radius - 1,
                    top: goals.right.top + radius,
                    bottom: Math.min(goals.right.bottom - radius, floorY)
                };
                setRect(debugEls.leftPocket, lp);
                setRect(debugEls.rightPocket, rp);

                debugEls.leftGoalLine.style.display = "block";
                debugEls.leftGoalLine.style.left = (goals.left.right - 1) + "px";
                debugEls.leftGoalLine.style.top = goals.left.top + "px";
                debugEls.leftGoalLine.style.height = (goals.left.bottom - goals.left.top) + "px";

                debugEls.rightGoalLine.style.display = "block";
                debugEls.rightGoalLine.style.left = (goals.right.left - 1) + "px";
                debugEls.rightGoalLine.style.top = goals.right.top + "px";
                debugEls.rightGoalLine.style.height = (goals.right.bottom - goals.right.top) + "px";

                const lw = players.left.element.offsetWidth || width * 0.12;
                const rw = players.right.element.offsetWidth || width * 0.12;
                const lb = playerBoundsX(lw);
                const rb = playerBoundsX(rw);
                const topY = height * 0.1;
                const bottomY = height * 0.9;

                debugEls.playerMin.style.display = "block";
                debugEls.playerMin.style.left = (Math.min(lb.min, rb.min)) + "px";
                debugEls.playerMin.style.top = topY + "px";
                debugEls.playerMin.style.height = (bottomY - topY) + "px";

                debugEls.playerMax.style.display = "block";
                debugEls.playerMax.style.left = (Math.max(lb.max, rb.max)) + "px";
                debugEls.playerMax.style.top = topY + "px";
                debugEls.playerMax.style.height = (bottomY - topY) + "px";
            } else {
                ["leftGoal", "rightGoal", "leftPocket", "rightPocket", "leftGoalLine", "rightGoalLine", "playerMin", "playerMax"].forEach(function (k) {
                    debugEls[k].style.display = "none";
                });
            }

            [["leftPlayerBox", players.left], ["rightPlayerBox", players.right]].forEach(function (pair) {
                const el = debugEls[pair[0]];
                const p = pair[1];
                const rect = p.element.getBoundingClientRect();
                if (!rect.width || !rect.height) { el.style.display = "none"; return; }
                const insetX = rect.width * 0.22;
                el.style.display = "block";
                el.style.left = (rect.left - fieldRect.left + insetX) + "px";
                el.style.top = (rect.top - fieldRect.top + rect.height * 0.07) + "px";
                el.style.width = Math.max(0, rect.width - insetX * 2) + "px";
                el.style.height = Math.max(0, rect.height * 0.93) + "px";
            });

            const br = debugEls.ballRadius;
            br.style.display = "block";
            br.style.width = (radius * 2) + "px";
            br.style.height = (radius * 2) + "px";
            br.style.left = (ballState.x - radius) + "px";
            br.style.top = (ballState.y - radius) + "px";
        }

        function toggleDebug() {
            debugEnabled = !debugEnabled;
            if (debugLayer) debugLayer.style.display = debugEnabled ? "block" : "none";
            if (debugEnabled) updateDebugLayer();
        }

        function updateHud() {
            scoreElement.textContent = scores.left + " : " + scores.right;
            timerElement.textContent = remaining;
        }

        function renderPlayers() {
            Object.keys(players).forEach(function (side) {
                const player = players[side];
                const bounds = playerBoundsX(player.element.offsetWidth || width * 0.12);
                player.x = clamp(player.x, bounds.min, bounds.max);
                player.element.style.left = (player.x / width * 100) + "%";
                player.element.style.setProperty("--match-jump", player.jump + "px");
                player.element.style.setProperty("--match-lean", player.lean + "deg");
            });
        }

        function renderBall() {
            ball.style.left = (ballState.x / width * 100) + "%";
            ball.style.top = (ballState.y / height * 100) + "%";
            ball.style.transform = "translate(-50%, -50%) rotate(" + ballState.rotation + "deg)";
        }

        function resetBall() {
            ballState.x = width * 0.5;
            ballState.y = fieldFloor();
            ballState.vx = 0;
            ballState.vy = 0;
            ballState.rotation = 0;
            ball.classList.remove("flying");
            renderBall();
        }

        function resetPlayers() {
            const leftBounds = playerBoundsX(players.left.element.offsetWidth || width * 0.12);
            const rightBounds = playerBoundsX(players.right.element.offsetWidth || width * 0.12);
            players.left.x = clamp(width * 0.2, leftBounds.min, leftBounds.max);
            players.right.x = clamp(width * 0.8, rightBounds.min, rightBounds.max);
            players.left.jump = 0;
            players.right.jump = 0;
            players.left.jumpVelocity = 0;
            players.right.jumpVelocity = 0;
            [players.left, players.right].forEach(function (player) {
                player.jumpVX = 0;
                player.jumpStartX = player.x;
                player.jumpLean = 0;
                player.jumpElapsed = 0;
                player.jumpDuration = 0;
                player.lean = 0;
            });
            players.left.previousX = players.left.x;
            players.right.previousX = players.right.x;
            players.left.element.classList.remove("is-moving");
            players.right.element.classList.remove("is-moving");
            renderPlayers();
        }

        function resizeField() {
            const nextWidth = field.clientWidth;
            const nextHeight = field.clientHeight;
            if (!nextWidth || !nextHeight) return;
            if (width && height) {
                const scaleX = nextWidth / width;
                const scaleY = nextHeight / height;
                players.left.x *= scaleX;
                players.right.x *= scaleX;
                players.left.jump *= scaleY;
                players.right.jump *= scaleY;
                ballState.x *= scaleX;
                ballState.y *= scaleY;
                ballState.vx *= scaleX;
                ballState.vy *= scaleY;
            } else {
                width = nextWidth;
                height = nextHeight;
                resetPlayers();
                resetBall();
                return;
            }
            width = nextWidth;
            height = nextHeight;
            goalBoxesCache = null;
            goalBoxesCacheKey = "";
            ballState.y = Math.min(ballState.y, fieldFloor());
            renderPlayers();
            renderBall();
        }

        function startKickAnimation(player, now) {
            player.kickUntil = now + 210;
            player.leg.classList.remove("is-kicking");
            void player.leg.offsetWidth;
            player.leg.classList.add("is-kicking");
            window.setTimeout(function () {
                if (performance.now() >= player.kickUntil) player.leg.classList.remove("is-kicking");
            }, 220);
        }

        function getPlayerDirection(player) {
            return player.side === "left"
                ? (Number(keys.has("KeyD")) - Number(keys.has("KeyA")))
                : (Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft")));
        }

        function jumpPlayer(player) {
            if (paused || finished || goalSequence || player.jump > 0 || player.jumpVelocity > 0) return;
            const direction = getPlayerDirection(player);
            const jumpDirection = direction || Math.sign(player.lean);
            player.jumpVelocity = height * 1.45;
            player.jumpVX = jumpDirection * airSpeed() * 0.6;
            player.jumpStartX = player.x;
            player.jumpLean = jumpDirection ? jumpDirection * MAX_LEAN : player.lean;
            player.lean = player.jumpLean;
            player.jumpElapsed = 0;
            player.jumpDuration = (2 * player.jumpVelocity) / (height * GRAVITY_FACTOR);
        }

        function kickPlayer(player) {
            if (paused || finished || goalSequence) return;
            const now = performance.now();
            if (now < player.cooldown) return;
            player.cooldown = now + 360;
            startKickAnimation(player, now);

            const footX = player.x + (player.side === "left" ? 1 : -1) * width * 0.025;
            const footY = fieldFloor() - player.jump - height * 0.035;
            const reachX = Math.max(80, width * 0.105);
            const reachY = height * 0.22;
            const ballIsReachable = Math.abs(ballState.x - footX) <= reachX && Math.abs(ballState.y - footY) <= reachY;
            if (!ballIsReachable) {
                feedback.textContent = playerNames[player.side] + " поднимает ногу.";
                return;
            }

            const direction = player.side === "left" ? 1 : -1;
            const speed = clamp(width * 0.82, 520, 900);
            ballState.vx = direction * speed;
            ballState.vy = -height * (player.jump > 18 ? 1.28 : 1.08);
            ballState.lastKicker = player.side;
            ballState.ignoreKickerUntil = now + 150;
            ball.classList.add("flying");
            goalText.textContent = playerNames[player.side] + " наносит удар!";
            feedback.textContent = "Удар! Мяч летит к воротам соперника.";
        }

        function registerGoal(scoringSide, goalSide, radius, now) {
            if (goalSequence || finished) return;
            scores[scoringSide]++;
            updateHud();
            const scorer = playerNames[scoringSide];
            feedback.textContent = "Гол забил " + scorer + "!";
            goalText.textContent = "Гол! " + scorer + " забивает.";
            resultLabel.textContent = "ГОЛ!";
            resultLabel.className = "shot-result visible is-goal";
            clearTimeout(lastGoalLabelTimer);
            lastGoalLabelTimer = window.setTimeout(function () {
                if (!finished && !goalSequence) resultLabel.classList.remove("visible");
            }, 4200);

            const goals = measureGoalBoxes();
            if (goals) {
                const g = goalSide === "left" ? goals.left : goals.right;
                const minPocket = g.left + radius + 1;
                const maxPocket = g.right - radius - 1;
                ballState.x = minPocket <= maxPocket
                    ? clamp(ballState.x, minPocket, maxPocket)
                    : (g.left + g.right) / 2;
            }
            ballState.vx *= 0.72;
            ballState.vy *= 0.72;
            keys.clear();
            goalSequence = {
                side: goalSide,
                enteredAt: now,
                settledSince: 0,
                resetAt: 0,
                transition: null
            };
            session.matchScore = { left: scores.left, right: scores.right };
            window.GameStorage.saveSession(session);
        }

        function updateBallInsideGoal(dt, radius) {
            const goals = measureGoalBoxes();
            if (!goals) return;
            const g = goalSequence.side === "left" ? goals.left : goals.right;
            const floor = fieldFloor();
            const minX = g.left + radius + 1;
            const maxX = g.right - radius - 1;
            const minY = g.top + radius;
            const maxY = Math.min(g.bottom - radius, floor);

            ballState.vy += height * GRAVITY_FACTOR * dt;
            ballState.x += ballState.vx * dt;
            ballState.y += ballState.vy * dt;
            ballState.rotation += Math.abs(ballState.vx) * dt * 0.42;
            ballState.vx *= Math.exp(-5.2 * dt);

            if (ballState.x < minX) {
                ballState.x = minX;
                ballState.vx = Math.abs(ballState.vx) * 0.14;
            } else if (ballState.x > maxX) {
                ballState.x = maxX;
                ballState.vx = -Math.abs(ballState.vx) * 0.14;
            }

            if (ballState.y < minY) {
                ballState.y = minY;
                ballState.vy = Math.abs(ballState.vy) * 0.16;
            }
            if (ballState.y >= maxY) {
                ballState.y = maxY;
                if (Math.abs(ballState.vy) > height * 0.055) {
                    ballState.vy = -Math.abs(ballState.vy) * 0.16;
                } else {
                    ballState.vy = 0;
                    ballState.vx *= Math.exp(-6.5 * dt);
                }
            }

            if (Math.abs(ballState.vx) < 7) ballState.vx = 0;
            if (Math.abs(ballState.vy) < 7) ballState.vy = 0;
        }

        function beginGoalReset(now) {
            goalSequence.transition = {
                startedAt: now,
                duration: GOAL_RESET_DURATION_MS,
                ballX: ballState.x,
                ballY: ballState.y,
                ballRotation: ballState.rotation,
                leftX: players.left.x,
                rightX: players.right.x,
                leftJump: players.left.jump,
                rightJump: players.right.jump,
                leftLean: players.left.lean,
                rightLean: players.right.lean
            };
            ballState.vx = 0;
            ballState.vy = 0;
            players.left.jumpVelocity = 0;
            players.right.jumpVelocity = 0;
            players.left.jumpVX = 0;
            players.right.jumpVX = 0;
        }

        function updateGoalSequence(dt, now) {
            if (goalSequence.transition) {
                const transition = goalSequence.transition;
                const progress = clamp((now - transition.startedAt) / transition.duration, 0, 1);
                const eased = progress * progress * (3 - 2 * progress);
                ballState.x = transition.ballX + (width * 0.5 - transition.ballX) * eased;
                ballState.y = transition.ballY + (fieldFloor() - transition.ballY) * eased;
                ballState.rotation = transition.ballRotation * (1 - eased);
                players.left.x = transition.leftX + (width * 0.2 - transition.leftX) * eased;
                players.right.x = transition.rightX + (width * 0.8 - transition.rightX) * eased;
                players.left.jump = transition.leftJump * (1 - eased);
                players.right.jump = transition.rightJump * (1 - eased);
                players.left.lean = transition.leftLean * (1 - eased);
                players.right.lean = transition.rightLean * (1 - eased);
                if (progress >= 1) {
                    goalSequence = null;
                    resultLabel.classList.remove("visible");
                    resetPlayers();
                    resetBall();
                    goalText.textContent = "Мяч в центре. Игра продолжается!";
                    feedback.textContent = "Продолжайте матч.";
                }
                return;
            }

            updateBallInsideGoal(dt, ballRadius());
            const settled = Math.abs(ballState.vx) < 9 && Math.abs(ballState.vy) < 9 && ballState.y >= fieldFloor() - 1;
            if (settled) {
                if (!goalSequence.settledSince) goalSequence.settledSince = now;
                if (now - goalSequence.settledSince >= GOAL_SETTLE_MS && !goalSequence.resetAt) {
                    goalSequence.resetAt = now + GOAL_RESET_DELAY_MS;
                }
            } else {
                goalSequence.settledSince = 0;
            }

            if (goalSequence.resetAt && now >= goalSequence.resetAt) {
                beginGoalReset(now);
                return;
            }

            if (now - goalSequence.enteredAt >= GOAL_MAX_WAIT_MS) {
                beginGoalReset(now);
            }
        }

        function updatePlayer(player, dt, now) {
            player.previousX = player.x;
            const direction = getPlayerDirection(player);
            const bounds = playerBoundsX(player.element.offsetWidth || width * 0.12);
            const minX = bounds.min;
            const maxX = bounds.max;
            const airborne = player.jump > 0 || player.jumpVelocity > 0;

            if (airborne) {
                const speed = airSpeed();
                const targetVX = direction * speed;
                const accel = direction === 0 ? AIR_ACCEL_RELEASED : AIR_ACCEL_PRESSED;
                player.jumpVX += (targetVX - player.jumpVX) * Math.min(1, dt * accel);
                player.x = clamp(player.x + player.jumpVX * dt, minX, maxX);
                player.jumpElapsed += dt;

                const targetLean = direction * MAX_LEAN;
                const leanRate = direction === 0 ? AIR_LEAN_RATE_RELEASED : AIR_LEAN_RATE_PRESSED;
                player.jumpLean += (targetLean - player.jumpLean) * Math.min(1, dt * leanRate);
                player.lean = player.jumpLean;
            } else {
                const targetLean = direction * MAX_LEAN;
                player.lean += (targetLean - player.lean) * Math.min(1, dt * 14);
                player.jumpVX = 0;
            }

            if (player.moving) {
                player.element.classList.remove("is-moving");
                player.moving = false;
            }

            if (airborne) {
                player.jump += player.jumpVelocity * dt;
                player.jumpVelocity -= height * GRAVITY_FACTOR * dt;
                if (player.jump <= 0) {
                    player.jump = 0;
                    player.jumpVelocity = 0;
                    player.jumpVX = 0;
                    player.jumpLean = 0;
                    player.jumpElapsed = 0;
                    player.jumpDuration = 0;
                    player.lean = 0;
                }
            }

            if (now >= player.kickUntil) player.leg.classList.remove("is-kicking");
        }

        function resolvePlayerCollision() {
            const left = players.left;
            const right = players.right;
            const leftWidth = left.element.offsetWidth || width * 0.12;
            const rightWidth = right.element.offsetWidth || width * 0.12;
            const leftBounds = playerBoundsX(leftWidth);
            const rightBounds = playerBoundsX(rightWidth);
            const leftLimit = leftBounds.min;
            const rightLimit = rightBounds.max;
            const availableGap = Math.max(0, rightLimit - leftLimit);
            const minimumGap = Math.min(width * 0.82, availableGap * 0.9, (leftWidth + rightWidth) * 0.49);
            const currentGap = right.x - left.x;
            if (currentGap >= minimumGap) return;

            const overlap = minimumGap - currentGap;
            const leftMovingIntoRight = left.x > left.previousX;
            const rightMovingIntoLeft = right.x < right.previousX;

            if (leftMovingIntoRight && !rightMovingIntoLeft) {
                left.x -= overlap;
            } else if (rightMovingIntoLeft && !leftMovingIntoRight) {
                right.x += overlap;
            } else {
                left.x -= overlap * 0.5;
                right.x += overlap * 0.5;
            }

            left.x = clamp(left.x, leftLimit, rightLimit - minimumGap);
            right.x = clamp(right.x, left.x + minimumGap, rightLimit);
        }

        function resolveBallPlayerCollision(radius, now) {
            const fieldRect = field.getBoundingClientRect();
            [players.left, players.right].forEach(function (player) {
                if (player.side === ballState.lastKicker && now < ballState.ignoreKickerUntil) return;

                const rect = player.element.getBoundingClientRect();
                const insetX = rect.width * 0.22;
                const hitLeft = rect.left - fieldRect.left + insetX;
                const hitRight = rect.right - fieldRect.left - insetX;
                const hitTop = rect.top - fieldRect.top + rect.height * 0.07;
                const hitBottom = rect.bottom - fieldRect.top + rect.height * 0.07;
                const closestX = clamp(ballState.x, hitLeft, hitRight);
                const closestY = clamp(ballState.y, hitTop, hitBottom);
                const dx = ballState.x - closestX;
                const dy = ballState.y - closestY;
                const distanceSquared = dx * dx + dy * dy;
                if (distanceSquared >= radius * radius) return;

                const distance = Math.sqrt(distanceSquared);
                let normalX;
                let normalY;
                if (distance > 0.001) {
                    normalX = dx / distance;
                    normalY = dy / distance;
                } else {
                    normalX = ballState.x < player.x ? -1 : 1;
                    normalY = 0;
                }

                if (Math.abs(normalY) > Math.abs(normalX)) {
                    ballState.y = normalY < 0 ? hitTop - radius - 1 : hitBottom + radius + 1;
                    ballState.vy = normalY * Math.max(Math.abs(ballState.vy) * 0.6, height * 0.2);
                    ballState.vx += (ballState.x - player.x) * 1.1;
                } else {
                    ballState.x = normalX < 0 ? hitLeft - radius - 1 : hitRight + radius + 1;
                    const reboundSpeed = Math.max(Math.abs(ballState.vx) * 0.68, clamp(width * 0.34, 160, 340));
                    ballState.vx = normalX * reboundSpeed;
                    ballState.vy = Math.min(ballState.vy, -height * 0.16);
                }
            });
        }

        function updateBall(dt, now) {
            const radius = ballRadius();
            if (goalSequence) {
                updateGoalSequence(dt, now);
                return;
            }
            const floor = fieldFloor();
            ballState.vy += height * GRAVITY_FACTOR * dt;
            ballState.x += ballState.vx * dt;
            ballState.y += ballState.vy * dt;
            ballState.rotation += Math.abs(ballState.vx) * dt * 0.42;
            ballState.vx *= Math.exp(-BALL_FRICTION * dt);

            if (ballState.y < radius) {
                ballState.y = radius;
                ballState.vy = Math.abs(ballState.vy) * 0.48;
            }

            if (ballState.y >= floor) {
                ballState.y = floor;
                if (Math.abs(ballState.vy) > height * 0.22) {
                    ballState.vy = -ballState.vy * 0.38;
                } else {
                    ballState.vy = 0;
                    ballState.vx *= Math.exp(-2.2 * dt);
                }
            }

            const goals = measureGoalBoxes();
            if (goals) {
                const l = goals.left;
                const r = goals.right;
                const by = ballState.y;

                if (ballState.x < l.right) {
                    const inHeight = by > l.top && by < l.bottom;
                    if (inHeight) {
                        registerGoal("right", "left", radius, now);
                        return;
                    }
                    ballState.x = l.right + radius + 1;
                    ballState.vx = Math.abs(ballState.vx) * 0.45;
                }

                if (ballState.x > r.left) {
                    const inHeight = by > r.top && by < r.bottom;
                    if (inHeight) {
                        registerGoal("left", "right", radius, now);
                        return;
                    }
                    ballState.x = r.left - radius - 1;
                    ballState.vx = -Math.abs(ballState.vx) * 0.45;
                }
            }

            resolveBallPlayerCollision(radius, now);

            if (Math.abs(ballState.vx) < 5) ballState.vx = 0;
            if (Math.abs(ballState.vy) < 5 && ballState.y >= floor - 1) ballState.vy = 0;
        }

        function saveMatchResults() {
            if (savingResult) return true;
            savingResult = true;
            const completedAt = new Date().toISOString();
            const leftResult = window.GameStorage.addResult({
                name: playerNames.left,
                opponent: playerNames.right,
                side: "left",
                matchScore: scores.left + " : " + scores.right,
                mode: "match1v1",
                modeLabel: "Матч 1 на 1",
                score: scores.left,
                difficulty: session.difficulty || "normal",
                difficultyLabel: session.difficultyLabel || "Обычный",
                completedLevels: 1,
                completedAt: completedAt
            });
            const rightResult = window.GameStorage.addResult({
                name: playerNames.right,
                opponent: playerNames.left,
                side: "right",
                matchScore: scores.right + " : " + scores.left,
                mode: "match1v1",
                modeLabel: "Матч 1 на 1",
                score: scores.right,
                difficulty: session.difficulty || "normal",
                difficultyLabel: session.difficultyLabel || "Обычный",
                completedLevels: 1,
                completedAt: completedAt
            });
            session.status = "finished";
            session.matchScore = { left: scores.left, right: scores.right };
            session.score = scores.left + scores.right;
            const sessionSaved = window.GameStorage.saveSession(session);
            return Boolean(leftResult && rightResult && sessionSaved);
        }

        function finishMatch(timeUp) {
            if (finished) return;
            finished = true;
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            keys.clear();
            if (pauseOverlay) pauseOverlay.hidden = true;
            resultOverlay.hidden = false;
            $("continueBtn").hidden = true;
            restartButton.hidden = false;
            const summary = scores.left + " : " + scores.right;
            let title = "Матч завершён";
            let outcome;
            if (scores.left > scores.right) outcome = "Победил " + playerNames.left + "!";
            else if (scores.right > scores.left) outcome = "Победил " + playerNames.right + "!";
            else outcome = "Ничья!";
            if (timeUp) title = "Время вышло";
            $("resultTitle").textContent = title;
            const saved = saveMatchResults();
            $("resultText").textContent = outcome + " Итоговый счёт: " + summary + "." + (saved ? " Результат сохранён." : " Не удалось сохранить результат в рейтинге.");
            finishGameButton.disabled = false;
            pauseButton.disabled = true;
            finishButton.disabled = true;
        }

        function pause() {
            if (paused || finished) return;
            paused = true;
            keys.clear();
            field.classList.add("is-paused");
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            pauseOverlay.hidden = false;
        }

        function resume() {
            if (!paused || finished) return;
            paused = false;
            field.classList.remove("is-paused");
            pauseOverlay.hidden = true;
            startTimer();
            lastFrame = 0;
            animationId = requestAnimationFrame(frameLoop);
        }

        function startTimer() {
            clearInterval(timerId);
            timerId = window.setInterval(function () {
                if (paused || finished) return;
                remaining = Math.max(0, remaining - 1);
                updateHud();
                if (remaining <= 0) finishMatch(true);
            }, 1000);
        }

        function restartSamePlayers() {
            Object.assign(session, {
                status: "in-progress",
                score: 0,
                matchScore: { left: 0, right: 0 },
                player2Name: playerNames.right,
                currentRound: 1,
                history: [],
                completedLevels: []
            });
            if (!window.GameStorage.saveSession(session)) {
                $("resultText").textContent = "Не удалось начать новый матч. Проверь доступ к сохранению данных сайта.";
                return;
            }
            location.href = "./game.html";
        }

        function frameLoop(now) {
            if (paused || finished) return;
            const dt = lastFrame ? Math.min(0.035, (now - lastFrame) / 1000) : 0.016;
            lastFrame = now;

            if (!width || !height) resizeField();

            if (goalSequence) {
                updateGoalSequence(dt, now);
            } else {
                updatePlayer(players.left, dt, now);
                updatePlayer(players.right, dt, now);
                resolvePlayerCollision();
                renderPlayers();
                updateBall(dt, now);
            }

            renderPlayers();
            renderBall();
            updateDebugLayer();
            animationId = requestAnimationFrame(frameLoop);
        }

        function handleKeyDown(event) {
            const target = event.target;
            if (target && ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName)) return;

            if (event.code === "Backquote") {
                event.preventDefault();
                toggleDebug();
                return;
            }

            const code = event.code;
            const handled = ["KeyA", "KeyD", "KeyW", "KeyF", "ArrowLeft", "ArrowRight", "ArrowUp", "Enter"];
            if (!handled.includes(code)) return;
            event.preventDefault();
            if (event.repeat || paused || finished || goalSequence) return;
            keys.add(code);
            const now = performance.now();
            if (code === "KeyW") jumpPlayer(players.left);
            if (code === "ArrowUp") jumpPlayer(players.right);
            if (code === "KeyF") kickPlayer(players.left);
            if (code === "Enter") kickPlayer(players.right);
        }

        function handleKeyUp(event) {
            keys.delete(event.code);
        }

        function handleWindowResize() {
            resizeField();
        }

        pauseButton.addEventListener("click", function () {
            if (paused) resume();
            else pause();
        });
        resumeButton.addEventListener("click", resume);
        restartButton.addEventListener("click", restartSamePlayers);
        finishGameButton.addEventListener("click", function () {
            location.href = "./index.html";
        });
        finishButton.addEventListener("click", function () {
            finishMatch(false);
        });
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", function () {
            keys.clear();
        });
        window.addEventListener("resize", handleWindowResize);

        initDebugLayer();
        resultOverlay.hidden = true;
        pauseOverlay.hidden = true;
        resizeField();
        updateHud();
        startTimer();
        lastFrame = 0;
        animationId = requestAnimationFrame(frameLoop);
    };
})();