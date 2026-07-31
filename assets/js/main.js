/* =========================================================
   TOPOGRAPH — expedition field survey portfolio
   Vanilla ES6+. Fetches the 10-file data contract, hydrates
   every visible string, draws the contour field + route trail.
   ========================================================= */
(() => {
    'use strict';

    // ---------- helpers ----------
    const qs = (sel, root = document) => root.querySelector(sel);
    const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
    const pad2 = (n) => String(n).padStart(2, '0');
    const motionOK = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fetchJSON = (name) =>
        fetch(`data/${name}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const showSection = (id) => { const el = qs(id); if (el) el.hidden = false; };
    const debounce = (fn, ms) => {
        let t;
        return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    };
    const extLink = (url) => (/^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : '');

    // Deterministic PRNG so the contour art is stable across loads/resizes.
    const mulberry32 = (a) => () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const SEED = 20177;

    // ---------- boot ----------
    document.addEventListener('DOMContentLoaded', init);

    async function init() {
        const names = ['site-config', 'navigation', 'hero', 'about', 'experience',
            'projects', 'skills', 'education', 'contact', 'footer'];
        const [config, nav, hero, about, experience, projects, skills, education, contact, footer] =
            await Promise.all(names.map(fetchJSON));

        hydrateConfig(config);
        hydrateNav(nav);
        hydrateHero(hero);
        hydrateBrief(about);
        hydrateRoute(experience);
        hydrateSpecimens(projects);
        hydrateLegend(skills);
        hydrateCamps(education);
        hydrateContact(contact);
        hydrateFooter(footer);
        pruneNav();
        initNavInteractions();
        initReveals();
        initWaypointObserver();

        const rebuild = () => { fitName(); drawContours(); buildTrail(); updateTrailProgress(); };
        requestAnimationFrame(rebuild);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(rebuild);
        window.addEventListener('resize', debounce(rebuild, 160));

        let ticking = false;
        window.addEventListener('scroll', () => {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(() => { updateTrailProgress(); onNavScroll(); ticking = false; });
        }, { passive: true });
    }

    // ---------- site config ----------
    function hydrateConfig(data) {
        const meta = (data && data.meta) || null;
        if (!meta) return;
        if (meta.title) document.title = meta.title;
        if (meta.description) qs('meta[name="description"]').setAttribute('content', meta.description);
        if (meta.author) qs('meta[name="author"]').setAttribute('content', meta.author);
    }

    // ---------- navigation ----------
    function hydrateNav(data) {
        if (!data || !data.brand) return;
        qs('#brand-name').textContent = data.brand.name || '';
        const items = data.menuItems || [];
        qs('#nav-menu').innerHTML = items.map((item) =>
            `<li><a class="nav-link" href="${esc(item.href)}">${esc(item.text)}</a></li>`
        ).join('');
    }

    // ---------- hero ----------
    function hydrateHero(data) {
        if (!data || !data.name) return;
        qs('#hero-coords-text').textContent = data.coordinates || '';
        qs('#hero-coords').style.display = data.coordinates ? '' : 'none';
        qs('#hero-name').textContent = data.name;
        qs('#hero-exp-label').textContent = data.expeditionLabel || '';
        qs('#hero-title').textContent = data.title || '';
        qs('#hero-journal').textContent = data.journal || '';
        qs('#hero-journal').style.display = data.journal ? '' : 'none';

        const cta = data.cta || {};
        const buttons = [];
        if (cta.primary && cta.primary.text) {
            buttons.push(`<a class="btn btn-primary" href="${esc(cta.primary.href)}">${esc(cta.primary.text)} <span class="btn-glyph" aria-hidden="true">&#8600;</span></a>`);
        }
        if (cta.secondary && cta.secondary.text) {
            buttons.push(`<a class="btn btn-secondary" href="${esc(cta.secondary.href)}">${esc(cta.secondary.text)}</a>`);
        }
        qs('#hero-cta').innerHTML = buttons.join('');

        const readouts = (data.readouts || []).filter((r) => r && r.value);
        qs('#hero-readouts').innerHTML = readouts.map((r) =>
            `<div class="readout"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`
        ).join('');
        qs('#hero-readouts').style.display = readouts.length ? '' : 'none';

        showSection('#top');
        fitName();
    }

    // Batched fit-to-width: one read pass, one proportional write, one
    // correction cycle — no interleaved layout thrash.
    function fitName() {
        const el = qs('#hero-name');
        if (!el || !el.textContent) return;
        el.style.fontSize = '';
        const base = parseFloat(window.getComputedStyle(el).fontSize);
        let sw = el.scrollWidth;
        let cw = el.clientWidth;
        if (!sw || !cw || sw <= cw) return;
        let size = Math.max(24, Math.floor((base * cw) / sw) - 1);
        el.style.fontSize = size + 'px';
        sw = el.scrollWidth;
        cw = el.clientWidth;
        if (sw > cw && size > 24) {
            size = Math.max(24, Math.floor((size * cw) / sw) - 1);
            el.style.fontSize = size + 'px';
        }
    }

    // ---------- survey brief (about) ----------
    function hydrateBrief(data) {
        if (!data) return;
        const content = data.content || [];
        const facts = (data.facts || []).filter((f) => f && f.value);
        if (!content.length && !facts.length) return;
        qs('#brief-kicker').textContent = data.sectionKicker || '';
        qs('#brief-title').textContent = data.sectionTitle || '';
        qs('#brief-content').innerHTML = content.map((p) => `<p>${esc(p)}</p>`).join('');
        qs('#brief-facts').innerHTML = facts.map((f) =>
            `<div class="fact"><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`
        ).join('');
        qs('#brief-facts').style.display = facts.length ? '' : 'none';
        showSection('#brief');
    }

    // ---------- the route (experience) ----------
    function flagSVG(label) {
        return `<svg class="wp-flag" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">` +
            `<line x1="4" y1="2" x2="4" y2="44" stroke="#26241E" stroke-width="2"/>` +
            `<path d="M4 3 L43 11.5 L4 20 Z" fill="#B4552D"/>` +
            `<text x="17" y="14.6" text-anchor="middle" font-family="Sora, sans-serif" font-size="9.5" font-weight="700" fill="#F4F1E7">${esc(label)}</text>` +
            `<circle cx="4" cy="44" r="2.6" fill="#26241E"/></svg>`;
    }

    function hydrateRoute(data) {
        if (!data || !Array.isArray(data.waypoints) || data.waypoints.length === 0) return;
        qs('#route-kicker').textContent = data.sectionKicker || '';
        qs('#route-title').textContent = data.sectionTitle || '';
        qs('#route-list').innerHTML = data.waypoints.map((w, i) => {
            const num = pad2(i + 1);
            const loc = w.location ? ` <span class="wp-loc">&middot; ${esc(String(w.location).toUpperCase())}</span>` : '';
            const desc = w.description ? `<p class="wp-desc">${esc(w.description)}</p>` : '';
            const notes = (w.notes && w.notes.length)
                ? `<ul class="wp-notes">${w.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
            const kit = (w.kit && w.kit.length)
                ? `<p class="wp-kit"><span class="kit-label">KIT &mdash;</span> ${w.kit.map(esc).join(' &middot; ')}</p>` : '';
            return `<li class="waypoint">${flagSVG(num)}<div class="wp-body">` +
                `<p class="wp-meta">WPT ${num} &middot; ${esc(w.period || '')}${loc}</p>` +
                `<h3 class="wp-role">${esc(w.role)}</h3>` +
                `<p class="wp-company">${esc(w.company)}</p>` +
                desc + notes + kit + `</div></li>`;
        }).join('');
        showSection('#route');
    }

    // Trail path: a meandering dotted line planted with each waypoint flag.
    const trail = { mask: null, len: 0 };

    function buildTrail() {
        const rail = qs('#route-rail');
        const list = qs('#route-list');
        const section = qs('#route');
        if (!rail || !list || !section || section.hidden) return;
        const items = qsa('.waypoint', list);
        if (!items.length) { rail.innerHTML = ''; trail.mask = null; return; }

        const railW = rail.offsetWidth || 96;
        const H = Math.max(list.offsetHeight, 10);
        const frac = [0.34, 0.64, 0.38, 0.68, 0.32, 0.6];
        const pts = items.map((li, i) => {
            const x = Math.round(railW * frac[i % frac.length]);
            const flag = qs('.wp-flag', li);
            if (flag) flag.style.left = (x - railW - 4) + 'px'; // pole x=4 inside the 48px svg
            return [x, li.offsetTop + 2 + 44]; // flag top offset (2) + pole length (44)
        });

        const [x0, y0] = pts[0];
        const startY = Math.max(4, y0 - 58);
        let d = `M ${x0 - 9} ${startY} C ${x0 - 11} ${startY + (y0 - startY) * 0.5}, ${x0} ${y0 - (y0 - startY) * 0.3}, ${x0} ${y0}`;
        for (let i = 1; i < pts.length; i++) {
            const [x1, y1] = pts[i - 1];
            const [x2, y2] = pts[i];
            const dy = y2 - y1;
            const bulge = (i % 2 ? 1 : -1) * railW * 0.22;
            d += ` C ${Math.round(x1 + bulge)} ${Math.round(y1 + dy * 0.35)}, ${Math.round(x2 - bulge)} ${Math.round(y2 - dy * 0.35)}, ${x2} ${y2}`;
        }
        const [xl, yl] = pts[pts.length - 1];
        const endY = Math.min(H - 10, yl + 96);
        d += ` C ${xl - 14} ${Math.round(yl + (endY - yl) * 0.45)}, ${xl + 10} ${endY - 18}, ${xl + 3} ${endY}`;

        rail.innerHTML =
            `<svg width="${railW}" height="${H}" viewBox="0 0 ${railW} ${H}">` +
            `<defs><mask id="trail-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${railW}" height="${H}">` +
            `<path id="trail-mask-path" d="${d}" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round"/>` +
            `</mask></defs>` +
            `<circle cx="${x0 - 9}" cy="${startY}" r="4.2" fill="none" stroke="#B4552D" stroke-width="1.8"/>` +
            `<path d="${d}" fill="none" stroke="#26241E" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 10" opacity="0.8" mask="url(#trail-mask)"/>` +
            `<path d="M ${xl - 3} ${endY - 5} l 12 12 M ${xl + 9} ${endY - 5} l -12 12" stroke="#B4552D" stroke-width="2" stroke-linecap="round"/>` +
            `</svg>`;

        const mp = qs('#trail-mask-path', rail);
        trail.mask = mp;
        trail.len = mp.getTotalLength();
        if (motionOK()) {
            mp.style.strokeDasharray = String(trail.len);
            mp.style.strokeDashoffset = String(trail.len);
        }
        updateTrailProgress();
    }

    function updateTrailProgress() {
        if (!trail.mask) return;
        if (!motionOK()) {
            trail.mask.style.strokeDasharray = 'none';
            trail.mask.style.strokeDashoffset = '0';
            return;
        }
        const wrap = qs('#route-wrap');
        const r = wrap.getBoundingClientRect();
        if (r.height === 0) return;
        const p = Math.min(1, Math.max(0, (window.innerHeight * 0.82 - r.top) / r.height));
        trail.mask.style.strokeDashoffset = String(trail.len * (1 - p));
    }

    // ---------- specimens (projects) ----------
    function hydrateSpecimens(data) {
        if (!data || !Array.isArray(data.specimens) || data.specimens.length === 0) return;
        qs('#specimens-kicker').textContent = data.sectionKicker || '';
        qs('#specimens-title').textContent = data.sectionTitle || '';
        qs('#specimens-grid').innerHTML = data.specimens.map((p, i) => {
            const links = (p.links || []).map((l) =>
                `<a href="${esc(l.url)}"${extLink(l.url)}>${esc(l.label)} &#8599;</a>`
            ).join('');
            const tags = (p.tags && p.tags.length)
                ? `<ul class="spec-tags">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
            return `<article class="specimen reveal">` +
                `<div class="spec-head"><p class="spec-no">SPEC-${pad2(i + 1)}</p><div class="spec-links">${links}</div></div>` +
                `<h3 class="spec-name">${esc(p.name)}</h3>` +
                `<p class="spec-desc">${esc(p.description)}</p>` + tags + `</article>`;
        }).join('');
        showSection('#specimens');
    }

    // ---------- legend (skills) ----------
    const GLYPHS = {
        peak: '<svg viewBox="0 0 30 24" aria-hidden="true"><path d="M3 21 L13 4 L19.5 15 L23.5 9 L28 21 Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 9.5 L13 7.6 L15.4 10.6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
        forest: '<svg viewBox="0 0 30 24" aria-hidden="true"><path d="M9.5 4 L4.5 13 H14.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9.5 9 L3.5 19 H15.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><line x1="9.5" y1="19" x2="9.5" y2="22" stroke="currentColor" stroke-width="1.4"/><path d="M22.5 8 L18.5 15.5 H26.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><line x1="22.5" y1="15.5" x2="22.5" y2="18.5" stroke="currentColor" stroke-width="1.4"/></svg>',
        river: '<svg viewBox="0 0 30 24" aria-hidden="true"><path d="M2 8 C7 3.5, 11 12, 16 8 S 26 3.5, 28 8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2 16 C7 11.5, 11 20, 16 16 S 26 11.5, 28 16" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
        cairn: '<svg viewBox="0 0 30 24" aria-hidden="true"><ellipse cx="15" cy="19" rx="9.5" ry="3.2" fill="none" stroke="currentColor" stroke-width="1.4"/><ellipse cx="15" cy="13.2" rx="6.6" ry="2.7" fill="none" stroke="currentColor" stroke-width="1.4"/><ellipse cx="15" cy="8.2" rx="4" ry="2.1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
        compass: '<svg viewBox="0 0 30 24" aria-hidden="true"><circle cx="15" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M15 5.5 L17.4 12 L15 18.5 L12.6 12 Z" fill="currentColor"/></svg>',
        mark: '<svg viewBox="0 0 30 24" aria-hidden="true"><circle cx="15" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><line x1="15" y1="1.5" x2="15" y2="7" stroke="currentColor" stroke-width="1.4"/><line x1="15" y1="17" x2="15" y2="22.5" stroke="currentColor" stroke-width="1.4"/><line x1="4.5" y1="12" x2="10" y2="12" stroke="currentColor" stroke-width="1.4"/><line x1="20" y1="12" x2="25.5" y2="12" stroke="currentColor" stroke-width="1.4"/></svg>'
    };

    function hydrateLegend(data) {
        if (!data || !Array.isArray(data.groups)) return;
        const groups = data.groups.filter((g) => g && g.items && g.items.length);
        if (!groups.length) return;
        qs('#legend-kicker').textContent = data.sectionKicker || '';
        qs('#legend-title').textContent = data.sectionTitle || '';
        qs('#legend-groups').innerHTML = groups.map((g) =>
            `<div class="legend-group">` +
            `<span class="legend-glyph">${GLYPHS[g.symbol] || GLYPHS.mark}</span>` +
            `<h3 class="legend-name">${esc(g.name)}</h3>` +
            `<p class="legend-items">${g.items.map(esc).join('<span class="sep">&middot;</span>')}</p>` +
            `</div>`
        ).join('');
        showSection('#legend');
    }

    // ---------- base camps (education) ----------
    function hydrateCamps(data) {
        if (!data) return;
        const camps = data.camps || [];
        const certs = (data.certifications && data.certifications.items) || [];
        if (!camps.length && !certs.length) return;
        qs('#camps-kicker').textContent = data.sectionKicker || '';
        qs('#camps-title').textContent = data.sectionTitle || '';
        qs('#camps-grid').innerHTML = camps.map((c, i) => {
            const field = c.field ? `<p class="camp-field">${esc(c.field)}</p>` : '';
            const metaBits = [c.period, c.note].filter(Boolean)
                .map((m) => `<span>${esc(m)}</span>`).join('');
            const tent = '<svg class="camp-glyph" viewBox="0 0 24 15" aria-hidden="true">' +
                '<path d="M2 13.5 L12 1.8 L22 13.5 Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
                '<path d="M8.6 13.5 L12 7.4 L15.4 13.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
            return `<article class="camp reveal">` +
                `<div class="camp-head">${tent}<p class="camp-no">CAMP ${pad2(i + 1)}</p></div>` +
                `<h3 class="camp-inst">${esc(c.institution)}</h3>` +
                `<p class="camp-degree">${esc(c.degree)}</p>` + field +
                (metaBits ? `<p class="camp-meta">${metaBits}</p>` : '') +
                `</article>`;
        }).join('');
        if (certs.length) {
            qs('#certs-title').textContent = (data.certifications && data.certifications.title) || '';
            qs('#certs-list').innerHTML = certs.map((c) => `<li>${esc(c)}</li>`).join('');
            qs('#certs-block').hidden = false;
        }
        showSection('#camps');
    }

    // ---------- radio in (contact) ----------
    function hydrateContact(data) {
        if (!data || (!data.email && !(data.channels || []).length)) return;
        qs('#contact-kicker').textContent = data.sectionKicker || '';
        qs('#contact-title').textContent = data.sectionTitle || '';
        qs('#contact-pitch').textContent = data.pitch || '';
        qs('#contact-pitch').style.display = data.pitch ? '' : 'none';

        if (data.email) {
            qs('#freq-label').textContent = data.frequencyLabel || '';
            const emailEl = qs('#freq-email');
            emailEl.textContent = data.email;
            emailEl.setAttribute('href', `mailto:${data.email}`);
            qs('#freq-box').hidden = false;
        }

        const channels = (data.channels || []).filter((c) => c && c.value);
        qs('#contact-channels').innerHTML = channels.map((c, i) => {
            const value = c.url
                ? `<a href="${esc(c.url)}"${extLink(c.url)}>${esc(c.value)}</a>`
                : `<span class="channel-value">${esc(c.value)}</span>`;
            return `<li><span class="channel-no">CH ${pad2(i + 1)}</span>` +
                `<span class="channel-label">${esc(c.label)}</span>` +
                `<span class="leader"></span>${value}</li>`;
        }).join('');

        if (data.cta && data.cta.text) {
            qs('#contact-cta').innerHTML =
                `<a class="btn btn-primary" href="${esc(data.cta.href)}">${esc(data.cta.text)} <span class="btn-glyph" aria-hidden="true">&#8599;</span></a>`;
        }
        showSection('#contact');
    }

    // ---------- footer ----------
    function hydrateFooter(data) {
        if (!data) return;
        qs('#footer-signoff').textContent = data.signoff || '';
        qs('#footer-copyright').textContent = data.copyright || '';
        qs('#footer-links').innerHTML = (data.links || []).map((l) =>
            `<li><a href="${esc(l.url)}"${extLink(l.url)}>${esc(l.text)}</a></li>`
        ).join('');
        if (data.scale && data.scale.start) {
            const seg = 34, n = 4, w = n * seg;
            qs('#footer-scale').innerHTML =
                `<svg width="${w + 2}" height="36" viewBox="-1 0 ${w + 2} 36" aria-hidden="true">` +
                Array.from({ length: n }, (_, i) =>
                    `<rect x="${i * seg}" y="13" width="${seg}" height="7" fill="${i % 2 ? 'none' : '#26241E'}" stroke="#26241E" stroke-width="1.2"/>`
                ).join('') +
                `<text x="0" y="9" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#55503F">${esc(data.scale.start)}</text>` +
                `<text x="${w}" y="9" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#55503F">${esc(data.scale.end)}</text>` +
                `<text x="${w / 2}" y="32" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="7.5" letter-spacing="1" fill="#55503F">${esc(data.scale.label || '')}</text>` +
                `</svg>`;
        }
        qs('#site-footer').hidden = false;
    }

    // Drop nav links whose target section stayed hidden (empty data).
    function pruneNav() {
        qsa('#nav-menu a').forEach((a) => {
            const href = a.getAttribute('href') || '';
            if (!href.startsWith('#')) return;
            const target = qs(href);
            if (!target || target.hidden) a.parentElement.remove();
        });
    }

    // ---------- contour field background ----------
    function ringPath(cx, cy, r, harm) {
        const N = 64;
        const pts = [];
        for (let i = 0; i < N; i++) {
            const th = (i / N) * Math.PI * 2;
            let rr = r;
            for (const h of harm) rr += r * h.amp * Math.sin(h.k * th + h.ph);
            pts.push([cx + rr * Math.cos(th), cy + rr * Math.sin(th)]);
        }
        const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let m = mid(pts[N - 1], pts[0]);
        let d = `M ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
        for (let i = 0; i < N; i++) {
            const p = pts[i];
            const m2 = mid(p, pts[(i + 1) % N]);
            d += ` Q ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m2[0].toFixed(1)} ${m2[1].toFixed(1)}`;
        }
        return d + ' Z';
    }

    function contourField(rand, cx, cy, rings, base, gap) {
        const harm = [
            { k: 2, amp: 0.05 + rand() * 0.05, ph: rand() * 6.283 },
            { k: 3, amp: 0.035 + rand() * 0.04, ph: rand() * 6.283 },
            { k: 5, amp: 0.015 + rand() * 0.02, ph: rand() * 6.283 },
            { k: 7, amp: 0.007 + rand() * 0.01, ph: rand() * 6.283 }
        ];
        let out = '';
        for (let i = 0; i < rings; i++) {
            const r = base + i * gap * (1 + i * 0.035);
            const h2 = harm.map((h) => ({
                k: h.k,
                amp: h.amp * (1 + i * 0.02),
                ph: h.ph + (rand() - 0.5) * 0.07
            }));
            const index = i % 4 === 0;
            out += `<path d="${ringPath(cx, cy, r, h2)}" fill="none" stroke="#DDD3BE" stroke-width="${index ? 1.7 : 1}" opacity="${index ? 0.95 : 0.68}"/>`;
        }
        return out;
    }

    const elevLabel = (x, y, txt) =>
        `<text x="${Math.round(x)}" y="${Math.round(y)}" font-family="IBM Plex Mono, monospace" font-size="9.5" letter-spacing="1.5" fill="#C2B492" stroke="#EFE9DC" stroke-width="5" paint-order="stroke" text-anchor="middle">${txt}</text>`;

    function docY(el) {
        return el.getBoundingClientRect().top + window.scrollY;
    }

    function drawContours() {
        const bg = qs('#topo-bg');
        if (!bg) return;
        const W = document.documentElement.clientWidth;
        const H = Math.max(document.body.scrollHeight, window.innerHeight);
        const rand = mulberry32(SEED);
        const sc = Math.max(0.55, Math.min(1, W / 1100));
        let inner = '';

        // Dense survey field behind the hero (bleeds off the right edge).
        const hx = W * 0.88, hy = 300;
        inner += contourField(rand, hx, hy, 11, 46 * sc, 38 * sc);
        inner += elevLabel(hx - 176 * sc, hy + 24, '0420');
        inner += elevLabel(hx - 320 * sc, hy - 88 * sc, '0380');
        // Faint companion field, top-left.
        inner += contourField(rand, W * 0.015, 140, 5, 36 * sc, 46 * sc);

        // Sparse fields pinned to the lower sections.
        const spots = [
            ['#specimens', 0.012, 240, 6, 44, 58],
            ['#camps', 0.985, 190, 5, 40, 54],
            ['#contact', 0.94, 320, 4, 36, 62]
        ];
        for (const [sel, fx, dy, rings, base, gap] of spots) {
            const s = qs(sel);
            if (s && !s.hidden) inner += contourField(rand, W * fx, docY(s) + dy, rings, base * sc, gap * sc);
        }

        bg.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
    }

    // ---------- motion & interactions ----------
    function initReveals() {
        const els = qsa('.reveal');
        // Scroll-driven CSS animations own .reveal where supported —
        // skip the IO path entirely (Firefox et al. keep the fallback).
        if (typeof CSS !== 'undefined' && CSS.supports &&
            CSS.supports('animation-timeline: view()') && motionOK()) {
            return;
        }
        if (!('IntersectionObserver' in window) || !motionOK()) {
            els.forEach((el) => el.classList.add('in-view'));
            return;
        }
        const io = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) { e.target.classList.add('in-view'); io.unobserve(e.target); }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
        els.forEach((el) => io.observe(el));
    }

    function initWaypointObserver() {
        const items = qsa('.waypoint');
        if (!items.length) return;
        if (!('IntersectionObserver' in window) || !motionOK()) {
            items.forEach((el) => el.classList.add('planted'));
            return;
        }
        const io = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) { e.target.classList.add('planted'); io.unobserve(e.target); }
            });
        }, { threshold: 0.18, rootMargin: '0px 0px -8% 0px' });
        items.forEach((el) => io.observe(el));
    }

    function initNavInteractions() {
        const toggle = qs('#nav-toggle');
        const menu = qs('#nav-menu');
        toggle.addEventListener('click', () => {
            const open = menu.classList.toggle('is-open');
            toggle.setAttribute('aria-expanded', String(open));
        });
        menu.addEventListener('click', (e) => {
            if (e.target.closest('a')) {
                menu.classList.remove('is-open');
                toggle.setAttribute('aria-expanded', 'false');
            }
        });
        onNavScroll();
    }

    function onNavScroll() {
        qs('#navbar').classList.toggle('is-scrolled', window.scrollY > 12);
    }
})();
