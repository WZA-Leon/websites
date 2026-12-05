// ========================================
// 测验系统
// 题库位于 questions/*.json，按分类异步加载。
// personality 分类是 MBTI 人格测试：5 级量表作答，四维度计分。
// ========================================
(function () {
    'use strict';

    const categorySection = document.getElementById('categorySection');
    const quizContainer = document.getElementById('quizContainer');
    const result = document.getElementById('result');
    const quizEl = document.getElementById('quiz');
    const progressBar = document.getElementById('progressBar');
    const progressWrap = document.getElementById('quizProgress');
    const submitBtn = document.getElementById('submitBtn');
    const submitArea = document.getElementById('quizSubmitArea');
    const stepNav = document.getElementById('mbtiStepNav');
    const prevBtn = document.getElementById('mbtiPrevBtn');
    const nextBtn = document.getElementById('mbtiNextBtn');
    const stepCounter = document.getElementById('mbtiStepCounter');
    const pageNavPlaceholder = document.getElementById('nav-placeholder');
    const pageFooterPlaceholder = document.getElementById('footer-placeholder');
    const pageHero = document.querySelector('.quiz-hero');
    const warningEl = document.getElementById('quizWarning');
    const toast = document.getElementById('quizToast');
    const mbtiDetailEl = document.getElementById('mbtiDetail');

    if (!quizEl) return;

    const MBTI_STORE = 'wza.mbti.result.v1';
    const MBTI_CATEGORY = 'personality';
    const DEFAULT_SCALE = ['非常不同意', '不太同意', '说不清', '比较同意', '非常同意'];
    const AXIS_META = [
        { key: 'EI', name: '能量方向', left: { pole: 'E', label: '外向' }, right: { pole: 'I', label: '内向' } },
        { key: 'SN', name: '信息获取', left: { pole: 'S', label: '实感' }, right: { pole: 'N', label: '直觉' } },
        { key: 'TF', name: '决策依据', left: { pole: 'T', label: '思考' }, right: { pole: 'F', label: '情感' } },
        { key: 'JP', name: '生活节奏', left: { pole: 'J', label: '判断' }, right: { pole: 'P', label: '感知' } }
    ];

    const state = {
        category: null,
        quiz: null,
        answers: {},
        startedAt: 0,
        answerData: null,
        mbti: null,
        currentQuestion: 0,
        answerTimer: 0
    };

    const quizCache = new Map();
    let loadingCategory = null;
    let toastTimer = 0;

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[character]));
    }

    function formatQuestion(value) {
        return escapeHtml(value).replace(/\n/g, '<br>');
    }

    function optionLabel(option) {
        if (typeof option === 'string') return option;
        if (option && typeof option.label === 'string') return option.label;
        return '';
    }

    function getOption(question, index) {
        if (!question || !Array.isArray(question.options)) return null;
        return question.options[index] || null;
    }

    function isMbti(quiz) {
        return Boolean(quiz && quiz.type === 'mbti');
    }

    function scrollToElement(element) {
        if (!element) return;
        const reduceMotion = window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const top = element.getBoundingClientRect().top + window.scrollY - 86;
        window.scrollTo({
            top: Math.max(0, top),
            behavior: reduceMotion ? 'auto' : 'smooth'
        });
    }

    function showToast(message, duration = 2600) {
        if (!toast) return;
        toast.textContent = message;
        toast.classList.add('is-visible');
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => {
            toast.classList.remove('is-visible');
        }, duration);
    }

    async function fetchJson(url) {
        const response = await fetch(url, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }

    async function loadQuiz(category) {
        if (quizCache.has(category)) return quizCache.get(category);
        const data = await fetchJson(`questions/${category}.json`);
        if (!data || !Array.isArray(data.questions) || !data.questions.length) {
            throw new Error('题库为空或格式不正确');
        }
        quizCache.set(category, data);
        return data;
    }

    function setMbtiFocusMode(enabled) {
        document.body.classList.toggle('mbti-focus-mode', Boolean(enabled));
        if (pageNavPlaceholder) pageNavPlaceholder.hidden = Boolean(enabled);
        if (pageFooterPlaceholder) pageFooterPlaceholder.hidden = Boolean(enabled);
        if (pageHero) pageHero.hidden = Boolean(enabled);
        const siteNav = document.getElementById('main-nav');
        const siteFooter = document.querySelector('body > footer');
        if (siteNav) siteNav.hidden = Boolean(enabled);
        if (siteFooter) siteFooter.hidden = Boolean(enabled);
        if (enabled) {
            const quizBackBtn = document.getElementById('quizBackBtn');
            if (quizBackBtn && quizBackBtn.parentElement) {
                quizBackBtn.parentElement.insertBefore(quizBackBtn, quizBackBtn.parentElement.firstChild);
                quizBackBtn.hidden = false;
            }
        } else if (pageHero) {
            pageHero.hidden = false;
        }
    }

    function scheduleMbtiAdvance(questionIndex) {
        window.clearTimeout(state.answerTimer);
        if (!isMbti(state.quiz) || questionIndex !== state.currentQuestion) return;
        const isLast = state.currentQuestion >= state.quiz.questions.length - 1;
        if (isLast) return;

        state.answerTimer = window.setTimeout(() => {
            // 切题前再次确认用户没有离开当前题。
            if (!isMbti(state.quiz) || state.currentQuestion !== questionIndex) return;
            moveMbtiQuestion(1);
        }, 500);
    }

    async function startQuiz(category) {
        if (loadingCategory) return;

        const card = Array.from(document.querySelectorAll('.category-card'))
            .find(item => item.dataset.category === category);
        const countEl = card ? card.querySelector('.category-count') : null;
        const originalCount = countEl ? countEl.textContent : '';

        loadingCategory = category;
        if (card) {
            card.classList.add('is-loading');
            card.setAttribute('aria-busy', 'true');
        }
        if (countEl) countEl.textContent = '加载中…';

        try {
            const quiz = await loadQuiz(category);

            state.category = category;
            state.quiz = quiz;
            state.answers = {};
            state.startedAt = Date.now();
            state.answerData = null;
            state.mbti = null;
            state.currentQuestion = 0;
            window.clearTimeout(state.answerTimer);
            state.answerTimer = 0;

            categorySection.classList.add('hidden');
            result.classList.add('hidden');
            result.classList.remove('is-personality', 'is-mbti');
            if (mbtiDetailEl) {
                mbtiDetailEl.hidden = true;
                mbtiDetailEl.innerHTML = '';
            }
            quizContainer.classList.remove('hidden');
            quizContainer.classList.toggle('is-mbti', isMbti(quiz));
            quizEl.classList.toggle('quiz-question-list--scale', isMbti(quiz));
            if (!isMbti(quiz) && pageHero) pageHero.hidden = false;
            setMbtiFocusMode(isMbti(quiz));
            state.currentQuestion = 0;
            if (stepNav) stepNav.hidden = !isMbti(quiz);
            if (submitArea) submitArea.classList.toggle('is-mbti-submit', isMbti(quiz));

            const label = document.getElementById('quizCategoryLabel');
            if (label) label.textContent = quiz.title || category;
            if (warningEl) warningEl.textContent = '';
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = isMbti(quiz)
                    ? '提交测试 <i class="fas fa-chart-simple" aria-hidden="true"></i>'
                    : '提交答案 <i class="fas fa-paper-plane" aria-hidden="true"></i>';
                submitBtn.classList.toggle('is-mbti-submit-button', isMbti(quiz));
            }

            renderQuestions(quiz);
            updateProgress();

            // 等布局完成后再滚动，避免隐藏分类区后仍停留在页面底部。
            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => scrollToElement(quizContainer));
            });
        } catch (error) {
            console.error('Failed to load quiz:', category, error);
            showToast('题库加载失败，请通过本地服务器或线上地址访问后重试。', 4200);
        } finally {
            loadingCategory = null;
            if (card) {
                card.classList.remove('is-loading');
                card.removeAttribute('aria-busy');
            }
            if (countEl) countEl.textContent = originalCount;
        }
    }

    function renderQuestions(quiz) {
        if (isMbti(quiz)) {
            renderMbtiQuestions(quiz);
            return;
        }

        quizEl.innerHTML = quiz.questions.map((question, index) => {
            const options = Array.isArray(question.options) ? question.options : [];
            return `
                <article class="question" data-index="${index}" id="question-${index}">
                    <div class="question-head">
                        <span class="question-number">${String(index + 1).padStart(2, '0')}</span>
                        <h3 class="question-text">${formatQuestion(question.question)}</h3>
                    </div>
                    <div class="options" role="group" aria-label="第 ${index + 1} 题选项">
                        ${options.map((option, optionIndex) => `
                            <button type="button" class="option" data-option="${optionIndex}" aria-pressed="false">
                                <span class="option-key">${String.fromCharCode(65 + optionIndex)}</span>
                                <span class="option-text">${escapeHtml(optionLabel(option))}</span>
                            </button>
                        `).join('')}
                    </div>
                </article>
            `;
        }).join('');

        quizEl.querySelectorAll('.option').forEach(button => {
            button.addEventListener('click', onOptionClick);
        });
    }

    function renderMbtiQuestions(quiz) {
        const scale = Array.isArray(quiz.scale) && quiz.scale.length === 5
            ? quiz.scale
            : DEFAULT_SCALE;
        const intro = quiz.intro
            ? `<p class="mbti-intro">${formatQuestion(quiz.intro)}</p>`
            : '';

        quizEl.classList.add('quiz-question-list--scale');
        quizEl.innerHTML = intro + quiz.questions.map((question, index) => `
            <article class="question question--scale" data-index="${index}" id="question-${index}"${index === 0 ? '' : ' hidden'}>
                <div class="question-head">
                    <span class="question-number">${String(index + 1).padStart(2, '0')}</span>
                    <h3 class="question-text">${formatQuestion(question.question)}</h3>
                </div>
                <div class="options options--scale" role="group" aria-label="第 ${index + 1} 题选项">
                    ${scale.map((label, optionIndex) => `
                        <button type="button" class="option option--scale" data-option="${optionIndex}" aria-pressed="false">
                            <span class="option-dot" aria-hidden="true"></span>
                            <span class="option-text">${escapeHtml(label)}</span>
                        </button>
                    `).join('')}
                </div>
            </article>
        `).join('');

        quizEl.querySelectorAll('.option').forEach(button => {
            button.addEventListener('click', onOptionClick);
        });
        updateMbtiQuestionView();
    }

    function updateMbtiQuestionView() {
        if (!state.quiz || !isMbti(state.quiz)) return;
        const total = state.quiz.questions.length;
        state.currentQuestion = Math.max(0, Math.min(total - 1, state.currentQuestion));

        quizEl.querySelectorAll('.question--scale').forEach((question, index) => {
            question.hidden = index !== state.currentQuestion;
        });

        if (stepCounter) stepCounter.textContent = `第 ${state.currentQuestion + 1} / ${total} 题`;
        if (prevBtn) prevBtn.disabled = state.currentQuestion === 0;
        if (nextBtn) {
            nextBtn.hidden = state.currentQuestion === total - 1;
            nextBtn.innerHTML = state.answers[state.currentQuestion] === undefined
                ? '跳过，下一题 <i class="fas fa-arrow-right" aria-hidden="true"></i>'
                : '下一题 <i class="fas fa-arrow-right" aria-hidden="true"></i>';
        }
        if (submitBtn) submitBtn.hidden = state.currentQuestion !== total - 1;
        if (stepNav) {
            const progressLabel = stepCounter;
            if (progressLabel) {
                progressLabel.setAttribute('aria-label', `第 ${state.currentQuestion + 1} 题，共 ${total} 题`);
            }
        }

        if (warningEl && !warningEl.dataset.persistent) warningEl.textContent = '';
        const current = document.getElementById(`question-${state.currentQuestion}`);
        if (current) {
            if (typeof current.focus === 'function') current.focus({ preventScroll: true });
        }
        updateProgress();
    }

    function moveMbtiQuestion(delta) {
        if (!state.quiz || !isMbti(state.quiz)) return;
        const nextIndex = state.currentQuestion + delta;
        if (nextIndex < 0 || nextIndex >= state.quiz.questions.length) return;
        state.currentQuestion = nextIndex;
        window.clearTimeout(state.answerTimer);
        state.answerTimer = 0;
        if (warningEl) {
            warningEl.textContent = '';
            delete warningEl.dataset.persistent;
        }
        updateMbtiQuestionView();
        const question = document.getElementById(`question-${nextIndex}`);
        if (question) scrollToElement(question);
    }

    function submitMbtiTest() {
        const unanswered = state.quiz.questions
            .map((_, index) => index)
            .filter(index => state.answers[index] === undefined);

        if (unanswered.length) {
            const firstUnanswered = unanswered[0];
            if (warningEl) {
                warningEl.dataset.persistent = 'true';
                warningEl.textContent = `还有 ${unanswered.length} 题没有作答，未作答题会按「说不清」计入。`;
            }
            state.currentQuestion = firstUnanswered;
            updateMbtiQuestionView();
            const question = document.getElementById(`question-${firstUnanswered}`);
            if (question) scrollToElement(question);
            showToast(`还有 ${unanswered.length} 题未作答，请确认后再次提交`);
            return;
        }

        const proceed = window.confirm('已完成全部 20 题，提交后查看你的 MBTI 结果？');
        if (!proceed) return;
        const data = buildAnswerData(state.quiz, new Date());
        state.answerData = data;
        showResult(state.quiz, data);
    }

    function onOptionClick(event) {
        const button = event.currentTarget;
        const question = button.closest('.question');
        if (!question) return;

        const questionIndex = Number(question.dataset.index);
        const optionIndex = Number(button.dataset.option);

        question.querySelectorAll('.option').forEach(option => {
            const selected = option === button;
            option.classList.toggle('selected', selected);
            option.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });

        question.classList.remove('is-unanswered');
        state.answers[questionIndex] = optionIndex;
        updateProgress();
        if (isMbti(state.quiz) && questionIndex === state.currentQuestion && nextBtn) {
            nextBtn.innerHTML = '下一题 <i class="fas fa-arrow-right" aria-hidden="true"></i>';
            scheduleMbtiAdvance(questionIndex);
        }
    }

    function updateProgress() {
        if (!state.quiz) return;
        const total = state.quiz.questions.length;
        const answered = Object.keys(state.answers).length;
        const percentage = total ? Math.round((answered / total) * 100) : 0;

        if (progressBar) progressBar.style.width = `${percentage}%`;
        if (progressWrap) progressWrap.setAttribute('aria-valuenow', String(percentage));

        const answeredEl = document.getElementById('quizAnsweredCount');
        if (answeredEl) {
            answeredEl.textContent = isMbti(state.quiz)
                ? `${answered} / ${total} 已作答 · 当前第 ${state.currentQuestion + 1} 题`
                : `${answered} / ${total} 已作答`;
        }
    }

    // ---------- MBTI 计分 ----------

    function computeMbti(quiz) {
        const scores = { E: 0, I: 0, S: 0, N: 0, T: 0, F: 0, J: 0, P: 0 };
        let answered = 0;

        quiz.questions.forEach((question, index) => {
            const selected = state.answers[index];
            if (selected === undefined) return;

            answered += 1;
            const axis = AXIS_META.find(item => item.key === question.axis);
            if (!axis) return;

            const value = Number(selected) - 2;
            if (!value) return;

            const pole = value > 0
                ? question.pole
                : (question.pole === axis.left.pole ? axis.right.pole : axis.left.pole);
            scores[pole] += Math.abs(value);
        });

        const axes = AXIS_META.map(axis => {
            const leftScore = scores[axis.left.pole] || 0;
            const rightScore = scores[axis.right.pole] || 0;
            const sum = leftScore + rightScore;
            const leftPct = sum ? Math.round((leftScore / sum) * 100) : 50;
            const rightPct = 100 - leftPct;
            const diff = Math.abs(leftPct - rightPct);
            const level = diff >= 30 ? 'strong' : diff >= 12 ? 'mild' : 'balanced';
            const letter = leftPct >= rightPct ? axis.left.pole : axis.right.pole;

            return {
                key: axis.key,
                name: axis.name,
                left: { pole: axis.left.pole, label: axis.left.label, pct: leftPct, score: leftScore },
                right: { pole: axis.right.pole, label: axis.right.label, pct: rightPct, score: rightScore },
                letter,
                level,
                diff
            };
        });

        const type = axes.map(axis => axis.letter).join('');
        const strongest = axes.slice().sort((a, b) => b.diff - a.diff)[0] || null;

        return {
            type,
            axes,
            scores,
            answered,
            total: quiz.questions.length,
            clarity: strongest ? strongest.diff : 0,
            strongest: strongest ? strongest.key : null
        };
    }

    function mbtiTypeInfo(quiz, type) {
        const types = quiz && quiz.types ? quiz.types : {};
        return types[type] || null;
    }

    function axisDefinition(quiz, key) {
        const axes = quiz && Array.isArray(quiz.axes) ? quiz.axes : [];
        return axes.find(axis => axis.key === key) || null;
    }

    function axisCopy(quiz, axisResult) {
        const definition = axisDefinition(quiz, axisResult.key);
        if (!definition) return '';

        if (axisResult.level === 'balanced' && definition.balanced) {
            return definition.balanced;
        }

        const side = definition.left && definition.left.pole === axisResult.letter
            ? definition.left
            : definition.right;
        if (!side) return definition.balanced || '';

        if (axisResult.level === 'strong') return side.strong || side.mild || '';
        return side.mild || side.strong || '';
    }

    // ---------- 存档 ----------

    function readMbtiSaved() {
        try {
            const raw = window.localStorage.getItem(MBTI_STORE);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && parsed.type ? parsed : null;
        } catch (error) {
            return null;
        }
    }

    function writeMbtiSaved(payload) {
        try {
            window.localStorage.setItem(MBTI_STORE, JSON.stringify(payload));
            return true;
        } catch (error) {
            return false;
        }
    }

    function formatSavedDate(iso) {
        if (!iso) return '';
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        const pad = value => String(value).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function refreshMbtiHistory() {
        const box = document.getElementById('mbtiHistory');
        if (!box) return;
        const saved = readMbtiSaved();
        if (!saved) {
            box.hidden = true;
            return;
        }

        const typeEl = document.getElementById('mbtiHistoryType');
        const metaEl = document.getElementById('mbtiHistoryMeta');
        if (typeEl) {
            typeEl.textContent = saved.name ? `${saved.type} · ${saved.name}` : saved.type;
        }
        if (metaEl) {
            metaEl.textContent = saved.completedAt
                ? `${formatSavedDate(saved.completedAt)} 完成 · 本机保存`
                : '本机保存';
        }
        box.hidden = false;
    }

    // ---------- 结果数据 ----------

    function buildAnswerData(quiz, completedAt) {
        const mbti = isMbti(quiz) ? computeMbti(quiz) : null;
        state.mbti = mbti;

        const answers = quiz.questions.map((question, index) => {
            const selectedIndex = state.answers[index] === undefined ? null : Number(state.answers[index]);
            const selectedOption = selectedIndex === null ? null : getOption(question, selectedIndex);
            const correctIndex = Number.isInteger(question.answer) ? question.answer : null;
            const correctOption = correctIndex === null ? null : getOption(question, correctIndex);
            const scaleLabel = mbti && selectedIndex !== null
                ? (quiz.scale && quiz.scale[selectedIndex]) || null
                : null;

            return {
                index: index + 1,
                question: question.question,
                options: isMbti(quiz)
                    ? (Array.isArray(quiz.scale) ? quiz.scale.slice() : DEFAULT_SCALE.slice())
                    : (Array.isArray(question.options) ? question.options.map(optionLabel) : []),
                selectedIndex,
                selected: scaleLabel || (selectedOption ? optionLabel(selectedOption) : null),
                axis: question.axis || null,
                pole: question.pole || null,
                correctIndex,
                correct: correctOption ? optionLabel(correctOption) : null,
                isCorrect: correctIndex === null ? null : selectedIndex === correctIndex,
                explanation: question.explanation || null
            };
        });

        const total = answers.length;
        const answered = answers.filter(answer => answer.selectedIndex !== null).length;
        const score = mbti ? null : answers.filter(answer => answer.isCorrect === true).length;
        const percentage = mbti ? null : Math.round((score / total) * 100);

        return {
            quiz: {
                id: state.category,
                title: quiz.title,
                type: quiz.type || 'quiz'
            },
            startedAt: new Date(state.startedAt).toISOString(),
            completedAt: completedAt.toISOString(),
            durationSeconds: Math.max(1, Math.round((completedAt.getTime() - state.startedAt) / 1000)),
            total,
            answered,
            score,
            percentage,
            mbti: mbti
                ? {
                    type: mbti.type,
                    axes: mbti.axes.map(axis => ({
                        key: axis.key,
                        name: axis.name,
                        letter: axis.letter,
                        level: axis.level,
                        left: axis.left,
                        right: axis.right
                    }))
                }
                : null,
            answers
        };
    }

    function submitQuiz() {
        if (!state.quiz) return;

        if (isMbti(state.quiz)) {
            window.clearTimeout(state.answerTimer);
            state.answerTimer = 0;
            if (warningEl) {
                warningEl.textContent = '';
                delete warningEl.dataset.persistent;
            }
            submitMbtiTest();
            return;
        }

        const total = state.quiz.questions.length;
        const answered = Object.keys(state.answers).length;

        if (answered < total) {
            const proceed = window.confirm(
                `还有 ${total - answered} 题没有作答，未作答将计为错误。仍要提交吗？`
            );
            if (!proceed) {
                const firstUnanswered = state.quiz.questions.findIndex(
                    (_, index) => state.answers[index] === undefined
                );
                const questionEl = document.getElementById(`question-${firstUnanswered}`);
                if (questionEl) {
                    questionEl.classList.add('is-unanswered');
                    scrollToElement(questionEl);
                }
                return;
            }
        }

        const data = buildAnswerData(state.quiz, new Date());
        state.answerData = data;
        showResult(state.quiz, data);
    }

    function formatDuration(seconds) {
        if (seconds < 60) return `${seconds} 秒`;
        return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
    }

    function showResult(quiz, data) {
        quizContainer.classList.add('hidden');
        const isMbtiResult = isMbti(quiz) || data.quiz.type === 'mbti';
        setMbtiFocusMode(isMbtiResult);
        quizContainer.classList.remove('is-mbti');
        if (stepNav) stepNav.hidden = true;
        if (submitArea) submitArea.classList.remove('is-mbti-submit');
        if (submitBtn) {
            submitBtn.hidden = false;
            submitBtn.classList.remove('is-mbti-submit-button');
        }
        result.classList.remove('hidden');
        setMbtiFocusMode(false);

        const mbti = isMbtiResult;
        result.classList.toggle('is-mbti', mbti);
        result.classList.toggle('is-personality', mbti);

        const scoreCircle = document.getElementById('scoreCircle');
        const scoreText = document.getElementById('scoreText');
        const titleEl = document.getElementById('resultTitle');
        const messageEl = document.getElementById('resultMessage');
        const statsEl = document.getElementById('resultStats');

        if (mbti) {
            const info = data.mbti || state.mbti;
            const typeInfo = info ? mbtiTypeInfo(quiz, info.type) : null;
            const typeCode = info ? info.type : '----';

            if (scoreCircle) scoreCircle.style.display = 'none';
            if (titleEl) titleEl.textContent = `你的类型是 ${typeCode}${typeInfo ? ` · ${typeInfo.name}` : ''}`;
            if (messageEl) {
                messageEl.textContent = typeInfo
                    ? `${typeInfo.tagline} 下面是四个维度的得分和逐维度解读。`
                    : '下面是四个维度的得分和逐维度解读。';
            }

            if (statsEl) {
                const stats = info
                    ? [
                        ['类型', typeCode],
                        ['完成题目', `${data.answered}/${data.total}`],
                        ['用时', formatDuration(data.durationSeconds || 0)],
                        ['最明显', info.axes && info.axes.length
                            ? `${info.axes.slice().sort((a, b) => Math.abs(b.left.pct - b.right.pct) - Math.abs(a.left.pct - a.right.pct))[0].name}`
                            : '—']
                    ]
                    : [];
                statsEl.innerHTML = stats.map(([label, value]) => `
                    <div class="result-stat">
                        <strong>${escapeHtml(value)}</strong>
                        <span>${escapeHtml(label)}</span>
                    </div>
                `).join('');
            }

            renderMbtiDetail(quiz, data);
            saveMbtiFromResult(quiz, data);
            renderReview(data);
            const preview = document.getElementById('answerDataPreview');
            if (preview) preview.textContent = JSON.stringify(data, null, 2);

            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => scrollToElement(result));
            });
            return;
        }

        if (scoreCircle) scoreCircle.style.display = '';
        if (scoreText) scoreText.textContent = `${data.score}/${data.total}`;
        if (scoreCircle) {
            scoreCircle.style.setProperty('--score-angle', `${data.percentage * 3.6}deg`);
        }

        let title;
        let message;
        if (data.percentage >= 90) {
            title = '🎉 优秀！你表现得很棒！';
            message = `你的正确率为 ${data.percentage}%。你对这个领域的知识掌握得非常扎实，继续保持。`;
        } else if (data.percentage >= 80) {
            title = '👍 很好！再接再厉！';
            message = `你的正确率为 ${data.percentage}%。你的知识基础不错，还有一些可以继续加强的地方。`;
        } else if (data.percentage >= 70) {
            title = '🙂 及格！还可以更好！';
            message = `你的正确率为 ${data.percentage}%。基础知识已经掌握了一部分，建议再看一眼错题。`;
        } else if (data.percentage >= 60) {
            title = '🤔 需要努力！';
            message = `你的正确率为 ${data.percentage}%。这个领域还有不少知识需要进一步学习和巩固。`;
        } else {
            title = '😅 加油吧！';
            message = `你的正确率为 ${data.percentage}%。建议从基础知识开始系统学习，下次会更好。`;
        }
        if (titleEl) titleEl.textContent = title;
        if (messageEl) messageEl.textContent = message;

        if (statsEl) {
            const stats = [
                ['正确', `${data.score} 题`],
                ['错误', `${data.total - data.score} 题`],
                ['正确率', `${data.percentage}%`],
                ['用时', formatDuration(data.durationSeconds)]
            ];
            statsEl.innerHTML = stats.map(([label, value]) => `
                <div class="result-stat">
                    <strong>${escapeHtml(value)}</strong>
                    <span>${escapeHtml(label)}</span>
                </div>
            `).join('');
        }

        renderReview(data);

        const preview = document.getElementById('answerDataPreview');
        if (preview) preview.textContent = JSON.stringify(data, null, 2);

        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => scrollToElement(result));
        });
    }

    function saveMbtiFromResult(quiz, data) {
        if (!data.mbti) return;
        const typeInfo = mbtiTypeInfo(quiz, data.mbti.type);
        writeMbtiSaved({
            version: 1,
            type: data.mbti.type,
            name: typeInfo ? typeInfo.name : null,
            completedAt: data.completedAt,
            durationSeconds: data.durationSeconds,
            answered: data.answered,
            axes: data.mbti.axes,
            scores: state.mbti ? state.mbti.scores : null
        });
        refreshMbtiHistory();
    }

    function renderMbtiDetail(quiz, data) {
        if (!mbtiDetailEl) return;

        const info = data.mbti;
        if (!info || !Array.isArray(info.axes) || !info.axes.length) {
            mbtiDetailEl.hidden = true;
            mbtiDetailEl.innerHTML = '';
            return;
        }

        const typeInfo = mbtiTypeInfo(quiz, info.type);
        const strengthList = typeInfo && Array.isArray(typeInfo.strengths) ? typeInfo.strengths : [];
        const growthList = typeInfo && Array.isArray(typeInfo.growth) ? typeInfo.growth : [];

        const axesHtml = info.axes.map(axis => {
            const leftActive = axis.letter === axis.left.pole;
            const definition = axisDefinition(quiz, axis.key);
            const copy = axisCopy(quiz, axis);
            const levelLabel = axis.level === 'strong'
                ? '明显'
                : axis.level === 'mild'
                    ? '倾向'
                    : '接近中间';
            const leftPct = axis.left.pct === undefined ? 50 : axis.left.pct;
            const rightPct = axis.right.pct === undefined ? 100 - leftPct : axis.right.pct;

            return `
                <article class="mbti-axis">
                    <p class="mbti-axis-name">${escapeHtml(axis.name)}</p>
                    <div class="mbti-axis-head">
                        <span class="mbti-axis-side ${leftActive ? 'is-active' : ''}">
                            <b>${escapeHtml(axis.left.label)}</b><em>${escapeHtml(axis.left.pole)}</em>
                        </span>
                        <span class="mbti-axis-mid">
                            <strong>${leftPct} : ${rightPct}</strong>
                            <small>${levelLabel}</small>
                        </span>
                        <span class="mbti-axis-side is-right ${leftActive ? '' : 'is-active'}">
                            <b>${escapeHtml(axis.right.label)}</b><em>${escapeHtml(axis.right.pole)}</em>
                        </span>
                    </div>
                    <div class="mbti-axis-track" role="img"
                         aria-label="${escapeHtml(axis.left.label)} ${leftPct}%，${escapeHtml(axis.right.label)} ${rightPct}%">
                        <span class="mbti-axis-fill" style="width: ${leftPct}%"></span>
                        <span class="mbti-axis-center" aria-hidden="true"></span>
                    </div>
                    <p class="mbti-axis-copy">${escapeHtml(copy)}</p>
                </article>
            `;
        }).join('');

        const strengthsHtml = strengthList.length
            ? `<ul>${strengthList.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
            : '<p class="mbti-empty">暂无。</p>';
        const growthHtml = growthList.length
            ? `<ul>${growthList.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
            : '<p class="mbti-empty">暂无。</p>';

        mbtiDetailEl.innerHTML = `
            <div class="mbti-type-head">
                <span class="mbti-code">${escapeHtml(info.type)}</span>
                <div class="mbti-type-copy">
                    <h3>${escapeHtml(typeInfo ? typeInfo.name : '人格类型')}</h3>
                    <p class="mbti-tagline">${escapeHtml(typeInfo ? typeInfo.tagline : '')}</p>
                </div>
            </div>
            <p class="mbti-summary">${escapeHtml(typeInfo ? typeInfo.summary : '')}</p>
            <div class="mbti-lists">
                <div class="mbti-list">
                    <h4><i class="fas fa-circle-check" aria-hidden="true"></i> 优势</h4>
                    ${strengthsHtml}
                </div>
                <div class="mbti-list mbti-list--growth">
                    <h4><i class="fas fa-circle-arrow-up" aria-hidden="true"></i> 待提升</h4>
                    ${growthHtml}
                </div>
            </div>
            <div class="mbti-axes">
                <div class="mbti-axes-head">
                    <h4>四个维度</h4>
                    <small>每条越靠近一端，说明该偏好越明显；接近 50 : 50 说明你在两端之间比较均衡。</small>
                </div>
                ${axesHtml}
            </div>
            <p class="mbti-disclaimer">题目由本站自编，参照 MBTI 四组偏好维度计分，不是官方 MBTI 量表，也不构成心理或医学诊断。结果只保存在这台设备的浏览器里，可以随时清除。</p>
        `;
        mbtiDetailEl.hidden = false;
    }

    function renderReview(data) {
        const isMbtiResult = data.quiz.type === 'mbti';
        const reviewEl = document.getElementById('answerReview');
        if (!reviewEl) return;

        if (isMbtiResult && (!Array.isArray(data.answers) || !data.answers.length)) {
            reviewEl.innerHTML = '<p class="review-empty">这是从本机存档里打开的历史结果，没有逐题记录。</p>';
            return;
        }

        const items = data.answers.map(answer => {
            const statusClass = isMbtiResult
                ? 'is-neutral'
                : answer.selectedIndex === null
                    ? 'is-unanswered'
                    : answer.isCorrect
                        ? 'is-correct'
                        : 'is-wrong';
            const statusLabel = isMbtiResult
                ? '已选择'
                : answer.selectedIndex === null
                    ? '未作答'
                    : answer.isCorrect
                        ? '正确'
                        : '错误';
            const selected = answer.selected || '未作答';
            const selectedDetail = answer.axis
                ? `${selected} · ${answer.axis} / ${answer.pole || ''}`
                : selected;

            return `
                <article class="review-item ${statusClass}">
                    <div class="review-head">
                        <span class="review-index">${String(answer.index).padStart(2, '0')}</span>
                        <p class="review-question">${escapeHtml(answer.question)}</p>
                        <span class="review-status">${statusLabel}</span>
                    </div>
                    <div class="review-answers">
                        <span class="review-chip">你的选择 <strong>${escapeHtml(selectedDetail)}</strong></span>
                        ${answer.correct ? `<span class="review-chip is-correct">正确答案 <strong>${escapeHtml(answer.correct)}</strong></span>` : ''}
                    </div>
                    ${answer.explanation ? `<p class="review-explanation">${escapeHtml(answer.explanation)}</p>` : ''}
                </article>
            `;
        }).join('');

        reviewEl.innerHTML = items;
    }

    async function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (error) {
                // 继续使用兼容方案。
            }
        }

        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-999px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();

        let copied = false;
        try {
            copied = document.execCommand('copy');
        } catch (error) {
            copied = false;
        }
        area.remove();
        return copied;
    }

    async function copyAnswerData() {
        if (!state.answerData) return;
        const text = JSON.stringify(state.answerData, null, 2);
        const copied = await copyText(text);
        if (copied) {
            showToast('答题数据已复制到剪贴板');
            return;
        }

        // 浏览器拒绝剪贴板权限时，展开 JSON 并选中内容，方便直接按 Ctrl+C。
        const details = document.querySelector('.answer-json');
        if (details) details.open = true;
        const preview = document.getElementById('answerDataPreview');
        if (preview && window.getSelection) {
            const range = document.createRange();
            range.selectNodeContents(preview);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            preview.scrollIntoView({ behavior: 'smooth', block: 'center' });
            showToast('复制受限，已选中 JSON，请按 Ctrl+C 复制', 3600);
        } else {
            showToast('复制失败，请展开原始 JSON 手动复制', 3600);
        }
    }

    function downloadAnswerData() {
        if (!state.answerData) return;
        const text = JSON.stringify(state.answerData, null, 2);
        const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const now = new Date();
        const stamp = [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0'),
            '-',
            String(now.getHours()).padStart(2, '0'),
            String(now.getMinutes()).padStart(2, '0')
        ].join('');
        const link = document.createElement('a');
        link.href = url;
        link.download = `wza-quiz-${state.category || 'result'}-${stamp}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('答题数据已开始下载');
    }

    function backToCategories() {
        const quizVisible = !quizContainer.classList.contains('hidden');
        if (quizVisible && Object.keys(state.answers).length) {
            const proceed = window.confirm('退出后本次作答不会保留，确定返回分类吗？');
            if (!proceed) return;
        }

        window.clearTimeout(state.answerTimer);
        state.answerTimer = 0;
        quizContainer.classList.add('hidden');
        setMbtiFocusMode(false);
        quizContainer.classList.remove('is-mbti');
        quizEl.classList.remove('quiz-question-list--scale');
        if (stepNav) stepNav.hidden = true;
        if (submitArea) submitArea.classList.remove('is-mbti-submit');
        if (submitBtn) {
            submitBtn.hidden = false;
            submitBtn.classList.remove('is-mbti-submit-button');
        }
        result.classList.add('hidden');
        result.classList.remove('is-mbti', 'is-personality');
        if (mbtiDetailEl) {
            mbtiDetailEl.hidden = true;
            mbtiDetailEl.innerHTML = '';
        }
        categorySection.classList.remove('hidden');

        state.category = null;
        state.quiz = null;
        state.answers = {};
        state.answerData = null;
        state.mbti = null;
        state.currentQuestion = 0;

        if (progressBar) progressBar.style.width = '0%';
        if (progressWrap) progressWrap.setAttribute('aria-valuenow', '0');
        const answeredEl = document.getElementById('quizAnsweredCount');
        if (answeredEl) answeredEl.textContent = '0 / 0 已作答';
        if (warningEl) warningEl.textContent = '';

        window.requestAnimationFrame(() => scrollToElement(categorySection));
    }

    async function viewSavedMbti() {
        const saved = readMbtiSaved();
        if (!saved) {
            showToast('本机还没有保存过结果');
            return;
        }

        try {
            const quiz = await loadQuiz(MBTI_CATEGORY);
            state.category = MBTI_CATEGORY;
            state.quiz = quiz;
            state.answers = {};
            state.startedAt = Date.now();
            state.mbti = null;
            state.currentQuestion = 0;
            setMbtiFocusMode(true);

            const data = {
                quiz: { id: MBTI_CATEGORY, title: quiz.title, type: 'mbti' },
                startedAt: saved.completedAt || new Date().toISOString(),
                completedAt: saved.completedAt || new Date().toISOString(),
                durationSeconds: saved.durationSeconds || 0,
                total: quiz.questions.length,
                answered: saved.answered || quiz.questions.length,
                score: null,
                percentage: null,
                mbti: { type: saved.type, axes: saved.axes || [] },
                answers: []
            };

            state.answerData = data;
            categorySection.classList.add('hidden');
            showResult(quiz, data);
            showToast('已打开上次保存的结果');
        } catch (error) {
            console.error('Failed to load saved MBTI result:', error);
            showToast('题库加载失败，请通过本地服务器后重试。', 3600);
        }
    }

    function clearSavedMbti() {
        try {
            window.localStorage.removeItem(MBTI_STORE);
        } catch (error) {
            // 忽略存储异常。
        }
        refreshMbtiHistory();
        showToast('本机保存的结果已清除');
    }

    async function hydrateCategoryCounts() {
        try {
            const manifest = await fetchJson('questions/manifest.json');
            if (!Array.isArray(manifest)) return;

            manifest.forEach(item => {
                const card = Array.from(document.querySelectorAll('.category-card'))
                    .find(entry => entry.dataset.category === item.id);
                if (!card) return;

                const countEl = card.querySelector('.category-count');
                if (countEl && item.count) countEl.textContent = `${item.count} 道题`;

                const descEl = card.querySelector('.category-copy small');
                if (descEl && item.description) descEl.textContent = item.description;
            });
        } catch (error) {
            // 静态数量和描述已经写在页面里，清单加载失败不影响使用。
        }
    }

    function init() {
        document.querySelectorAll('.category-card').forEach(card => {
            card.addEventListener('click', () => startQuiz(card.dataset.category));
        });

        const quizBackBtn = document.getElementById('quizBackBtn');
        if (quizBackBtn) quizBackBtn.addEventListener('click', backToCategories);
        if (submitBtn) submitBtn.addEventListener('click', submitQuiz);

        if (prevBtn) prevBtn.addEventListener('click', () => moveMbtiQuestion(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => moveMbtiQuestion(1));

        const retryBtn = document.getElementById('retryBtn');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                if (state.category) startQuiz(state.category);
            });
        }

        const backToCategoriesBtn = document.getElementById('backToCategoriesBtn');
        if (backToCategoriesBtn) backToCategoriesBtn.addEventListener('click', backToCategories);

        const copyDataBtn = document.getElementById('copyDataBtn');
        if (copyDataBtn) copyDataBtn.addEventListener('click', copyAnswerData);

        const downloadDataBtn = document.getElementById('downloadDataBtn');
        if (downloadDataBtn) downloadDataBtn.addEventListener('click', downloadAnswerData);

        const historyView = document.getElementById('mbtiHistoryView');
        if (historyView) historyView.addEventListener('click', viewSavedMbti);

        const historyClear = document.getElementById('mbtiHistoryClear');
        if (historyClear) historyClear.addEventListener('click', clearSavedMbti);

        refreshMbtiHistory();
        hydrateCategoryCounts();

        const hash = (window.location && window.location.hash) || '';
        if (/^#mbti$/i.test(hash)) {
            startQuiz(MBTI_CATEGORY);
        } else if (/^#mbti-history$/i.test(hash)) {
            if (readMbtiSaved()) {
                const box = document.getElementById('mbtiHistory');
                if (box) window.requestAnimationFrame(() => scrollToElement(box));
            } else {
                showToast('本机还没有保存过人格测试结果', 3200);
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
