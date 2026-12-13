(function () {
    "use strict";

    window.bootMatch1v1Game = function () {
        const { requireSession, redirectToStart, clamp } = window.GameCore;
        const $ = function (id) { return document.getElementById(id); };
        const session = requireSession();

        if (!session) {
            redirectToStart();
            return;
        }

        const playerNames = {
            left: String(session.name || "Игрок 1"),
            right: String(
                session.player2Name ||
                session.player2 ||
                session.opponentName ||
                session.opponent ||
                session.guestName ||
                "Игрок 2"
            )
        };

        session.mode = "match1v1";
        session.modeLabel = "Матч 1 на 1";
        session.player2Name = playerNames.right;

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

        document.body.classList.add("match1v1-mode");

        [$("goal"), $("keeper"), $("trajectory"), fieldShell.querySelector(".power-wrap")].forEach(function (element) {
            if (element) element.hidden = true;
        });

        if (levelElement && levelElement.parentElement) levelElement.parentElement.hidden = true;
        if (goalsElement && goalsElement.parentElement) goalsElement.parentElement.hidden = true;

        playerElement.parentElement.firstChild.textContent = "Игроки ";
        playerElement.textContent = playerNames.left + " / " + playerNames.right;
        modeElement.textContent = "Матч 1 на 1";
        scoreElement.parentElement.firstChild.textContent = "Счет ";
        scoreElement.setAttribute("aria-live", "polite");
        roundElement.textContent = "1 НА 1";
        if (taskCaption) taskCaption.firstChild.textContent = "МАТЧ ";
        if (goalText) goalText.textContent = "Забейте мяч в ворота соперника.";
        if (hint) hint.textContent = "Игрок 1: A / D - наклон, W - прыжок, F - удар. Игрок 2: ← / → - наклон, ↑ - прыжок, удар";
        if (finishButton) finishButton.textContent = "Завершить матч";
        if (finishGameButton) finishGameButton.textContent = "Выйти";
        if (restartButton) restartButton.textContent = "Начать заново";

        function createImage(className, src, alt) {
            const image = document.createElement("img");
            image.className = className;
            image.src = src;
            image.alt = alt || "";
            image.draggable = false;
            image.decoding = "async";
            return image;
        }

        const leftGoal = createImage("match-goal match-goal-left", "./assets/images/goal_left.png", "Левые футбольные ворота");
        const rightGoal = createImage("match-goal match-goal-right", "./assets/images/goal_right.png", "Правые футбольные ворота");
        const leftPlayer = document.createElement("div");
        leftPlayer.className = "match-player match-player-left";
        leftPlayer.setAttribute("aria-label", playerNames.left);
        const leftBody = createImage("match-player__body", "./assets/images/player_left.png", "");
        const leftLeg = createImage("match-player__leg", "./assets/images/player_left_leg.png", "");
        leftPlayer.append(leftBody, leftLeg);
        const rightPlayer = document.createElement("div");
        rightPlayer.className = "match-player match-player-right";
        rightPlayer.setAttribute("aria-label", playerNames.right);
        const rightBody = createImage("match-player__body", "./assets/images/player_right.png", "");
        const rightLeg = createImage("match-player__leg", "./assets/images/player_right_leg.png", "");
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
                jumpLean: 0,
                lean: 0,
                cooldown: 0,
                kickUntil: 0,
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
                jumpLean: 0,
                lean: 0,
                cooldown: 0,
                kickUntil: 0,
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

        function fieldFloor() {
            return height * 0.815;
        }

        function ballRadius() {
            return Math.max(14, (ball.offsetWidth || width * 0.044) * 0.42);
        }

        function airSpeed() {
            return clamp(width * AIR_SPEED_RATIO, AIR_SPEED_MIN, AIR_SPEED_MAX);
        }

        function playerHitbox(player) {
            const playerWidth = player.element.offsetWidth || width * 0.12;
            const playerHeight = player.element.offsetHeight || height * 0.25;
            const elementBottom = height * 0.86 - player.jump;
            const elementTop = elementBottom - playerHeight;
            const insetX = playerWidth * 0.34;
            return {
                left: player.x - playerWidth / 2 + insetX,
                right: player.x + playerWidth / 2 - insetX,
                top: elementTop + playerHeight * 0.14,
                bottom: elementBottom - playerHeight * 0.06
            };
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
                player.jumpLean = 0;
                player.lean = 0;
            });
            players.left.previousX = players.left.x;
            players.right.previousX = players.right.x;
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
            player.jumpLean = jumpDirection ? jumpDirection * MAX_LEAN : player.lean;
            player.lean = player.jumpLean;
        }

        function kickPlayer(player) {
            if (paused || finished || goalSequence) return;
            const now = performance.now();
            if (now < player.cooldown) return;
            player.cooldown = now + 360;
            startKickAnimation(player, now);

            const footX = player.x + (player.side === "left" ? 1 : -1) * width * 0.025;
            const footY = fieldFloor() - player.jump - height * 0.035;
            const reachX = Math.max(46, width * 0.06);
            const reachY = height * 0.12;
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
            console.log(player);
        }

        function registerGoal(scoringSide, goalSide, radius, now) {
            if (goalSequence || finished) return;
            window.GameSounds.play("goal");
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

                const targetLean = direction * MAX_LEAN;
                const leanRate = direction === 0 ? AIR_LEAN_RATE_RELEASED : AIR_LEAN_RATE_PRESSED;
                player.jumpLean += (targetLean - player.jumpLean) * Math.min(1, dt * leanRate);
                player.lean = player.jumpLean;
            } else {
                const targetLean = direction * MAX_LEAN;
                player.lean += (targetLean - player.lean) * Math.min(1, dt * 14);
                player.jumpVX = 0;
            }

            if (airborne) {
                player.jump += player.jumpVelocity * dt;
                player.jumpVelocity -= height * GRAVITY_FACTOR * dt;
                if (player.jump <= 0) {
                    player.jump = 0;
                    player.jumpVelocity = 0;
                    player.jumpVX = 0;
                    player.jumpLean = 0;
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
            [players.left, players.right].forEach(function (player) {
                if (player.side === ballState.lastKicker && now < ballState.ignoreKickerUntil) return;

                const hb = playerHitbox(player);
                const closestX = clamp(ballState.x, hb.left, hb.right);
                const closestY = clamp(ballState.y, hb.top, hb.bottom);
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
                    ballState.y = normalY < 0 ? hb.top - radius - 1 : hb.bottom + radius + 1;
                    ballState.vy = normalY * Math.max(Math.abs(ballState.vy) * 0.6, height * 0.2);
                    ballState.vx += (ballState.x - player.x) * 1.1;
                } else {
                    ballState.x = normalX < 0 ? hb.left - radius - 1 : hb.right + radius + 1;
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

        function buildMatchRecord() {
            const left = scores.left;
            const right = scores.right;
            const winnerSide = left > right ? "left" : right > left ? "right" : "draw";
            return {
                name: playerNames.left,
                player2Name: playerNames.right,
                opponentName: playerNames.right,
                mode: "match1v1",
                modeLabel: "Матч 1 на 1",
                score: left + right,
                matchScore: { left: left, right: right },
                leftScore: left,
                rightScore: right,
                winner: winnerSide,
                winnerName: winnerSide === "draw" ? "" : playerNames[winnerSide],
                difficulty: session.difficulty || "normal",
                difficultyLabel: session.difficultyLabel || "Обычный",
                completedLevels: 0,
                completedAt: new Date().toISOString()
            };
        }

        function persistMatchRecord(record) {
            const storage = window.GameStorage;
            if (!storage || typeof storage.getPlayers !== "function" || typeof storage.savePlayers !== "function") return;

            let players = [];
            try {
                players = storage.getPlayers() || [];
            } catch (error) {
                players = [];
            }

            const savedAt = Date.parse(record.completedAt);
            const duplicate = players.some(function (item) {
                if (!item || item.mode !== "match1v1") return false;
                if (String(item.name || "") !== record.name) return false;
                const itemRight = String(item.player2Name || item.opponentName || "");
                if (itemRight !== record.player2Name) return false;
                const itemScore = item.matchScore || {};
                if (Number(itemScore.left) !== record.matchScore.left) return false;
                if (Number(itemScore.right) !== record.matchScore.right) return false;
                const itemTime = Date.parse(item.completedAt || 0);
                return !Number.isFinite(itemTime) || Math.abs(itemTime - savedAt) < 15000;
            });

            if (duplicate) return;

            players.push(record);
            try {
                storage.savePlayers(players);
            } catch (error) {
            }
        }

        function saveMatchResults() {
            if (savingResult) return true;
            savingResult = true;

            const record = buildMatchRecord();

            session.status = "finished";
            session.mode = record.mode;
            session.modeLabel = record.modeLabel;
            session.player2Name = record.player2Name;
            session.matchScore = record.matchScore;
            session.score = record.score;
            session.winner = record.winner;
            session.winnerName = record.winnerName;
            session.completedAt = record.completedAt;
            session.completedLevels = record.completedLevels;

            const saved = Boolean(window.GameStorage.saveSession(session));
            if (saved) persistMatchRecord(record);
            return saved;
        }

        function finishMatch(timeUp) {
            if (finished) return;
            finished = true;
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            keys.clear();
            if (pauseOverlay) pauseOverlay.hidden = true;
            if (resultOverlay) resultOverlay.hidden = false;
            const continueBtn = $("continueBtn");
            if (continueBtn) continueBtn.hidden = true;
            if (restartButton) restartButton.hidden = false;
            const summary = scores.left + " : " + scores.right;
            let title = "Матч завершен";
            let outcome;
            if (scores.left > scores.right) outcome = "Победил " + playerNames.left + "!";
            else if (scores.right > scores.left) outcome = "Победил " + playerNames.right + "!";
            else outcome = "Ничья!";
            if (timeUp) title = "Время вышло";
            const resultTitle = $("resultTitle");
            if (resultTitle) resultTitle.textContent = title;
            saveMatchResults();
            const resultText = $("resultText");
            if (resultText) resultText.textContent = outcome + " Итоговый счет: " + summary + ".";
            if (finishGameButton) finishGameButton.disabled = false;
            if (pauseButton) pauseButton.disabled = true;
            if (finishButton) finishButton.disabled = true;
        }

        function pause() {
            if (paused || finished) return;
            paused = true;
            keys.clear();
            field.classList.add("is-paused");
            clearInterval(timerId);
            cancelAnimationFrame(animationId);
            if (pauseOverlay) pauseOverlay.hidden = false;
        }

        function resume() {
            if (!paused || finished) return;
            paused = false;
            field.classList.remove("is-paused");
            if (pauseOverlay) pauseOverlay.hidden = true;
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
                mode: "match1v1",
                modeLabel: "Матч 1 на 1",
                score: 0,
                matchScore: { left: 0, right: 0 },
                winner: "",
                winnerName: "",
                completedAt: null,
                player2Name: playerNames.right,
                currentRound: 1,
                history: [],
                completedLevels: []
            });
            if (!window.GameStorage.saveSession(session)) {
                const resultText = $("resultText");
                if (resultText) resultText.textContent = "Не удалось начать новый матч. Проверь доступ к сохранению данных сайта.";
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
                updateBall(dt, now);
            }

            renderPlayers();
            renderBall();
            animationId = requestAnimationFrame(frameLoop);
        }

        function handleKeyDown(event) {
            const target = event.target;
            if (target && ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName)) return;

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

        if (resultOverlay) resultOverlay.hidden = true;
        if (pauseOverlay) pauseOverlay.hidden = true;
        resizeField();
        updateHud();
        startTimer();
        lastFrame = 0;
        animationId = requestAnimationFrame(frameLoop);
    };
})();