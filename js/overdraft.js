(() => {
    'use strict';

    const W = 420;
    const H = 640;
    const FIXED = 1 / 120;
    const GRAVITY = 1550;
    const MOVE_ACCEL = 1700;
    const MAX_VX = 232;
    const JUMP_SPEED = 590;
    const BASE_JUMP_COST = 30;
    const DEBT_MAX = 100;
    const START_DEPOSIT = 120;
    const BEST_KEY = 'wza.overdraft.best.v1';
    const SOUND_KEY = 'wza.overdraft.sound.v1';

    const canvas = document.getElementById('odCanvas');
    const ctx = canvas.getContext('2d');
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    const hud = document.getElementById('odHud');
    const menu = document.getElementById('odMenu');
    const over = document.getElementById('odOver');
    const bestHeightEl = document.getElementById('bestHeight');
    const bestScoreEl = document.getElementById('bestScore');
    const hudHeight = document.getElementById('hudHeight');
    const hudScore = document.getElementById('hudScore');
    const hudDeposit = document.getElementById('hudDeposit');
    const hudCost = document.getElementById('hudCost');
    const hudDebt = document.getElementById('hudDebt');
    const hudInterest = document.getElementById('hudInterest');
    const debtFill = document.getElementById('debtFill');
    const debtGlow = document.getElementById('debtGlow');
    const toastEl = document.getElementById('odToast');
    const promptEl = document.getElementById('odPrompt');
    const soundBtn = document.getElementById('soundBtn');
    const touchRoot = document.getElementById('odTouch');

    let mode = 'menu';
    let best = readBest();
    let sound = readSound();
    let audioCtx = null;
    let lastFrame = 0;
    let accumulator = 0;
    let toastTimer = 0;
    let shakeUntil = 0;

    let player = null;
    let platforms = [];
    let receipts = [];
    let particles = [];
    let floaters = [];
    let cameraY = 0;
    let maxHeight = 0;
    let deposit = START_DEPOSIT;
    let debt = 0;
    let score = 0;
    let bonusScore = 0;
    let interestTimer = 5;
    let nextSettlement = 250;
    let nextPlatformY = 88;
    let nextPawnY = 500;
    let lastPlatformX = W / 2;
    let pawnCount = 0;
    let pawnPenalty = 0;
    let jumpBuffer = 0;
    let pawnPressed = false;
    let receiptCount = 0;
    let currentPlatform = null;
    let lastLandingAt = 0;

    const input = { left: false, right: false };

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function rand(min, max) {
        return min + Math.random() * (max - min);
    }

    function readBest() {
        try {
            const raw = JSON.parse(localStorage.getItem(BEST_KEY) || 'null');
            if (!raw || typeof raw !== 'object') return { height: 0, score: 0, runs: 0 };
            return {
                height: Math.max(0, Number(raw.height) || 0),
                score: Math.max(0, Math.floor(Number(raw.score) || 0)),
                runs: Math.max(0, Math.floor(Number(raw.runs) || 0))
            };
        } catch (error) {
            return { height: 0, score: 0, runs: 0 };
        }
    }

    function saveBest() {
        try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (error) {}
    }

    function readSound() {
        try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch (error) { return true; }
    }

    function saveSound() {
        try { localStorage.setItem(SOUND_KEY, sound ? 'on' : 'off'); } catch (error) {}
    }

    function beep(frequency, duration = 0.08, type = 'sine', volume = 0.035) {
        if (!sound) return;
        try {
            if (!audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return;
                audioCtx = new AC();
            }
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = type;
            osc.frequency.value = frequency;
            gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(volume, audioCtx.currentTime + 0.008);
            gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + duration + 0.01);
        } catch (error) {}
    }

    function showToast(message, duration = 1.7) {
        toastEl.textContent = message;
        toastEl.classList.add('is-visible');
        toastTimer = duration;
    }

    function addFloater(text, x, y, color = '#ffe2a0') {
        floaters.push({ text, x, y, life: 1, maxLife: 1, color });
    }

    function addParticles(x, y, color, count = 7) {
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = rand(30, 100);
            particles.push({
                x,
                y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: rand(0.3, 0.65),
                maxLife: 0.65,
                size: rand(1.2, 3),
                color
            });
        }
    }

    function jumpCost() {
        return Math.round(BASE_JUMP_COST + debt * 0.22);
    }

    function jumpFactor() {
        return Math.max(0.58, 1 - debt / DEBT_MAX * 0.14 - pawnPenalty);
    }

    function canPawn() {
        return Boolean(currentPlatform && currentPlatform.type === 'pawn' && player.onGround && !currentPlatform.used && pawnCount < 2);
    }

    function addPlatform(y, center, width, type = 'normal') {
        platforms.push({
            x: center,
            w: width,
            y,
            type,
            used: false
        });
    }

    function spawnPlatforms() {
        const targetTop = cameraY + H + 760;
        while (nextPlatformY < targetTop) {
            const heightDiff = nextPlatformY;
            const gap = 76 + Math.min(18, heightDiff / 1400 * 18);
            const width = clamp(118 - heightDiff * 0.011, 70, 118);
            const margin = 20 + width / 2;
            const maxShift = Math.min(150, 78 + heightDiff * 0.018);
            let center = clamp(lastPlatformX + rand(-maxShift, maxShift), margin, W - margin);
            const isPawn = nextPlatformY >= nextPawnY;
            if (isPawn) {
                nextPawnY += 500;
            }
            addPlatform(nextPlatformY, center, isPawn ? Math.max(88, width) : width, isPawn ? 'pawn' : 'normal');
            if (Math.random() < 0.38) {
                receipts.push({
                    x: clamp(center + rand(-width * 0.3, width * 0.3), 18, W - 18),
                    y: nextPlatformY + rand(27, 42),
                    rotation: rand(-0.25, 0.25),
                    bob: rand(0, Math.PI * 2),
                    collected: false
                });
            }
            lastPlatformX = center;
            nextPlatformY += gap;
        }
    }

    function resetGame() {
        platforms = [];
        receipts = [];
        particles = [];
        floaters = [];
        player = {
            x: W / 2,
            y: 0,
            vx: 0,
            vy: 0,
            onGround: true,
            pawnCount: 0
        };
        currentPlatform = null;
        addPlatform(0, W / 2, W - 46, 'floor');
        currentPlatform = platforms[0];
        cameraY = -90;
        maxHeight = 0;
        deposit = START_DEPOSIT;
        debt = 0;
        score = 0;
        bonusScore = 0;
        interestTimer = 5;
        nextSettlement = 250;
        nextPlatformY = 88;
        nextPawnY = 500;
        lastPlatformX = W / 2;
        pawnCount = 0;
        pawnPenalty = 0;
        jumpBuffer = 0;
        pawnPressed = false;
        receiptCount = 0;
        lastLandingAt = 0;
        shakeUntil = 0;
        spawnPlatforms();
        updateHud();
    }

    function startGame() {
        resetGame();
        mode = 'playing';
        menu.hidden = true;
        over.hidden = true;
        hud.hidden = false;
        document.body.classList.add('od-playing');
        promptEl.hidden = true;
        ensureAudio();
        beep(260, 0.09, 'triangle', 0.03);
    }

    function toMenu() {
        mode = 'menu';
        resetGame();
        hud.hidden = true;
        menu.hidden = false;
        over.hidden = true;
        document.body.classList.remove('od-playing');
        promptEl.hidden = true;
        updateBestUi();
    }

    function endGame(reason = '信用破产') {
        if (mode !== 'playing') return;
        mode = 'over';
        document.body.classList.remove('od-playing');
        promptEl.hidden = true;
        const runHeight = Math.max(0, Math.floor(maxHeight));
        const isBest = runHeight > best.height || score > best.score;
        best.runs += 1;
        best.height = Math.max(best.height, runHeight);
        best.score = Math.max(best.score, score);
        saveBest();
        updateBestUi();
        document.getElementById('overKicker').textContent = isBest ? 'NEW CREDIT HIGH' : 'ACCOUNT CLOSED';
        document.getElementById('overTitle').textContent = reason;
        document.getElementById('overHeight').textContent = `${runHeight} m`;
        document.getElementById('overScore').textContent = String(score);
        document.getElementById('overDebt').textContent = String(Math.round(debt));
        document.getElementById('overBest').textContent = isBest ? '本局刷新了最高记录。' : `历史最高：${best.height} m · ${best.score} 分`;
        over.hidden = false;
        beep(160, 0.28, 'sawtooth', 0.035);
        setTimeout(() => beep(105, 0.4, 'sine', 0.03), 100);
    }

    function ensureAudio() {
        if (!sound) return;
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;
            audioCtx = new AC();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
    }

    function jump() {
        if (!player || !player.onGround) return;
        const cost = jumpCost();
        if (deposit >= cost) {
            deposit -= cost;
            addFloater(`-${cost}`, player.x, player.y + 30, '#9ddb9f');
        } else {
            const borrowed = cost - deposit;
            debt = Math.min(DEBT_MAX, debt + borrowed);
            addFloater(`透支 +${Math.round(borrowed)}`, player.x, player.y + 30, '#f08573');
            showToast(`存款不足，透支 ${Math.round(borrowed)} 点信用。`);
            beep(180, 0.12, 'sawtooth', 0.03);
            deposit = 0;
        }
        player.vy = JUMP_SPEED * jumpFactor();
        player.onGround = false;
        currentPlatform = null;
        addParticles(player.x, player.y, '#e8c475', 8);
        beep(420, 0.06, 'triangle', 0.022);
        if (debt >= DEBT_MAX) {
            endGame('信用破产');
        }
    }

    function collectReceipt(receipt) {
        receipt.collected = true;
        deposit += 12;
        debt = Math.max(0, debt - 10);
        bonusScore += 10;
        receiptCount += 1;
        addFloater('+12 存款', receipt.x, receipt.y + 10, '#b8e9a6');
        addFloater('还款 -10', receipt.x, receipt.y - 12, '#92c7e8');
        addParticles(receipt.x, receipt.y, '#f0d58c', 9);
        showToast('回执入账：存款 +12，债务 -10。');
        beep(660, 0.07, 'sine', 0.026);
    }

    function settleHeight() {
        deposit += 35;
        debt = Math.max(0, debt - 18);
        bonusScore += 20;
        addFloater('结算 +35', W / 2, maxHeight + 25, '#b8e9a6');
        showToast(`到达 ${nextSettlement} m：结算入账，存款 +35，债务 -18。`, 2.1);
        beep(520, 0.12, 'triangle', 0.028);
        nextSettlement += 250;
    }

    function pawnAtPlatform() {
        if (!canPawn()) return;
        currentPlatform.used = true;
        deposit += 70;
        debt = Math.max(0, debt - 8);
        pawnCount += 1;
        pawnPenalty = Math.min(0.25, pawnPenalty + 0.05);
        addFloater('典当 +70', player.x, player.y + 30, '#f0d58c');
        addParticles(player.x, player.y + 10, '#d8b56c', 13);
        showToast('典当成功：存款 +70，债务 -8，跳跃力量 -5%。', 2.1);
        beep(300, 0.1, 'square', 0.022);
        promptEl.hidden = true;
    }

    function landOn(platform) {
        player.y = platform.y;
        player.vy = 0;
        player.onGround = true;
        currentPlatform = platform;
        if (platform.type === 'pawn' && !platform.used) {
            promptEl.textContent = 'Shift / 典当：换取 70 存款';
            promptEl.hidden = false;
        } else {
            promptEl.hidden = true;
        }
        if (performance.now() - lastLandingAt > 90) {
            lastLandingAt = performance.now();
            addParticles(player.x, player.y + 2, '#bfb083', 4);
            beep(230, 0.035, 'sine', 0.012);
        }
    }

    function updatePlayer(dt) {
        if (!player) return;

        const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        const control = player.onGround ? 1 : 0.72;
        player.vx += dir * MOVE_ACCEL * control * dt;
        const drag = player.onGround ? 10 : 1.6;
        player.vx *= Math.exp(-drag * dt);
        player.vx = clamp(player.vx, -MAX_VX, MAX_VX);
        player.x += player.vx * dt;
        if (player.x < 16) {
            player.x = 16;
            player.vx = Math.max(0, player.vx);
        } else if (player.x > W - 16) {
            player.x = W - 16;
            player.vx = Math.min(0, player.vx);
        }

        if (jumpBuffer > 0 && player.onGround) {
            jumpBuffer = 0;
            jump();
        }
        jumpBuffer = Math.max(0, jumpBuffer - dt);

        if (pawnPressed && player.onGround && canPawn()) {
            pawnAtPlatform();
        }
        pawnPressed = false;

        if (player.onGround && currentPlatform) {
            const within = Math.abs(player.x - currentPlatform.x) <= currentPlatform.w / 2 + 3;
            if (within) {
                player.y = currentPlatform.y;
                player.vy = 0;
            } else {
                player.onGround = false;
                currentPlatform = null;
                promptEl.hidden = true;
            }
        }

        if (!player.onGround) {
            const gravity = GRAVITY * (1 + debt / DEBT_MAX * 0.28);
            player.vy -= gravity * dt;
            player.vy = Math.max(player.vy, -920);
        }

        const prevY = player.y;
        player.y += player.vy * dt;

        if (player.vy <= 0) {
            for (const platform of platforms) {
                if (prevY >= platform.y - 1 && player.y <= platform.y &&
                    Math.abs(player.x - platform.x) <= platform.w / 2 + 8) {
                    landOn(platform);
                    break;
                }
            }
        }

        if (!player.onGround && player.vy < 0) {
            deposit += (-player.vy) * dt * 0.085;
            if (Math.random() < dt * 5) {
                addFloater(`+${Math.max(1, Math.round(-player.vy * 0.02))}`, player.x + rand(-10, 10), player.y + 20, '#9ddb9f');
            }
        }

        maxHeight = Math.max(maxHeight, player.y);
        score = Math.floor(maxHeight / 10) + bonusScore;
        if (maxHeight >= nextSettlement) {
            settleHeight();
        }

        for (const receipt of receipts) {
            if (receipt.collected) continue;
            const dx = player.x - receipt.x;
            const dy = player.y + 13 - receipt.y;
            if (dx * dx + dy * dy < 28 * 28) collectReceipt(receipt);
        }

        if (player.y < -130) {
            endGame('坠入井底');
        }
    }

    function updateDebt(dt) {
        if (mode !== 'playing') return;
        interestTimer -= dt;
        if (interestTimer <= 0) {
            interestTimer = 5;
            if (debt > 0.1) {
                debt = Math.min(DEBT_MAX, debt * 1.035 + 1.1);
                shakeUntil = performance.now() + 260;
                showToast(`利息结算：债务升至 ${Math.round(debt)}。`, 1.4);
                beep(140, 0.12, 'sawtooth', 0.028);
            }
        }
        if (debt >= DEBT_MAX) {
            endGame('信用破产');
        }
    }

    function updateCamera(dt) {
        const target = Math.max(-90, player.y - H * 0.44);
        cameraY = lerp(cameraY, target, 1 - Math.pow(0.002, dt));
    }

    function cleanupWorld() {
        const cut = cameraY - 180;
        platforms = platforms.filter(platform => platform.y >= cut);
        receipts = receipts.filter(receipt => !receipt.collected && receipt.y >= cut);
        if (currentPlatform && !platforms.includes(currentPlatform)) {
            currentPlatform = null;
        }
    }

    function updateEffects(dt) {
        particles.forEach(particle => {
            particle.life -= dt;
            particle.x += particle.vx * dt;
            particle.y += particle.vy * dt;
            particle.vy -= 120 * dt;
        });
        particles = particles.filter(particle => particle.life > 0);
        floaters.forEach(floater => {
            floater.life -= dt;
            floater.y += 23 * dt;
        });
        floaters = floaters.filter(floater => floater.life > 0);
        if (toastTimer > 0) {
            toastTimer -= dt;
            if (toastTimer <= 0) toastEl.classList.remove('is-visible');
        }
    }

    function triggerJump() {
        if (mode !== 'playing') return;
        ensureAudio();
        jumpBuffer = 0.12;
    }

    function triggerPawn() {
        if (mode !== 'playing') return;
        ensureAudio();
        pawnPressed = true;
    }

    function updateHud() {
        const displayHeight = Math.max(0, Math.floor(maxHeight));
        const cost = jumpCost();
        hudHeight.textContent = `${displayHeight} m`;
        hudScore.textContent = String(score);
        hudDeposit.textContent = String(Math.floor(deposit));
        hudCost.textContent = String(cost);
        hudDebt.textContent = String(Math.round(debt));
        hudInterest.textContent = `利息 ${Math.max(0, interestTimer).toFixed(1)}s`;
        debtFill.style.width = `${clamp(debt / DEBT_MAX, 0, 1) * 100}%`;
        debtGlow.style.opacity = String(clamp(debt / DEBT_MAX, 0, 1) * 0.72);
    }

    function updateBestUi() {
        bestHeightEl.textContent = `${Math.floor(best.height)} m`;
        bestScoreEl.textContent = `最佳 ${Math.floor(best.score)}`;
    }

    // ---------- drawing ----------
    function screenY(worldY) {
        return H - (worldY - cameraY);
    }

    function drawBackground() {
        const gradient = ctx.createLinearGradient(0, 0, 0, H);
        gradient.addColorStop(0, '#111914');
        gradient.addColorStop(0.5, '#0b110d');
        gradient.addColorStop(1, '#070b08');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        const centerGlow = ctx.createRadialGradient(W / 2, H * 0.34, 10, W / 2, H * 0.34, H * 0.7);
        centerGlow.addColorStop(0, 'rgba(119, 125, 85, 0.10)');
        centerGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = centerGlow;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();

        // vertical ledger lines
        ctx.save();
        ctx.strokeStyle = 'rgba(203, 181, 126, 0.075)';
        ctx.lineWidth = 1;
        [0.27, 0.5, 0.73].forEach(ratio => {
            ctx.beginPath();
            ctx.moveTo(W * ratio, 0);
            ctx.lineTo(W * ratio, H);
            ctx.stroke();
        });
        ctx.strokeStyle = 'rgba(215, 190, 133, 0.16)';
        ctx.beginPath();
        ctx.moveTo(18, 0);
        ctx.lineTo(18, H);
        ctx.moveTo(W - 18, 0);
        ctx.lineTo(W - 18, H);
        ctx.stroke();
        ctx.restore();

        // height ruler
        const start = Math.max(0, Math.floor(cameraY / 50) * 50);
        ctx.save();
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'left';
        for (let h = start; h < cameraY + H + 50; h += 50) {
            const y = screenY(h);
            if (y < -20 || y > H + 20) continue;
            ctx.strokeStyle = h % 250 === 0 ? 'rgba(218, 191, 126, 0.22)' : 'rgba(200, 185, 138, 0.08)';
            ctx.beginPath();
            ctx.moveTo(20, y);
            ctx.lineTo(W - 20, y);
            ctx.stroke();
            ctx.fillStyle = h % 250 === 0 ? 'rgba(225, 201, 141, 0.48)' : 'rgba(188, 178, 143, 0.22)';
            ctx.fillText(`${h}`, 23, y - 3);
        }
        ctx.restore();
    }

    function drawPlatform(platform) {
        const y = screenY(platform.y);
        if (y < -20 || y > H + 20) return;
        const x = platform.x - platform.w / 2;
        const h = 9;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.42)';
        ctx.shadowBlur = 7;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = platform.type === 'pawn' ? '#b69555' : '#394036';
        ctx.beginPath();
        ctx.roundRect(x, y, platform.w, h, 3);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = platform.type === 'pawn' ? '#ffe3a2' : '#c5aa6d';
        ctx.fillRect(x + 3, y, platform.w - 6, 2);
        if (platform.type === 'pawn' && !platform.used) {
            ctx.fillStyle = 'rgba(20, 21, 13, 0.8)';
            ctx.font = 'bold 8px Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('典', platform.x, y + 7);
        }
        ctx.restore();
    }

    function drawReceipt(receipt) {
        const y = screenY(receipt.y) + Math.sin(performance.now() * 0.003 + receipt.bob) * 2;
        if (y < -30 || y > H + 30) return;
        ctx.save();
        ctx.translate(receipt.x, y);
        ctx.rotate(receipt.rotation);
        ctx.shadowColor = 'rgba(236, 201, 112, 0.22)';
        ctx.shadowBlur = 9;
        ctx.fillStyle = '#f1dfaa';
        ctx.fillRect(-8, -6, 16, 12);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#a98035';
        ctx.font = 'bold 7px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('¥', 0, 5);
        ctx.restore();
    }

    function drawPlayer() {
        const y = screenY(player.y);
        const x = player.x;
        const bodyY = y - 14;
        if (y < -40 || y > H + 45) return;

        if (!player.onGround) {
            ctx.save();
            ctx.globalAlpha = 0.16;
            ctx.strokeStyle = '#e8ca7a';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(x, bodyY + 9);
            ctx.lineTo(x - player.vx * 0.018, bodyY + 24);
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.translate(x, bodyY);
        if (debt > 0) {
            ctx.shadowColor = `rgba(224, 99, 76, ${0.15 + debt / DEBT_MAX * 0.35})`;
            ctx.shadowBlur = 15;
        }
        ctx.fillStyle = '#13180f';
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = debt > 70 ? '#ec7c65' : '#e3c47d';
        ctx.lineWidth = 2;
        ctx.stroke();
        const face = ctx.createRadialGradient(-5, -5, 1, 0, 0, 15);
        face.addColorStop(0, debt > 70 ? '#ef9a80' : '#f5d99a');
        face.addColorStop(1, debt > 70 ? '#8c3e31' : '#876c35');
        ctx.fillStyle = face;
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1c2118';
        ctx.beginPath();
        ctx.arc(-4, -2, 1.4, 0, Math.PI * 2);
        ctx.arc(4, -2, 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(34, 40, 27, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 2, 4, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        ctx.restore();

        if (player.onGround) {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fillStyle = '#000';
            ctx.beginPath();
            ctx.ellipse(x, y + 2, 15, 3, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    function drawEffects() {
        particles.forEach(particle => {
            const y = screenY(particle.y);
            ctx.save();
            ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
            ctx.fillStyle = particle.color;
            ctx.beginPath();
            ctx.arc(particle.x, y, particle.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        });
        floaters.forEach(floater => {
            const y = screenY(floater.y);
            ctx.save();
            ctx.globalAlpha = Math.max(0, floater.life / floater.maxLife);
            ctx.fillStyle = floater.color;
            ctx.font = 'bold 11px Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(floater.text, floater.x, y);
            ctx.restore();
        });
    }

    function draw() {
        drawBackground();
        ctx.save();
        if (performance.now() < shakeUntil) {
            ctx.translate(rand(-2.2, 2.2), rand(-1.5, 1.5));
        }
        platforms.slice().sort((a, b) => a.y - b.y).forEach(drawPlatform);
        receipts.forEach(drawReceipt);
        if (player) drawPlayer();
        drawEffects();
        ctx.restore();

        // bottom fade / debt indicator
        const bottom = ctx.createLinearGradient(0, H - 100, 0, H);
        bottom.addColorStop(0, 'rgba(7, 11, 8, 0)');
        bottom.addColorStop(1, 'rgba(7, 11, 8, 0.5)');
        ctx.fillStyle = bottom;
        ctx.fillRect(0, H - 100, W, 100);
    }

    // ---------- loop ----------
    function step(dt) {
        if (mode !== 'playing') return;
        updatePlayer(dt);
        updateDebt(dt);
        updateCamera(dt);
        spawnPlatforms();
        cleanupWorld();
    }

    function frame(timestamp) {
        if (!lastFrame) lastFrame = timestamp;
        let dt = Math.min(0.05, Math.max(0, (timestamp - lastFrame) / 1000));
        lastFrame = timestamp;
        if (mode === 'playing') {
            accumulator += dt;
            let steps = 0;
            while (accumulator >= FIXED && steps < 12) {
                step(FIXED);
                accumulator -= FIXED;
                steps += 1;
            }
        } else {
            accumulator = 0;
        }
        updateEffects(dt);
        updateHud();
        updateCamera(dt);
        if (currentPlatform && currentPlatform.type === 'pawn' && !currentPlatform.used && player && player.onGround) {
            promptEl.hidden = false;
        } else if (!canPawn()) {
            promptEl.hidden = true;
        }
        draw();
        requestAnimationFrame(frame);
    }

    // ---------- input ----------
    function setupInputs() {
        window.addEventListener('keydown', event => {
            const key = event.key.toLowerCase();
            if (key === 'arrowleft' || key === 'a') { input.left = true; event.preventDefault(); }
            if (key === 'arrowright' || key === 'd') { input.right = true; event.preventDefault(); }
            if (key === ' ' || key === 'arrowup' || key === 'w') {
                event.preventDefault();
                if (mode === 'playing') triggerJump();
            }
            if (key === 'shift') {
                if (mode === 'playing') triggerPawn();
            }
            if (key === 'r') {
                if (mode === 'playing') startGame();
            }
            if (key === 'escape') {
                toMenu();
            }
        });

        window.addEventListener('keyup', event => {
            const key = event.key.toLowerCase();
            if (key === 'arrowleft' || key === 'a') input.left = false;
            if (key === 'arrowright' || key === 'd') input.right = false;
        });

        touchRoot.querySelectorAll('[data-control]').forEach(button => {
            const control = button.dataset.control;
            const press = event => {
                event.preventDefault();
                ensureAudio();
                if (control === 'jump') {
                    triggerJump();
                } else if (control === 'pawn') {
                    triggerPawn();
                } else if (control in input) {
                    input[control] = true;
                }
                button.classList.add('is-pressed');
                if (button.setPointerCapture) {
                    try { button.setPointerCapture(event.pointerId); } catch (error) {}
                }
            };
            const release = event => {
                event.preventDefault();
                if (control in input) input[control] = false;
                button.classList.remove('is-pressed');
            };
            button.addEventListener('pointerdown', press);
            button.addEventListener('pointerup', release);
            button.addEventListener('pointercancel', release);
            button.addEventListener('lostpointercapture', release);
        });
    }

    function setupUi() {
        document.getElementById('startBtn').addEventListener('click', startGame);
        document.getElementById('againBtn').addEventListener('click', startGame);
        document.getElementById('menuBtn').addEventListener('click', toMenu);
        soundBtn.addEventListener('click', () => {
            sound = !sound;
            saveSound();
            soundBtn.classList.toggle('is-muted', !sound);
            soundBtn.innerHTML = `<i class="fas fa-volume-${sound ? 'high' : 'xmark'}" aria-hidden="true"></i>`;
            if (sound) ensureAudio();
        });
        soundBtn.innerHTML = `<i class="fas fa-volume-${sound ? 'high' : 'xmark'}" aria-hidden="true"></i>`;
        soundBtn.classList.toggle('is-muted', !sound);
        window.addEventListener('blur', () => {
            input.left = false;
            input.right = false;
        });
        document.addEventListener('visibilitychange', () => {
            lastFrame = 0;
            accumulator = 0;
        });
    }

    function init() {
        setupInputs();
        setupUi();
        updateBestUi();
        resetGame();
        mode = 'menu';
        menu.hidden = false;
        over.hidden = true;
        hud.hidden = true;
        document.body.classList.remove('od-playing');
        updateHud();
        draw();
        requestAnimationFrame(frame);
    }

    init();
})();