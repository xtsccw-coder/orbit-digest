(() => {
  'use strict';

  const STORAGE_THEME = 'orbit_digest_theme_v1';
  const STORAGE_FONT = 'orbit_digest_font_v1';
  const STORAGE_BOOKMARKS = 'orbit_digest_bookmarks_v1';

  const state = {
    data: null,
    route: { view: 'home', id: '' },
    workshopCat: '全部',
    specialTag: '全部',
    searchScope: 'all',
    bookmarks: [],
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url) {
    const s = String(url ?? '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function renderInlineMd(text) {
    let html = escapeHtml(text || '');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    return html;
  }

  function evidenceBadgeClass(status) {
    const s = String(status || '');
    if (s.includes('多源') || s.includes('原始')) return 'badge-emerald';
    if (s.includes('争议')) return 'badge-crimson';
    if (s.includes('单一')) return 'badge-amber';
    return 'badge-neutral';
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  async function copyShareUrl(hashPath, label) {
    const base = window.location.href.split('#')[0];
    const url = `${base}#${hashPath}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`已复制「${label}」直达链接`);
    } catch {
      showToast('复制失败，请直接从地址栏复制链接');
    }
  }

  /* ==================== 主题、字号、收藏持久化 ==================== */
  function loadPreferences() {
    const savedTheme = localStorage.getItem(STORAGE_THEME);
    const theme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(theme, false);

    const savedFont = localStorage.getItem(STORAGE_FONT) || 'md';
    applyFont(savedFont, false);

    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_BOOKMARKS) || '[]');
      state.bookmarks = Array.isArray(raw) ? raw : [];
    } catch {
      state.bookmarks = [];
    }
    updateBookmarkBadge();
  }

  function applyTheme(theme, persist = true) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    const icon = $('#themeIcon');
    if (icon) icon.textContent = next === 'dark' ? '☀️' : '🌙';
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#0f1217' : '#f7f4ee');
    if (persist) localStorage.setItem(STORAGE_THEME, next);
  }

  function applyFont(size, persist = true) {
    const next = ['md', 'lg', 'xl'].includes(size) ? size : 'md';
    document.documentElement.setAttribute('data-font', next);
    $$('.font-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.fontSize === next);
    });
    if (persist) localStorage.setItem(STORAGE_FONT, next);
  }

  function isBookmarked(key) {
    return state.bookmarks.some(b => b.key === key);
  }

  function toggleBookmark(item) {
    const idx = state.bookmarks.findIndex(b => b.key === item.key);
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      showToast('已移出收藏夹');
    } else {
      state.bookmarks.unshift({ ...item, savedAt: new Date().toISOString() });
      showToast('已加入稍后阅读收藏夹');
    }
    localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify(state.bookmarks));
    updateBookmarkBadge();
    return idx < 0;
  }

  function updateBookmarkBadge() {
    const badge = $('#bookmarkCountBadge');
    if (!badge) return;
    if (state.bookmarks.length > 0) {
      badge.textContent = String(state.bookmarks.length);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  /* ==================== 数据加载 ==================== */
  async function loadData() {
    // 线上优先拉最新 JSON（避免缓存），离线双击时无缝回退 window.__ORBIT_DIGEST_DATA__
    if (window.location.protocol.startsWith('http')) {
      try {
        const res = await fetch(`./data/digest.json?v=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          return await res.json();
        }
      } catch {
        // fallback below
      }
    }
    if (window.__ORBIT_DIGEST_DATA__) {
      return window.__ORBIT_DIGEST_DATA__;
    }
    throw new Error('未能加载站点数据包');
  }

  /* ==================== 路由解析 ==================== */
  function parseHash() {
    const raw = (window.location.hash || '#home').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    const view = ['home', 'radar', 'special', 'workshop'].includes(parts[0]) ? parts[0] : 'home';
    const id = decodeURIComponent(parts.slice(1).join('/') || '');
    return { view, id };
  }

  function navigate(hashPath) {
    window.location.hash = `#${hashPath}`;
  }

  function updateHeaderNav() {
    const d = state.data;
    if (!d) return;
    $('#siteTitle').textContent = d.site?.title || '极轨速览';
    $('#siteEn').textContent = d.site?.en || 'ORBIT DIGEST';
    $('#siteTagline').textContent = d.site?.tagline || '';
    $('#navCountRadar').textContent = String(d.counts?.radar_editions || 0);
    $('#navCountSpecial').textContent = String(d.counts?.specials || 0);
    $('#navCountWorkshop').textContent = String(d.counts?.workshop || 0);
    $('#headerMeta').textContent = `最新期 ${d.latest_date || '—'} · 更新于 ${d.built_display || ''}`;
    $('#footerMeta').textContent = `更新于 ${d.built_display || '—'} · 共 ${d.counts?.radar_editions || 0} 期早报 / ${d.counts?.specials || 0} 篇专题 / ${d.counts?.workshop || 0} 篇热读`;

    $$('.channel-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === state.route.view);
    });
  }

  /* ==================== 公共卡片与片段渲染 ==================== */
  function renderSourcesRow(sources) {
    if (!Array.isArray(sources) || !sources.length) return '';
    const links = sources
      .map(s => {
        const href = safeHref(s.url);
        if (!href) return '';
        return `<a class="source-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(s.label || href)}</a>`;
      })
      .filter(Boolean)
      .join('');
    if (!links) return '';
    return `<div class="sources-row"><span class="sources-label">原始出处</span>${links}</div>`;
  }

  function renderWorkshopCard(article) {
    const coverHtml = article.cover
      ? `<img src="${escapeHtml(article.cover)}" alt="${escapeHtml(article.title)}" loading="lazy" />`
      : `<div class="card-cover-placeholder">${escapeHtml(article.title)}</div>`;
    return `
      <article class="article-card" data-open-workshop="${escapeHtml(article.id)}">
        <div class="card-cover-wrap">
          ${coverHtml}
          <span class="card-cover-tag">${escapeHtml(article.category)}</span>
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(article.title)}</h3>
          <p class="card-lead">${escapeHtml(article.lead)}</p>
          <div class="card-foot">
            <span>${escapeHtml(article.date)}</span>
            <span>约 ${article.read_minutes || 2} 分钟${article.image_count > 1 ? ` · ${article.image_count} 图` : ''}</span>
          </div>
        </div>
      </article>
    `;
  }

  /* ==================== 视图 1：今日精选首页 ==================== */
  function renderHome() {
    const d = state.data;
    const latestEd = (d.radar_editions || [])[0];
    const latestSp = (d.specials || [])[0];
    const workshop = d.workshop || [];
    const featuredMini = workshop.slice(0, 2);
    const gridItems = workshop.slice(0, 9);

    document.title = `${d.site?.title || '极轨速览'} · 今日精选`;

    const radarHero = latestEd ? `
      <section class="hero-card">
        <div>
          <div class="hero-kicker">
            <span class="badge badge-crimson">全球早报 · 最新一期</span>
            <span class="badge badge-neutral">${escapeHtml(latestEd.date_display)}</span>
          </div>
          <h1 class="hero-edition-title">${escapeHtml(latestEd.title)}</h1>
          <p class="hero-edition-sub">
            共收录 ${latestEd.stats?.total_items || 0} 条多源核验事件
            ${latestEd.stats?.languages ? ` · 原始语种 ${escapeHtml(latestEd.stats.languages)}` : ''}
            ${latestEd.stats?.non_ai_pct != null ? ` · 非 AI 占比 ${latestEd.stats.non_ai_pct}%` : ''}
          </p>
          <ul class="headline-list">
            ${(latestEd.A || []).slice(0, 4).map((item, idx) => `
              <li class="headline-item" data-open-radar="${escapeHtml(latestEd.slug)}">
                <span class="headline-num">0${idx + 1}</span>
                <div class="headline-body">
                  <div class="headline-title">${escapeHtml(item.title)}</div>
                  <div class="headline-meta">
                    ${item.region ? `<span>${escapeHtml(item.region)}</span>` : ''}
                    ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
                  </div>
                </div>
              </li>
            `).join('')}
          </ul>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <a class="btn btn-primary" href="#radar/${encodeURIComponent(latestEd.slug)}">阅读完整早报 →</a>
          <a class="btn" href="#radar">浏览全部 ${d.radar_editions.length} 期</a>
        </div>
      </section>
    ` : '<section class="hero-card"><div class="empty-hint">暂无全球早报</div></section>';

    const specialCard = latestSp ? `
      <section class="special-spotlight">
        <div class="hero-kicker">
          <span class="badge badge-accent">${escapeHtml(latestSp.module_name)} · 专题深读</span>
          <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(latestSp.date)}</span>
        </div>
        <h3>${escapeHtml(latestSp.title)}</h3>
        <p>${escapeHtml(latestSp.executive_summary || latestSp.focus_summary)}</p>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span style="font-size:12.5px;color:var(--text-muted);">${(latestSp.highlights || []).length} 条深度拆解 · 附一手官方出处</span>
          <a class="btn btn-sm btn-primary" href="#special/${encodeURIComponent(latestSp.id)}">查看专题 →</a>
        </div>
      </section>
    ` : '';

    const miniCards = featuredMini.map(item => `
      <article class="feature-mini-card" data-open-workshop="${escapeHtml(item.id)}">
        ${item.cover
          ? `<img class="feature-mini-thumb" src="${escapeHtml(item.cover)}" alt="${escapeHtml(item.title)}" loading="lazy" />`
          : `<div class="feature-mini-thumb card-cover-placeholder" style="font-size:13px;">${escapeHtml(item.category)}</div>`}
        <div class="feature-mini-body">
          <div>
            <span class="badge badge-amber" style="margin-bottom:6px;">${escapeHtml(item.category)}</span>
            <h3 class="feature-mini-title">${escapeHtml(item.title)}</h3>
          </div>
          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(item.date)} · 约 ${item.read_minutes} 分钟</div>
        </div>
      </article>
    `).join('');

    const editionsStrip = (d.radar_editions || []).slice(0, 6).map(ed => `
      <div class="edition-mini-card" data-open-radar="${escapeHtml(ed.slug)}">
        <div class="edition-mini-date">
          <span>${escapeHtml(ed.date)}</span>
          <span class="badge badge-neutral">${ed.stats?.total_items || 0} 条</span>
        </div>
        <div class="edition-mini-lead">${escapeHtml((ed.lead_titles || [])[0] || ed.title)}</div>
      </div>
    `).join('');

    return `
      <div class="home-hero-grid">
        ${radarHero}
        <div class="hero-right-col">
          ${specialCard}
          ${miniCards}
        </div>
      </div>

      <div class="section-bar">
        <h2>工坊热读 · 精选图文</h2>
        <a class="section-bar-sub" href="#workshop">查看全部 ${workshop.length} 篇 →</a>
      </div>
      <div class="cards-grid">
        ${gridItems.map(renderWorkshopCard).join('')}
      </div>

      <div class="section-bar">
        <h2>往期全球早报</h2>
        <span class="section-bar-sub">按日期直达往期全球要闻与 AI 雷达</span>
      </div>
      <div class="editions-strip">
        ${editionsStrip}
      </div>
    `;
  }

  /* ==================== 视图 2：全球早报 ==================== */
  function renderRadar(targetSlug) {
    const editions = state.data.radar_editions || [];
    if (!editions.length) return '<div class="empty-hint">暂无全球早报期号</div>';

    const ed = editions.find(e => e.slug === targetSlug || e.id === targetSlug) || editions[0];
    document.title = `${ed.title} · ${state.data.site?.title || '极轨速览'}`;
    const bmKey = `radar:${ed.slug}`;
    const bookmarked = isBookmarked(bmKey);

    const pills = editions.map(e => `
      <button type="button" class="chip ${e.slug === ed.slug ? 'active' : ''}" data-open-radar="${escapeHtml(e.slug)}">
        ${escapeHtml(e.date)}
      </button>
    `).join('');

    const trackingHtml = (ed.tracking || []).length ? `
      <section class="radar-section" id="sec-tracking">
        <h2 class="radar-section-title">🔄 既有事件追踪与更正 <span class="badge badge-neutral">${ed.tracking.length}</span></h2>
        <div class="event-list">
          ${ed.tracking.map(t => `
            <article class="event-card">
              <div class="event-badges">
                ${t.region ? `<span class="badge badge-neutral">${escapeHtml(t.region)}</span>` : ''}
                ${t.evidence ? `<span class="badge ${evidenceBadgeClass(t.evidence)}">${escapeHtml(t.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(t.title)}</h3>
              <ul class="event-updates" style="margin-top:12px;">
                ${(t.updates || []).map(u => `<li>${renderInlineMd(u)}</li>`).join('')}
              </ul>
              ${renderSourcesRow(t.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    const secAHtml = (ed.A || []).length ? `
      <section class="radar-section" id="sec-a">
        <h2 class="radar-section-title">🌍 A. 今日最值得知道的重点 <span class="badge badge-crimson">${ed.A.length}</span></h2>
        <div class="event-list">
          ${ed.A.map(item => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-crimson">重点 ${escapeHtml(item.index)}</span>
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.date ? `<span class="badge badge-neutral">${escapeHtml(item.date)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <p class="event-text" style="margin-top:12px;">${renderInlineMd(item.core_facts)}</p>
              ${item.judgement ? `<div class="event-judgement"><strong>一句话价值判断：</strong>${renderInlineMd(item.judgement)}</div>` : ''}
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    const secBHtml = (ed.B || []).length ? `
      <section class="radar-section" id="sec-b">
        <h2 class="radar-section-title">🧭 B. 世界边角料 <span class="badge badge-amber">${ed.B.length}</span></h2>
        <div class="b-grid">
          ${ed.B.map(item => `
            <article class="event-card">
              <div class="event-badges">
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.date ? `<span class="badge badge-neutral">${escapeHtml(item.date)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title" style="font-size:16.5px;">${escapeHtml(item.title)}</h3>
              <p class="event-text" style="margin-top:10px;font-size:14.5px;">${renderInlineMd(item.summary)}</p>
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    const secCHtml = (ed.C || []).length ? `
      <section class="radar-section" id="sec-c">
        <h2 class="radar-section-title">⚡ C. AI 与科技雷达 <span class="badge badge-accent">${ed.C.length}</span></h2>
        <div class="event-list">
          ${ed.C.map(item => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-accent">科技 ${escapeHtml(item.index)}</span>
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
                ${item.heat ? `<span class="badge badge-amber">${escapeHtml(item.heat)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <div class="detail-kv-grid" style="margin-top:12px;">
                ${item.whats_new ? `<div class="detail-kv"><span class="detail-kv-label">新在哪里</span>${renderInlineMd(item.whats_new)}</div>` : ''}
                ${item.impact ? `<div class="detail-kv"><span class="detail-kv-label">潜在影响</span>${renderInlineMd(item.impact)}</div>` : ''}
                ${item.limits ? `<div class="detail-kv"><span class="detail-kv-label">局限与核查深度</span>${renderInlineMd(item.limits)}</div>` : ''}
              </div>
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    const secDHtml = (ed.D || []).length ? `
      <section class="radar-section" id="sec-d">
        <h2 class="radar-section-title">🔎 D. 深度观察与背景 <span class="badge badge-violet">${ed.D.length}</span></h2>
        <div class="event-list">
          ${ed.D.map(item => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-violet">深读 ${escapeHtml(item.index)}</span>
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <div class="detail-kv-grid" style="margin-top:12px;">
                ${item.background ? `<div class="detail-kv"><span class="detail-kv-label">背景脉络</span>${renderInlineMd(item.background)}</div>` : ''}
                ${item.known_facts ? `<div class="detail-kv"><span class="detail-kv-label">已核实事实</span>${renderInlineMd(item.known_facts)}</div>` : ''}
                ${item.disputes ? `<div class="detail-kv"><span class="detail-kv-label">争议与不确定性</span>${renderInlineMd(item.disputes)}</div>` : ''}
                ${item.watch_next ? `<div class="detail-kv"><span class="detail-kv-label">后续看点</span>${renderInlineMd(item.watch_next)}</div>` : ''}
              </div>
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    return `
      <div class="edition-toolbar">
        <div class="edition-pills" role="navigation" aria-label="选择期号">${pills}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-radar="${escapeHtml(ed.slug)}">
            ${bookmarked ? '★ 已收藏本期' : '☆ 收藏本期'}
          </button>
          <button type="button" class="btn btn-sm" data-copy-link="radar/${escapeHtml(ed.slug)}" data-copy-label="${escapeHtml(ed.title)}">
            🔗 复制链接
          </button>
        </div>
      </div>

      <header class="broadsheet-header">
        <div class="hero-kicker" style="margin-bottom:4px;">
          <span class="badge badge-crimson">全球信息雷达 · 每日早报</span>
          <span style="font-size:13px;color:var(--text-muted);">${escapeHtml(ed.subtitle)}</span>
        </div>
        <h1>${escapeHtml(ed.title)}</h1>
        <div class="broadsheet-meta">
          <span><strong>${ed.stats?.total_items || 0}</strong> 条精选事件</span>
          ${ed.stats?.non_ai_pct != null ? `<span>非 AI 占比 <strong>${ed.stats.non_ai_pct}%</strong></span>` : ''}
          ${ed.stats?.languages ? `<span>原始来源语种 <strong>${escapeHtml(ed.stats.languages)}</strong></span>` : ''}
          ${(ed.stats?.top_regions || []).length ? `<span>覆盖：${escapeHtml(ed.stats.top_regions.join(' / '))}</span>` : ''}
        </div>
        <div class="anchor-nav">
          ${(ed.tracking || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-tracking">追踪更正</a>' : ''}
          ${(ed.A || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-a">A. 今日重点</a>' : ''}
          ${(ed.B || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-b">B. 世界边角料</a>' : ''}
          ${(ed.C || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-c">C. AI 与科技</a>' : ''}
          ${(ed.D || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-d">D. 深度观察</a>' : ''}
        </div>
      </header>

      ${trackingHtml}
      ${secAHtml}
      ${secBHtml}
      ${secCHtml}
      ${secDHtml}
    `;
  }

  /* ==================== 视图 3：前沿专题 ==================== */
  function renderSpecial(targetId) {
    const specials = state.data.specials || [];
    if (!specials.length) return '<div class="empty-hint">暂无前沿专题报告</div>';

    const rep = specials.find(s => s.id === targetId) || specials[0];
    document.title = `${rep.title} · ${state.data.site?.title || '极轨速览'}`;
    const bmKey = `special:${rep.id}`;
    const bookmarked = isBookmarked(bmKey);

    const allTags = ['全部', ...(rep.tags || [])];
    if (!allTags.includes(state.specialTag)) state.specialTag = '全部';
    const filtered = state.specialTag === '全部'
      ? (rep.highlights || [])
      : (rep.highlights || []).filter(h => h.tag === state.specialTag);

    return `
      ${specials.length > 1 ? `
        <div class="edition-toolbar">
          <div class="edition-pills">
            ${specials.map(s => `
              <button type="button" class="chip ${s.id === rep.id ? 'active' : ''}" data-open-special="${escapeHtml(s.id)}">
                ${escapeHtml(s.date)} · ${escapeHtml(s.module_name)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <section class="special-summary-box">
        <div class="hero-kicker">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge badge-accent">${escapeHtml(rep.module_name)}</span>
            <span class="badge badge-neutral">${escapeHtml(rep.date)}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-special="${escapeHtml(rep.id)}">
              ${bookmarked ? '★ 已收藏' : '☆ 收藏专题'}
            </button>
            <button type="button" class="btn btn-sm" data-copy-link="special/${escapeHtml(rep.id)}" data-copy-label="${escapeHtml(rep.title)}">
              🔗 复制链接
            </button>
          </div>
        </div>
        <h1>${escapeHtml(rep.title)}</h1>
        ${rep.focus_summary ? `<p style="margin:0;color:var(--text-secondary);font-size:14.5px;">${escapeHtml(rep.focus_summary)}</p>` : ''}
        ${rep.executive_summary ? `<div class="special-exec"><strong>核心导读：</strong>${escapeHtml(rep.executive_summary)}</div>` : ''}
      </section>

      <div class="filter-bar">
        <div class="filter-chips">
          ${allTags.map(tag => `
            <button type="button" class="chip ${state.specialTag === tag ? 'active' : ''}" data-special-tag="${escapeHtml(tag)}">
              ${escapeHtml(tag)}
            </button>
          `).join('')}
        </div>
        <span style="font-size:13px;color:var(--text-muted);">共 ${filtered.length} 条重点拆解</span>
      </div>

      <div class="event-list">
        ${filtered.map(h => `
          <article class="event-card">
            <div class="event-badges">
              <span class="badge badge-accent">${escapeHtml(h.tag)}</span>
              ${h.entity ? `<span class="badge badge-neutral">${escapeHtml(h.entity)}</span>` : ''}
              ${h.stage ? `<span class="badge badge-emerald">${escapeHtml(h.stage)}</span>` : ''}
              ${h.published_date ? `<span class="badge badge-neutral">${escapeHtml(h.published_date)}</span>` : ''}
              ${h.reading_depth ? `<span class="badge badge-amber">${escapeHtml(h.reading_depth)}</span>` : ''}
            </div>
            <h3 class="event-card-title">${escapeHtml(h.title)}</h3>
            <p class="event-text" style="margin-top:12px;">${renderInlineMd(h.summary)}</p>
            ${h.significance ? `<div class="event-judgement"><strong>关键意义：</strong>${renderInlineMd(h.significance)}</div>` : ''}
            ${renderSourcesRow(h.sources)}
          </article>
        `).join('')}
      </div>

      ${(rep.watchlist || []).length ? `
        <section class="watchlist-box">
          <h3>👀 后续持续关注清单</h3>
          <ul>
            ${rep.watchlist.map(w => `<li>${renderInlineMd(w)}</li>`).join('')}
          </ul>
          ${rep.notes ? `<p style="margin:14px 0 0;font-size:13px;color:var(--text-muted);">${escapeHtml(rep.notes)}</p>` : ''}
        </section>
      ` : ''}
    `;
  }

  /* ==================== 视图 4：工坊热读列表 & 沉浸阅读 ==================== */
  function renderWorkshopList() {
    const list = state.data.workshop || [];
    document.title = `工坊热读 · ${state.data.site?.title || '极轨速览'}`;
    if (!list.length) return '<div class="empty-hint">暂无工坊热读文章</div>';

    const cats = ['全部', ...Array.from(new Set(list.map(x => x.category)))];
    if (!cats.includes(state.workshopCat)) state.workshopCat = '全部';
    const filtered = state.workshopCat === '全部' ? list : list.filter(x => x.category === state.workshopCat);

    return `
      <div class="section-bar" style="margin-top:0;">
        <h2>工坊热读 · 图文深挖精选</h2>
        <span class="section-bar-sub">核验信源 · 沉浸排版 · 共 ${filtered.length} 篇</span>
      </div>
      <div class="filter-bar">
        <div class="filter-chips">
          ${cats.map(cat => `
            <button type="button" class="chip ${state.workshopCat === cat ? 'active' : ''}" data-workshop-cat="${escapeHtml(cat)}">
              ${escapeHtml(cat)}
            </button>
          `).join('')}
        </div>
      </div>
      <div class="cards-grid">
        ${filtered.map(renderWorkshopCard).join('')}
      </div>
    `;
  }

  function renderWorkshopArticle(articleId) {
    const list = state.data.workshop || [];
    const idx = list.findIndex(x => x.id === articleId);
    if (idx < 0) return renderWorkshopList();

    const art = list[idx];
    const prevArt = idx > 0 ? list[idx - 1] : null;
    const nextArt = idx < list.length - 1 ? list[idx + 1] : null;
    const bmKey = `workshop:${art.id}`;
    const bookmarked = isBookmarked(bmKey);
    document.title = `${art.title} · ${state.data.site?.title || '极轨速览'}`;

    return `
      <article class="article-reader">
        <div class="reader-topbar">
          <a class="btn btn-sm" href="#workshop">← 返回工坊热读</a>
          <div class="reader-actions">
            <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-workshop="${escapeHtml(art.id)}">
              ${bookmarked ? '★ 已收藏' : '☆ 收藏本文'}
            </button>
            <button type="button" class="btn btn-sm" data-copy-link="workshop/${escapeHtml(art.id)}" data-copy-label="${escapeHtml(art.title)}">
              🔗 复制链接
            </button>
          </div>
        </div>

        <span class="badge badge-amber">${escapeHtml(art.category)}</span>
        <h1 class="reader-title">${escapeHtml(art.title)}</h1>
        <div class="reader-meta">
          <span>发布于 ${escapeHtml(art.date)}</span>
          <span>·</span>
          <span>约 ${art.read_minutes || 2} 分钟阅读</span>
          <span>·</span>
          <span>${art.word_count || 0} 字</span>
        </div>

        ${art.lead ? `<blockquote class="reader-lead">${escapeHtml(art.lead)}</blockquote>` : ''}

        ${art.cover ? `
          <figure class="reader-cover" data-zoom-src="${escapeHtml(art.cover)}" data-zoom-cap="${escapeHtml(art.title)}">
            <img src="${escapeHtml(art.cover)}" alt="${escapeHtml(art.title)}" />
          </figure>
        ` : ''}

        ${(art.sections || []).map(sec => `
          <section class="reader-section">
            ${sec.heading ? `<h2>${escapeHtml(sec.heading)}</h2>` : ''}
            ${(sec.paragraphs || []).map(p => `<p>${renderInlineMd(p)}</p>`).join('')}
            ${sec.callout ? `<div class="reader-callout">${renderInlineMd(sec.callout)}</div>` : ''}
            ${(sec.images || []).map(im => `
              <figure class="reader-figure" data-zoom-src="${escapeHtml(im.src)}" data-zoom-cap="${escapeHtml(im.caption || im.alt || '')}">
                <img src="${escapeHtml(im.src)}" alt="${escapeHtml(im.alt || art.title)}" loading="lazy" />
                ${im.caption ? `<figcaption>${escapeHtml(im.caption)}</figcaption>` : ''}
              </figure>
            `).join('')}
          </section>
        `).join('')}

        ${(art.sources || []).length ? `
          <section class="reader-sources">
            <h3>参考信源与一手出处</h3>
            <ul>
              ${art.sources.map(s => {
                const href = safeHref(s.url);
                return href ? `<li><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.label || href)} ↗</a></li>` : '';
              }).join('')}
            </ul>
          </section>
        ` : ''}

        <nav class="reader-pager" aria-label="上下篇切换">
          ${prevArt ? `
            <div class="pager-card" data-open-workshop="${escapeHtml(prevArt.id)}">
              <span class="pager-dir">← 上一篇</span>
              <span class="pager-title">${escapeHtml(prevArt.title)}</span>
            </div>
          ` : '<div></div>'}
          ${nextArt ? `
            <div class="pager-card" data-open-workshop="${escapeHtml(nextArt.id)}" style="text-align:right;">
              <span class="pager-dir">下一篇 →</span>
              <span class="pager-title">${escapeHtml(nextArt.title)}</span>
            </div>
          ` : '<div></div>'}
        </nav>
      </article>
    `;
  }

  /* ==================== 主渲染与事件委托 ==================== */
  function renderApp() {
    if (!state.data) return;
    state.route = parseHash();
    updateHeaderNav();

    const mount = $('#appMain');
    if (state.route.view === 'home') {
      mount.innerHTML = renderHome();
    } else if (state.route.view === 'radar') {
      mount.innerHTML = renderRadar(state.route.id);
    } else if (state.route.view === 'special') {
      mount.innerHTML = renderSpecial(state.route.id);
    } else if (state.route.view === 'workshop') {
      mount.innerHTML = state.route.id ? renderWorkshopArticle(state.route.id) : renderWorkshopList();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    updateReadingProgress();
  }

  /* ==================== 全局站内搜索 ==================== */
  function buildSearchCorpus() {
    const d = state.data;
    if (!d) return [];
    const items = [];

    (d.radar_editions || []).forEach(ed => {
      const pushEvt = (secLabel, ev, text) => {
        items.push({
          scope: 'radar',
          badge: `早报 ${ed.date} · ${secLabel}`,
          title: ev.title,
          text: `${ev.title} ${text || ''} ${ev.region || ''}`,
          snippet: text || '',
          hash: `radar/${ed.slug}`,
        });
      };
      (ed.tracking || []).forEach(ev => pushEvt('追踪', ev, (ev.updates || []).join(' ')));
      (ed.A || []).forEach(ev => pushEvt('重点', ev, `${ev.core_facts || ''} ${ev.judgement || ''}`));
      (ed.B || []).forEach(ev => pushEvt('边角料', ev, ev.summary || ''));
      (ed.C || []).forEach(ev => pushEvt('AI科技', ev, `${ev.whats_new || ''} ${ev.impact || ''}`));
      (ed.D || []).forEach(ev => pushEvt('深读', ev, `${ev.background || ''} ${ev.known_facts || ''}`));
    });

    (d.specials || []).forEach(sp => {
      (sp.highlights || []).forEach(h => {
        items.push({
          scope: 'special',
          badge: `专题 · ${sp.module_name}`,
          title: h.title,
          text: `${h.title} ${h.entity || ''} ${h.summary || ''} ${h.significance || ''}`,
          snippet: h.summary || h.significance || '',
          hash: `special/${sp.id}`,
        });
      });
    });

    (d.workshop || []).forEach(w => {
      const bodyTxt = (w.sections || []).map(s => `${s.heading || ''} ${(s.paragraphs || []).join(' ')}`).join(' ');
      items.push({
        scope: 'workshop',
        badge: `工坊 · ${w.category}`,
        title: w.title,
        text: `${w.title} ${w.lead || ''} ${bodyTxt}`,
        snippet: w.lead || bodyTxt.slice(0, 120),
        hash: `workshop/${w.id}`,
      });
    });
    return items;
  }

  let searchCorpus = null;
  function highlightText(str, q) {
    const safe = escapeHtml(str);
    if (!q) return safe;
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${esc})`, 'gi'), '<mark>$1</mark>');
  }

  function runSearch() {
    const q = ($('#searchInput')?.value || '').trim();
    const box = $('#searchResults');
    if (!box) return;
    if (!q) {
      box.innerHTML = '<div class="empty-hint">输入关键词即可跨早报、专题与工坊热读即时检索</div>';
      return;
    }
    if (!searchCorpus) searchCorpus = buildSearchCorpus();
    const ql = q.toLowerCase();
    const hits = searchCorpus
      .filter(it => (state.searchScope === 'all' || it.scope === state.searchScope) && it.text.toLowerCase().includes(ql))
      .slice(0, 30);

    if (!hits.length) {
      box.innerHTML = `<div class="empty-hint">没有找到包含「${escapeHtml(q)}」的内容</div>`;
      return;
    }
    box.innerHTML = hits.map(h => `
      <div class="search-item" data-search-go="${escapeHtml(h.hash)}">
        <div class="search-item-head">
          <span class="badge badge-neutral">${escapeHtml(h.badge)}</span>
        </div>
        <div class="search-item-title">${highlightText(h.title, q)}</div>
        <div class="search-item-snippet">${highlightText(h.snippet.slice(0, 160), q)}</div>
      </div>
    `).join('');
  }

  function openSearchModal() {
    $('#searchModal')?.classList.remove('hidden');
    setTimeout(() => $('#searchInput')?.focus(), 20);
  }
  function closeSearchModal() {
    $('#searchModal')?.classList.add('hidden');
  }

  /* ==================== 收藏夹弹窗 ==================== */
  function renderBookmarksList() {
    const box = $('#bookmarksList');
    if (!box) return;
    if (!state.bookmarks.length) {
      box.innerHTML = '<div class="empty-hint">还没有收藏内容，阅读时点一下「☆ 收藏」就会存在这里</div>';
      return;
    }
    box.innerHTML = state.bookmarks.map(b => `
      <div class="bookmark-item" data-bm-go="${escapeHtml(b.hash)}">
        <div class="bookmark-info">
          <span class="badge badge-neutral">${escapeHtml(b.badge)}</span>
          <div class="bookmark-title">${escapeHtml(b.title)}</div>
        </div>
        <button type="button" class="ghost-btn" data-bm-del="${escapeHtml(b.key)}">移除</button>
      </div>
    `).join('');
  }

  function openBookmarksModal() {
    renderBookmarksList();
    $('#bookmarksModal')?.classList.remove('hidden');
  }
  function closeBookmarksModal() {
    $('#bookmarksModal')?.classList.add('hidden');
  }

  /* ==================== 图片放大灯箱 ==================== */
  function openLightbox(src, caption) {
    $('#lightboxImg').src = src;
    $('#lightboxImg').alt = caption || '';
    $('#lightboxCaption').textContent = caption || '';
    $('#imageLightbox')?.classList.remove('hidden');
  }
  function closeLightbox() {
    $('#imageLightbox')?.classList.add('hidden');
    $('#lightboxImg').src = '';
  }

  /* ==================== 滚动进度条与回到顶部 ==================== */
  function updateReadingProgress() {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.min(100, Math.max(0, (scrollTop / docH) * 100));
    const bar = $('#readingProgress');
    if (bar) bar.style.width = `${pct.toFixed(1)}%`;
    const btn = $('#backTopBtn');
    if (btn) btn.classList.toggle('hidden', scrollTop < 360);
  }

  /* ==================== 事件绑定 ==================== */
  function bindEvents() {
    window.addEventListener('hashchange', renderApp);
    window.addEventListener('scroll', updateReadingProgress, { passive: true });

    $('#themeToggleBtn')?.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    $$('.font-btn').forEach(btn => {
      btn.addEventListener('click', () => applyFont(btn.dataset.fontSize));
    });

    $('#searchOpenBtn')?.addEventListener('click', openSearchModal);
    $('#searchCloseBtn')?.addEventListener('click', closeSearchModal);
    $('#searchModal')?.addEventListener('click', e => {
      if (e.target.id === 'searchModal') closeSearchModal();
      const go = e.target.closest('[data-search-go]');
      if (go) {
        closeSearchModal();
        navigate(go.dataset.searchGo);
      }
    });
    $('#searchInput')?.addEventListener('input', runSearch);
    $('#searchFilters')?.addEventListener('click', e => {
      const chip = e.target.closest('[data-scope]');
      if (!chip) return;
      state.searchScope = chip.dataset.scope;
      $$('#searchFilters .chip').forEach(c => c.classList.toggle('active', c === chip));
      runSearch();
    });

    $('#bookmarksOpenBtn')?.addEventListener('click', openBookmarksModal);
    $('#bookmarksCloseBtn')?.addEventListener('click', closeBookmarksModal);
    $('#bookmarksClearBtn')?.addEventListener('click', () => {
      state.bookmarks = [];
      localStorage.setItem(STORAGE_BOOKMARKS, '[]');
      updateBookmarkBadge();
      renderBookmarksList();
      showToast('已清空收藏夹');
    });
    $('#bookmarksModal')?.addEventListener('click', e => {
      if (e.target.id === 'bookmarksModal') closeBookmarksModal();
      const del = e.target.closest('[data-bm-del]');
      if (del) {
        e.stopPropagation();
        state.bookmarks = state.bookmarks.filter(b => b.key !== del.dataset.bmDel);
        localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify(state.bookmarks));
        updateBookmarkBadge();
        renderBookmarksList();
        return;
      }
      const go = e.target.closest('[data-bm-go]');
      if (go) {
        closeBookmarksModal();
        navigate(go.dataset.bmGo);
      }
    });

    $('#lightboxCloseBtn')?.addEventListener('click', closeLightbox);
    $('#imageLightbox')?.addEventListener('click', e => {
      if (e.target.id === 'imageLightbox') closeLightbox();
    });

    $('#backTopBtn')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearchModal();
      } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        openSearchModal();
      } else if (e.key === 'Escape') {
        closeSearchModal();
        closeBookmarksModal();
        closeLightbox();
      }
    });

    // 主内容区交互委托
    $('#appMain')?.addEventListener('click', e => {
      const wCard = e.target.closest('[data-open-workshop]');
      if (wCard) {
        navigate(`workshop/${encodeURIComponent(wCard.dataset.openWorkshop)}`);
        return;
      }
      const rCard = e.target.closest('[data-open-radar]');
      if (rCard) {
        navigate(`radar/${encodeURIComponent(rCard.dataset.openRadar)}`);
        return;
      }
      const sCard = e.target.closest('[data-open-special]');
      if (sCard) {
        navigate(`special/${encodeURIComponent(sCard.dataset.openSpecial)}`);
        return;
      }
      const wCat = e.target.closest('[data-workshop-cat]');
      if (wCat) {
        state.workshopCat = wCat.dataset.workshopCat;
        renderApp();
        return;
      }
      const sTag = e.target.closest('[data-special-tag]');
      if (sTag) {
        state.specialTag = sTag.dataset.specialTag;
        renderApp();
        return;
      }
      const scrollBtn = e.target.closest('[data-scroll-to]');
      if (scrollBtn) {
        const target = document.getElementById(scrollBtn.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const copyBtn = e.target.closest('[data-copy-link]');
      if (copyBtn) {
        copyShareUrl(copyBtn.dataset.copyLink, copyBtn.dataset.copyLabel || '当前页面');
        return;
      }
      const zoomEl = e.target.closest('[data-zoom-src]');
      if (zoomEl) {
        openLightbox(zoomEl.dataset.zoomSrc, zoomEl.dataset.zoomCap || '');
        return;
      }
      const bmW = e.target.closest('[data-bookmark-workshop]');
      if (bmW) {
        const art = (state.data.workshop || []).find(x => x.id === bmW.dataset.bookmarkWorkshop);
        if (art) {
          toggleBookmark({ key: `workshop:${art.id}`, badge: `工坊 · ${art.category}`, title: art.title, hash: `workshop/${art.id}` });
          renderApp();
        }
        return;
      }
      const bmR = e.target.closest('[data-bookmark-radar]');
      if (bmR) {
        const ed = (state.data.radar_editions || []).find(x => x.slug === bmR.dataset.bookmarkRadar);
        if (ed) {
          toggleBookmark({ key: `radar:${ed.slug}`, badge: `全球早报 · ${ed.date}`, title: ed.title, hash: `radar/${ed.slug}` });
          renderApp();
        }
        return;
      }
      const bmS = e.target.closest('[data-bookmark-special]');
      if (bmS) {
        const sp = (state.data.specials || []).find(x => x.id === bmS.dataset.bookmarkSpecial);
        if (sp) {
          toggleBookmark({ key: `special:${sp.id}`, badge: `专题 · ${sp.module_name}`, title: sp.title, hash: `special/${sp.id}` });
          renderApp();
        }
      }
    });
  }

  async function boot() {
    loadPreferences();
    bindEvents();
    try {
      state.data = await loadData();
      renderApp();
    } catch (err) {
      $('#appMain').innerHTML = `<div class="empty-hint">内容加载失败：${escapeHtml(err?.message || '未知错误')}</div>`;
    }
  }

  boot();
})();
