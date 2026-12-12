(function () {
    'use strict';

    const SCRIPT_URL = document.currentScript && document.currentScript.src
        ? document.currentScript.src
        : new URL('js/birthdays.js', location.href).href;
    const DATA_URL = window.BIRTHDAY_DATA_URL || new URL('../data/friends-birthdays.json', SCRIPT_URL).href;
    const STYLE_ID = 'friend-birthday-style';
    const BANNER_ID = 'friend-birthday-banner';
    const BANNER_CONTENT_ID = 'friendBirthdayContent';
    const REFRESH_MS = 60 * 60 * 1000;
    const DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    function localDateParts(date) {
        const values = {};
        DATE_FORMATTER.formatToParts(date).forEach((part) => {
            if (part.type !== 'literal') values[part.type] = Number(part.value);
        });
        return values;
    }

    function dayIndex(year, month, day) {
        return Date.UTC(year, month - 1, day) / 86400000;
    }

    function parseBirthday(value) {
        const input = String(value || '');
        const display = input.match(/^待核实[：:]\s*(\d{1,2})-(\d{1,2})$/);
        const raw = display ? `${String(display[1]).padStart(2, '0')}-${String(display[2]).padStart(2, '0')}` : input;
        const match = raw.match(/^(?:(\d{4})-)?(\d{2})-(\d{2})$/);
        if (!match) return null;
        const year = match[1] ? Number(match[1]) : null;
        const month = Number(match[2]);
        const day = Number(match[3]);
        if (month < 1 || month > 12 || day < 1 || day > 31) return null;
        const check = new Date(Date.UTC(2000, month - 1, day));
        if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
        if (year !== null && (year < 1900 || year > new Date().getFullYear())) return null;
        return { year, month, day };
    }

    function birthdayDistance(parts, birthday) {
        const today = dayIndex(parts.year, parts.month, parts.day);
        const candidates = [parts.year - 1, parts.year, parts.year + 1].map((year) => {
            let month = birthday.month;
            let day = birthday.day;
            if (month === 2 && day === 29 && !isLeapYear(year)) day = 28;
            return dayIndex(year, month, day) - today;
        });
        return candidates.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    }

    function isLeapYear(year) {
        return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    }

    function ageOnDate(birthday, parts) {
        if (birthday.year === null) return null;
        let age = parts.year - birthday.year;
        if (parts.month < birthday.month ||
            (parts.month === birthday.month && parts.day < birthday.day)) age -= 1;
        return age >= 0 ? age : null;
    }

    function estimatedGrade(birthday, rules, parts) {
        if (birthday.year === null) return '';
        const cutoffBeforeSchool = birthday.month > rules.cutoffMonth ||
            (birthday.month === rules.cutoffMonth && birthday.day > rules.cutoffDay);
        const schoolYearEntry = birthday.year + rules.entryAge + (cutoffBeforeSchool ? 1 : 0);
        const currentSchoolYearStart = parts.month >= rules.schoolStartMonth
            ? parts.year
            : parts.year - 1;
        const yearsSinceEntry = currentSchoolYearStart - schoolYearEntry;
        if (yearsSinceEntry < 0) return '';
        if (yearsSinceEntry < rules.primaryYears) return `小学${yearsSinceEntry + 1}年级`;
        const middleYear = yearsSinceEntry - rules.primaryYears;
        if (middleYear < rules.middleYears) return `初中${middleYear + 1}年级`;
        const highYear = middleYear - rules.middleYears;
        if (highYear < rules.highYears) return `高中${highYear + 1}年级`;
        const universityYear = highYear - rules.highYears;
        if (universityYear < rules.universityYears) return `大学${universityYear + 1}年级`;
        return '';
    }

    function updateFriendPages(data, parts) {
        const byProfile = new Map((data.friends || []).map((friend) => [friend.profile, friend]));
        const friend = byProfile.get(relativeProfilePath());
        if (!friend) return;
        const list = document.querySelector('.friend-home-info-list');
        if (!list) return;
        const birthday = parseBirthday(friend.birthday);
        const items = Array.from(list.querySelectorAll('li'));
        const rowFor = (labels) => items.find((item) => {
            const label = item.querySelector('span');
            return label && labels.includes(label.textContent.trim());
        });
        const ageRow = rowFor(['年龄']);
        if (ageRow) {
            if (!birthday || birthday.year === null) {
                ageRow.hidden = true;
            } else {
                const age = ageOnDate(birthday, parts);
                const value = ageRow.querySelector('strong');
                if (age !== null && value) {
                    value.textContent = `${age} 岁`;
                    ageRow.hidden = false;
                } else {
                    ageRow.hidden = true;
                }
            }
        }

        if (!friend.updateGrade || !birthday || birthday.year === null) return;
        let gradeRow = rowFor(['年级']);
        if (!gradeRow) {
            gradeRow = document.createElement('li');
            gradeRow.innerHTML = '<span>年级</span><strong></strong>';
            const birthdayRow = rowFor(['生日']);
            if (birthdayRow) list.insertBefore(gradeRow, birthdayRow.nextSibling);
            else list.appendChild(gradeRow);
        }
        const grade = estimatedGrade(birthday, data.gradeRules, parts);
        const gradeValue = gradeRow.querySelector('strong');
        if (grade && gradeValue) {
            gradeValue.textContent = grade;
            gradeRow.hidden = false;
        } else {
            gradeRow.hidden = true;
        }
    }

    function relativeProfilePath() {
        const path = location.pathname.replace(/^\/+/, '');
        return path || '';
    }

    function excludedPage() {
        const path = location.pathname.toLowerCase();
        return path === '/idcard.html' ||
            /^\/friends\/friend-[^/]+\.html$/.test(path) ||
            document.body.classList.contains('friend-home') ||
            document.body.classList.contains('games-page') ||
            document.body.classList.contains('racing-page') ||
            document.body.classList.contains('match3-page') ||
            document.body.classList.contains('overdraft-page') ||
            path === '/games.html' ||
            document.body.classList.contains('game-page') ||
            /(?:^|\/)(?:plantcurse|fruitmerge|match3|racing3d|overdraft)\.html$/.test(path) ||
            document.body.dataset.pageType === 'game';
    }

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .friend-birthday-banner {
                position: relative; z-index: 1100; display: flex; align-items: center; gap: 12px;
                width: 100%; min-height: 42px; overflow: hidden; padding: 8px 16px;
                color: #713f12; background: linear-gradient(90deg, #fef3c7, #fde68a, #fef3c7);
                border-bottom: 1px solid rgba(180, 83, 9, .2); font: 700 .9rem/1.4 inherit;
            }
            .friend-birthday-banner__badge { flex: 0 0 auto; white-space: nowrap; }
            .friend-birthday-banner__viewport { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; }
            .friend-birthday-banner__track { display: flex; width: max-content; animation: friend-birthday-scroll 20s linear infinite; }
            .friend-birthday-banner__slide { flex: 0 0 auto; padding-right: 4rem; }
            .friend-birthday-banner:hover .friend-birthday-banner__track { animation-play-state: paused; }
            @keyframes friend-birthday-scroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }
            @media (prefers-reduced-motion: reduce) { .friend-birthday-banner__track { animation: none; width: auto; } .friend-birthday-banner__slide:last-child { display: none; } }
        `;
        document.head.appendChild(style);
    }

    function ensureBanner() {
        let banner = document.getElementById(BANNER_ID);
        if (banner) return banner;
        banner = document.createElement('aside');
        banner.id = BANNER_ID;
        banner.className = 'friend-birthday-banner';
        banner.setAttribute('role', 'region');
        banner.setAttribute('aria-label', '生日祝福公告');
        banner.innerHTML = '<span class="friend-birthday-banner__badge" aria-hidden="true">🎂 生日公告</span><div class="friend-birthday-banner__viewport"><div class="friend-birthday-banner__track" id="friendBirthdayContent"></div></div>';
        document.body.insertBefore(banner, document.body.firstChild);
        return banner;
    }

    function renderAnnouncement(friends) {
        if (excludedPage()) return;
        const previous = document.getElementById(BANNER_ID);
        if (!friends.length) {
            if (previous) previous.remove();
            return;
        }
        ensureStyles();
        ensureBanner();
        const track = document.getElementById(BANNER_CONTENT_ID);
        if (!track) return;
        track.replaceChildren();
        const messages = friends.map((friend) => `祝${friend.name}生日快乐！`);
        [messages, messages].forEach((copy, copyIndex) => {
            copy.forEach((message, index) => {
                const slide = document.createElement('span');
                slide.className = 'friend-birthday-banner__slide';
                slide.textContent = message;
                if (copyIndex === 1 && index === 0) slide.setAttribute('aria-hidden', 'true');
                track.appendChild(slide);
            });
        });
    }

    async function refresh() {
        if (!document.body || !document.documentElement) return;
        try {
            const response = await fetch(DATA_URL, { cache: 'no-cache' });
            if (!response.ok) return;
            const data = await response.json();
            const now = new Date();
            const parts = localDateParts(now);
            const windowDays = Number.isFinite(data.birthdayWindowDays) ? data.birthdayWindowDays : 0;
            const birthdayFriends = [];
            (data.friends || []).forEach((friend) => {
                const birthday = parseBirthday(friend.birthday);
                if (!birthday) return;
                const distance = birthdayDistance(parts, birthday);
                if (Math.abs(distance) <= windowDays) birthdayFriends.push(friend);
            });
            updateFriendPages(data, parts);
            renderAnnouncement(birthdayFriends);
        } catch (error) {
            // Missing/unavailable JSON should not disrupt the host page.
        }
    }

    function start() {
        refresh();
        window.setInterval(refresh, REFRESH_MS);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') refresh();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();
