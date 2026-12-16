/* ==========================================================================
   Word Bank
   The word lists live in data/*.js, which push into window.WORDS. This file
   only searches, shows and copies them. Nothing is stored or sent anywhere,
   except a search that matches no category, which the visitor can choose to
   look up on Datamuse (a free word API that needs no key).
   ========================================================================== */

(() => {
  const WORDS = window.WORDS || [];
  const byId = new Map(WORDS.map((c) => [c.id, c]));

  const GROUP_LABEL = { mood: 'Mood', industry: 'Industry', context: 'Page section' };
  const WORD_KINDS = [
    ['adjectives', 'Adjectives'],
    ['verbs', 'Verbs'],
    ['nouns', 'Nouns'],
    ['phrases', 'Phrases'],
  ];

  const STARTER_IDS = [
    'luxury',
    'playful',
    'bold',
    'tech-saas',
    'food',
    'hero-headline',
    'pricing-packaging',
    'cta-microcopy',
  ];

  // One dropdown per slot. Results follow this order.
  const SLOTS = ['mood1', 'mood2', 'industry', 'context'];
  const SLOT_GROUP = { mood1: 'mood', mood2: 'mood', industry: 'industry', context: 'context' };

  const $ = (id) => document.getElementById(id);
  const els = {
    form: $('search-form'),
    input: $('search-input'),
    suggest: $('search-suggest'),
    selects: Object.fromEntries(SLOTS.map((s) => [s, $(`pick-${s}`)])),
    mood2Field: $('mood2-field'),
    addMood: $('add-mood-btn'),
    clear: $('clear-btn'),
    starters: $('starter-picks'),
    wordMatches: $('word-matches'),
    results: $('results'),
    noMatch: $('no-match'),
    noMatchText: $('no-match-text'),
    dmBtn: $('datamuse-btn'),
    dmResults: $('datamuse-results'),
    shortlist: $('shortlist'),
    toast: $('toast'),
  };

  /* ---------- State ----------
     Picks survive a reload and can be bookmarked: ?w=luxury,food,pricing-packaging.
     Each id goes to the first free slot of its group. */

  const picks = { mood1: '', mood2: '', industry: '', context: '' };
  let showMood2 = false;

  new Set((new URLSearchParams(location.search).get('w') || '').split(',')).forEach((id) => {
    const cat = byId.get(id);
    if (!cat) return;
    const slot = SLOTS.find((s) => SLOT_GROUP[s] === cat.group && !picks[s]);
    if (slot) picks[slot] = id;
  });
  showMood2 = Boolean(picks.mood2);

  function pickedIds() {
    return [...new Set(SLOTS.map((s) => picks[s]).filter(Boolean))];
  }

  function syncUrl() {
    const url = new URL(location.href);
    const ids = pickedIds();
    if (ids.length) url.searchParams.set('w', ids.join(','));
    else url.searchParams.delete('w');
    history.replaceState(null, '', url);
  }

  /* ---------- Helpers ---------- */

  /* Everything on the page that shows a word is built with this. Text is only
     ever set as textContent, so a word containing <script> or any other markup
     is shown as the characters themselves and never parsed. Attribute names
     are checked against a list rather than passed through: an unrecognised one
     throws instead of quietly becoming an onclick or an href, which is the way
     a safe builder usually stops being safe. */
  const ALLOWED_ATTRS = /^(?:id|type|title|label|hidden|value|role|data-[a-z-]+|aria-[a-z-]+)$/;

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = asText(v);
      else if (ALLOWED_ATTRS.test(k)) node.setAttribute(k, asText(v));
      else throw new Error(`el(): attribute "${k}" is not allowed`);
    });
    children.forEach((c) => c && node.appendChild(c));
    return node;
  }

  /* ---------- Text cleaning ----------
     Anything typed, pasted, or handed back by Datamuse is treated as text and
     nothing else. Control codes, zero-width characters and bidirectional
     overrides are stripped: the overrides matter most, because they reorder
     how text is displayed without changing what is stored, so a word can be
     made to read as something other than what gets copied. */
  const INVISIBLE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
  const MAX_SEARCH = 80;
  const MAX_WORD = 60;

  /** Any value, as safe single-line text. Non-strings become ''. */
  function asText(value, max = MAX_WORD) {
    if (typeof value !== 'string') return typeof value === 'number' ? String(value) : '';
    return value.replace(/\s+/g, ' ').replace(INVISIBLE_RE, '').trim().slice(0, max);
  }

  /** Clean the search box in place, keeping the caret where the user left it. */
  function cleanSearchField() {
    const raw = els.input.value;
    const clean = raw.replace(/\r\n?|\n/g, ' ').replace(INVISIBLE_RE, '').slice(0, MAX_SEARCH);
    if (clean === raw) return;
    const caret = els.input.selectionStart ?? raw.length;
    els.input.value = clean;
    try {
      const to = Math.min(caret, clean.length);
      els.input.setSelectionRange(to, to);
    } catch { /* type="search" refuses setSelectionRange in some browsers */ }
  }

  let toastTimer;
  function toast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 1800);
  }

  async function copy(text, pin = true) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers, or a page opened from disk without clipboard access.
      const ta = el('textarea', { 'aria-hidden': 'true' });
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(`Copied “${text}”`);
    if (pin) addToShortlist(text);
  }

  /* ---------- Shortlist ----------
     Copying one word at a time suits picking a single headline, but the usual
     job is weighing four or five candidates against each other across moods
     and sections. Every copy drops the word into a tray at the foot of the
     page, so they can be taken together at the end.

     Copying is still what a chip click does -- the tray is a record of it,
     not a new thing to learn. Nothing is written to storage: this file stores
     nothing, and a shortlist is not worth being the exception. */

  const shortlist = [];

  function addToShortlist(word) {
    // Case-insensitive, because the same word can appear capitalised
    // differently in two lists.
    if (shortlist.some((w) => w.toLowerCase() === word.toLowerCase())) return;
    shortlist.push(word);
    renderShortlist();
  }

  function renderShortlist() {
    if (!shortlist.length) {
      els.shortlist.hidden = true;
      els.shortlist.replaceChildren();
      document.body.classList.remove('has-shortlist');
      return;
    }

    const chips = shortlist.map((word) => el('li', { class: 'shortlist-item' }, [
      el('span', { class: 'shortlist-word', text: word }),
      el('button', {
        type: 'button',
        class: 'shortlist-remove',
        'data-unpin': word,
        'aria-label': `Remove ${word} from the shortlist`,
        text: '\u00d7',
      }),
    ]));

    els.shortlist.replaceChildren(
      el('div', { class: 'wb-shortlist-inner' }, [
        el('p', { class: 'wb-shortlist-label', text: `Shortlist (${shortlist.length})` }),
        el('ul', { class: 'chip-row shortlist-row' }, chips),
        el('div', { class: 'wb-shortlist-actions' }, [
          el('button', { type: 'button', class: 'btn-link', id: 'shortlist-copy-all', text: 'Copy all' }),
          el('button', { type: 'button', class: 'btn-link', id: 'shortlist-clear', text: 'Clear' }),
        ]),
      ]),
    );
    els.shortlist.hidden = false;
    // Lets the page reserve room so the tray never covers the last card.
    document.body.classList.add('has-shortlist');
  }

  function wordChip(word, shared) {
    return el('li', {}, [
      el('button', {
        type: 'button',
        class: 'word-chip' + (shared ? ' is-shared' : ''),
        'data-copy': word,
        title: 'Copy',
        text: word,
      }),
    ]);
  }

  /* ---------- Dropdowns ---------- */

  function option(cat) {
    return el('option', { value: cat.id, text: cat.name });
  }

  function fillSelects() {
    const of = (group) => WORDS.filter((c) => c.group === group);
    const moods = of('mood');

    ['mood1', 'mood2'].forEach((slot) => {
      els.selects[slot].replaceChildren(
        el('option', { value: '', text: slot === 'mood1' ? 'Any mood' : 'No second mood' }),
        ...moods.map(option),
      );
    });

    // Professional services get their own labelled part of the list.
    const industries = of('industry');
    els.selects.industry.replaceChildren(
      el('option', { value: '', text: 'Any industry' }),
      el('optgroup', { label: 'Professional services' },
        industries.filter((c) => c.parent === 'professional-services').map(option)),
      el('optgroup', { label: 'Other industries' },
        industries.filter((c) => c.parent !== 'professional-services').map(option)),
    );

    els.selects.context.replaceChildren(
      el('option', { value: '', text: 'Any page section' }),
      ...of('context').map(option),
    );

    // Typing suggestions: every name, plus the other words each answers to.
    const seen = new Set();
    els.suggest.replaceChildren(...WORDS.flatMap((c) => [c.name, ...(c.aliases || [])]
      .filter((term) => !seen.has(term.toLowerCase()) && seen.add(term.toLowerCase()))
      .map((term) => el('option', { value: term }))));
  }

  /* ---------- Search ---------- */

  /** The category a search means, or null. An exact name or alias wins;
      otherwise the one matching the most (and longest) query words, so
      "pricing page" lands on Pricing rather than on every "page". */
  function resolve(query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const terms = (c) => [c.name, c.id, ...(c.aliases || [])].map((t) => t.toLowerCase());

    const exact = WORDS.find((c) => terms(c).includes(q));
    if (exact) return exact;

    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    let best = null;
    let bestScore = 0;
    WORDS.forEach((c) => {
      const hay = terms(c).join(' ');
      const score = hay.includes(q) ? 100 : words.reduce((s, w) => s + (hay.includes(w) ? w.length : 0), 0);
      if (score > bestScore) { best = c; bestScore = score; }
    });
    return best;
  }

  /** Puts a category in the right dropdown. A mood fills the first empty mood
      slot, else replaces the last one showing. */
  function place(cat) {
    let slot = cat.group === 'industry' ? 'industry' : cat.group === 'context' ? 'context' : null;
    if (!slot) {
      if (picks.mood1 === cat.id || picks.mood2 === cat.id) return;
      if (!picks.mood1) slot = 'mood1';
      else if (showMood2 && !picks.mood2) slot = 'mood2';
      else slot = showMood2 ? 'mood2' : 'mood1';
    }
    picks[slot] = cat.id;
    toast(`${GROUP_LABEL[cat.group]}: ${cat.name}`);
  }

  /* ---------- Rendering ---------- */

  function renderPickers() {
    SLOTS.forEach((s) => { els.selects[s].value = picks[s]; });
    els.mood2Field.hidden = !showMood2;
    els.addMood.hidden = showMood2 || !picks.mood1;
    els.clear.hidden = pickedIds().length === 0;
  }

  function renderResults() {
    const cats = pickedIds().map((id) => byId.get(id));

    // Words that turn up in more than one pick are the heart of a blend.
    const counts = new Map();
    cats.forEach((cat) => {
      const seen = new Set();
      WORD_KINDS.forEach(([kind]) => (cat[kind] || []).forEach((w) => seen.add(w.toLowerCase())));
      seen.forEach((w) => counts.set(w, (counts.get(w) || 0) + 1));
    });
    const isShared = (w) => cats.length > 1 && counts.get(w.toLowerCase()) > 1;

    const cards = cats.map((cat) => {
      const sections = WORD_KINDS
        .filter(([kind]) => (cat[kind] || []).length)
        .map(([kind, label]) => el('section', { class: 'word-section' }, [
          el('h3', { text: label }),
          el('ul', { class: 'chip-row' }, cat[kind].map((w) => wordChip(w, isShared(w)))),
        ]));
      return el('article', { class: 'card' }, [
        el('header', {}, [
          el('p', { class: 'card-kicker', text: GROUP_LABEL[cat.group] }),
          el('h2', { text: cat.name }),
        ]),
        ...sections,
      ]);
    });

    const nodes = [...cards];

    if (cats.length > 1 && [...counts.values()].some((n) => n > 1)) {
      nodes.unshift(el('p', {
        class: 'shared-note',
        text: 'Underlined words appear in more than one of your picks.',
      }));
    }

    // One combined avoid list, without repeats.
    const avoid = new Map();
    cats.forEach((cat) => (cat.avoid || []).forEach((a) => {
      const item = typeof a === 'string' ? { word: a } : a;
      const key = item.word.toLowerCase();
      if (!avoid.has(key)) avoid.set(key, item);
    }));
    if (avoid.size) {
      nodes.push(el('article', { class: 'card card-avoid' }, [
        el('header', {}, [
          el('p', { class: 'card-kicker', text: 'Steer clear of' }),
          el('h2', { text: 'Words to avoid' }),
        ]),
        el('ul', { class: 'avoid-list' }, [...avoid.values()].map((a) => el('li', {}, [
          el('span', { class: 'avoid-word', text: a.word }),
          a.reason ? el('span', { class: 'avoid-reason', text: ` — ${a.reason}` }) : null,
        ]))),
      ]));
    }

    // Two cards side by side at most: four picks would make columns too narrow.
    els.results.style.setProperty('--cols', Math.min(Math.max(cats.length, 1), 2));
    els.results.replaceChildren(...nodes);
  }

  function renderStarters() {
    const show = pickedIds().length === 0 && els.noMatch.hidden && els.wordMatches.hidden;
    els.starters.hidden = !show;
    if (!show || els.starters.childElementCount) return;

    const chips = STARTER_IDS
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((cat) => el('li', {}, [
        el('button', {
          type: 'button',
          class: 'starter-chip',
          'data-starter-id': cat.id,
          text: cat.name,
        }),
      ]));

    els.starters.replaceChildren(
      el('p', { class: 'wb-starters-label', text: 'Try a starting point' }),
      el('ul', { class: 'chip-row' }, chips),
    );
  }

  function render() {
    renderPickers();
    renderResults();
    renderStarters();
    syncUrl();
  }

  /* ---------- Datamuse fallback ---------- */

  async function lookUp(term) {
    const enc = encodeURIComponent(term);
    els.dmResults.replaceChildren(el('p', { class: 'dm-status', text: 'Looking up…' }));
    try {
      const urls = [
        `https://api.datamuse.com/words?ml=${enc}&md=p&max=80`,      // means like
        `https://api.datamuse.com/words?rel_jjb=${enc}&md=p&max=40`, // adjectives used with it
      ];
      const lists = await Promise.all(urls.map((u) => fetch(u).then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      })));

      const buckets = { adjectives: [], verbs: [], nouns: [], other: [] };
      const seen = new Set();
      // Datamuse is somebody else's server, so its reply is input like any
      // other: only strings get through, cleaned, and a reply that is not a
      // list of objects yields nothing rather than throwing.
      const entries = lists.flat().filter((r) => r && typeof r === 'object');
      entries.forEach((entry) => {
        const word = asText(entry.word);
        const tags = Array.isArray(entry.tags) ? entry.tags : [];
        if (!word || seen.has(word)) return;
        seen.add(word);
        if (tags.includes('adj')) buckets.adjectives.push(word);
        else if (tags.includes('v')) buckets.verbs.push(word);
        else if (tags.includes('n')) buckets.nouns.push(word);
        else buckets.other.push(word);
      });

      if (!seen.size) {
        els.dmResults.replaceChildren(el('p', { class: 'dm-status', text: `Datamuse has nothing for “${term}” either.` }));
        return;
      }

      const labels = { adjectives: 'Adjectives', verbs: 'Verbs', nouns: 'Nouns', other: 'Other' };
      els.dmResults.replaceChildren(el('article', { class: 'card' }, [
        el('header', {}, [
          el('p', { class: 'card-kicker', text: 'Rough suggestions from Datamuse' }),
          el('h2', { text: term }),
        ]),
        ...Object.entries(buckets).filter(([, list]) => list.length).map(([kind, list]) =>
          el('section', { class: 'word-section' }, [
            el('h3', { text: labels[kind] }),
            el('ul', { class: 'chip-row' }, list.map((w) => wordChip(w, false))),
          ])),
      ]));
    } catch {
      els.dmResults.replaceChildren(el('p', { class: 'dm-status', text: 'Couldn’t reach Datamuse. Check your connection and try again.' }));
    }
  }

  /* ---------- Events ---------- */

  function findWordMatches(query) {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const matches = [];
    WORDS.forEach((cat) => {
      const words = [];
      const seen = new Set();
      WORD_KINDS.forEach(([kind]) => {
        (cat[kind] || []).forEach((w) => {
          const lower = w.toLowerCase();
          if (lower.includes(q) && !seen.has(lower)) {
            seen.add(lower);
            words.push(w);
          }
        });
      });
      if (words.length) matches.push({ cat, words });
    });
    return matches;
  }

  function renderWordMatches(term, matches) {
    els.wordMatches.style.setProperty('--cols', 1);
    els.wordMatches.replaceChildren(
      el('article', { class: 'card' }, [
        el('header', {}, [
          el('p', { class: 'card-kicker', text: 'Word search' }),
          el('h2', { text: `Matches for “${term}”` }),
        ]),
        ...matches.map(({ cat, words }) => el('section', { class: 'word-match-group' }, [
          el('div', { class: 'word-match-group-header' }, [
            el('h3', { text: `${GROUP_LABEL[cat.group]} · ${cat.name}` }),
            el('button', {
              type: 'button',
              class: 'btn-link',
              'data-open-cat': cat.id,
              text: `Open ${cat.name}`,
            }),
          ]),
          el('ul', { class: 'chip-row' }, words.map((w) => wordChip(w, false))),
        ])),
      ]),
    );
    els.wordMatches.hidden = false;
  }

  // Enter, or picking a suggestion, sets the matching dropdown. No category
  // match checks individual words across lists, then offers Datamuse.
  function search() {
    const term = els.input.value.trim();
    if (!term) return;
    const cat = resolve(term);
    els.dmResults.replaceChildren();
    if (cat) {
      els.wordMatches.hidden = true;
      els.wordMatches.replaceChildren();
      els.noMatch.hidden = true;
      els.input.value = '';
      place(cat);
      render();
      return;
    }

    const matches = findWordMatches(term);
    if (matches.length) {
      renderWordMatches(term, matches);
      els.noMatch.hidden = false;
      els.noMatchText.textContent = `Want broader ideas beyond these curated lists? Datamuse can suggest related words for “${term}”.`;
      renderStarters();
      return;
    }

    els.wordMatches.hidden = true;
    els.wordMatches.replaceChildren();
    els.noMatch.hidden = false;
    els.noMatchText.textContent = `No category or curated word for “${term}” yet. Datamuse can suggest related words, though they're rougher than the lists here.`;
    renderStarters();
  }

  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    cleanSearchField();
    search();
  });

  // A suggestion chosen from the list fires `input` with an exact value;
  // ordinary typing only hides an old "no match" message.
  els.input.addEventListener('input', (e) => {
    cleanSearchField();
    const fromList = e.inputType === 'insertReplacementText' || !e.inputType;
    const q = els.input.value.trim().toLowerCase();
    const isTerm = WORDS.some((c) => [c.name, ...(c.aliases || [])].some((t) => t.toLowerCase() === q));
    if (fromList && isTerm) {
      search();
      return;
    }
    els.noMatch.hidden = true;
    if (!els.input.value.trim()) {
      els.wordMatches.hidden = true;
      els.wordMatches.replaceChildren();
      renderStarters();
    }
  });

  els.dmBtn.addEventListener('click', () => lookUp(els.input.value.trim()));

  SLOTS.forEach((slot) => {
    els.selects[slot].addEventListener('change', () => {
      picks[slot] = els.selects[slot].value;
      if (slot === 'mood2' && !picks.mood2) showMood2 = false;
      // Clearing the first mood moves the second one up.
      if (slot === 'mood1' && !picks.mood1 && picks.mood2) {
        picks.mood1 = picks.mood2;
        picks.mood2 = '';
        showMood2 = false;
      }
      render();
    });
  });

  els.addMood.addEventListener('click', () => {
    showMood2 = true;
    renderPickers();
    els.selects.mood2.focus();
  });

  els.clear.addEventListener('click', () => {
    SLOTS.forEach((s) => { picks[s] = ''; });
    showMood2 = false;
    els.input.value = '';
    els.wordMatches.hidden = true;
    els.wordMatches.replaceChildren();
    els.noMatch.hidden = true;
    els.dmResults.replaceChildren();
    render();
    els.selects.mood1.focus();
  });

  // One listener handles word copy, starter chips, and word-match shortcuts.
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-copy]');
    if (chip) {
      copy(chip.dataset.copy);
      return;
    }
    const starter = e.target.closest('[data-starter-id]');
    if (starter) {
      const cat = byId.get(starter.dataset.starterId);
      if (cat) {
        place(cat);
        render();
      }
      return;
    }
    const unpin = e.target.closest('[data-unpin]');
    if (unpin) {
      const word = unpin.dataset.unpin;
      const i = shortlist.findIndex((w) => w === word);
      if (i > -1) shortlist.splice(i, 1);
      renderShortlist();
      return;
    }
    if (e.target.closest('#shortlist-copy-all')) {
      // pin: false, or the joined string would file itself as a new entry.
      copy(shortlist.join(', '), false);
      return;
    }
    if (e.target.closest('#shortlist-clear')) {
      shortlist.length = 0;
      renderShortlist();
      return;
    }
    const openCat = e.target.closest('[data-open-cat]');
    if (openCat) {
      const cat = byId.get(openCat.dataset.openCat);
      if (cat) {
        els.wordMatches.hidden = true;
        els.wordMatches.replaceChildren();
        els.noMatch.hidden = true;
        els.dmResults.replaceChildren();
        els.input.value = '';
        place(cat);
        render();
      }
    }
  });

  /* ---------- Sticky bar ----------
     The search and dropdowns pin under the nav, whose height changes with
     the screen width (and when its menu opens), so it is measured rather
     than guessed. */
  const nav = document.querySelector('.site-nav');
  const root = document.documentElement;
  const measure = () => {
    root.style.setProperty('--nav-h', `${nav ? nav.offsetHeight : 0}px`);
    root.style.setProperty('--search-h', `${els.form.offsetHeight}px`);
  };
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(measure);
    if (nav) ro.observe(nav);
    ro.observe(els.form);
  }
  measure();

  fillSelects();
  render();
})();
