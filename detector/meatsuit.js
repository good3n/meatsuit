/**
 * meatsuit detector
 *
 * A deterministic, zero-dependency scanner that scores how "AI" a piece of text reads.
 * No model, no network. It pattern-matches vocabulary and structure, and measures rhythm
 * statistically (the tell that word lists miss).
 *
 * Usage:
 *   - Node library:   const { scan } = require('./meatsuit.js'); scan(text, { context: 'general' })
 *   - Browser global: window.meatsuit.scan(text)
 *   - CLI:            node meatsuit.js <file> [--json] [--context technical]
 *
 * Every issue carries a `type`. The full set of types is mirrored in CATEGORIES.md and the
 * mapping is enforced by categories.test.js — keep them in sync.
 *
 * These are signals, not proof. AI-writing detectors are unreliable; this is a writing-quality
 * tool, not a verdict on authorship.
 */

'use strict';

// ---------------------------------------------------------------------------
// Type registry (authoritative — must match CATEGORIES.md)
// ---------------------------------------------------------------------------

const TYPE_LABELS = {
  'tier1': 'Tier 1 vocabulary (always flagged)',
  'tier2-cluster': 'Tier 2 vocabulary (clustered in a paragraph)',
  'tier3-density': 'Tier 3 vocabulary (overused by density)',
  'reframe': 'Reframe / negative parallelism',
  'rule-of-three': 'Forced rule of three',
  'hedge-stack': 'Stacked hedges',
  'staged-emphasis': 'Staged emphasis (reader cue, word-by-word periods, suspense hook)',
  'hedge-density': 'Hedge density (may / might / often on every line)',
  'weak-verb': 'Weak verb / copula avoidance',
  'dead-transition': 'Dead transition word',
  'dead-opening': 'Dead opening / filler phrase',
  'bullet-bold-title': 'Bullet point with bolded lead-in',
  'em-dash': 'Em dash in prose',
  'title-case-header': 'Title Case heading',
  'significance-inflation': 'Significance inflation',
  'challenges-formula': 'Despite-challenges formula',
  'discussion-formula': 'Shaped-discussions formula',
  'vague-attribution': 'Vague attribution',
  'vague-relation': 'Vague relational indirection',
  'chatbot-artifact': 'Assistant / chatbot artifact',
  'cutoff-disclaimer': 'Knowledge-cutoff disclaimer',
  'source-disclaimer': 'Source-availability disclaimer',
  'placeholder': 'Unfilled placeholder',
  'citation-leak': 'AI citation / tracking leakage',
  'even-rhythm': 'Even sentence rhythm (metronome)',
  'low-ttr': 'Low lexical variety',
};

const SEVERITY_LABELS = { critical: 'P0', high: 'P1', medium: 'P2', low: 'P3' };

// Per-type score weight. Deliberately non-flat: strong, unambiguous tells weigh more so a
// short post can still score "heavy" on a single damning signal.
const WEIGHTS = {
  'tier1': 3,
  'tier2-cluster': 2,
  'tier3-density': 2,
  'reframe': 5,
  'rule-of-three': 2,
  'hedge-stack': 2,
  'staged-emphasis': 3,
  'hedge-density': 3,
  'weak-verb': 2,
  'dead-transition': 2,
  'dead-opening': 3,
  'bullet-bold-title': 4,
  'em-dash': 2,
  'title-case-header': 2,
  'significance-inflation': 3,
  'challenges-formula': 3,
  'discussion-formula': 3,
  'vague-attribution': 3,
  'vague-relation': 2,
  'chatbot-artifact': 8,
  'cutoff-disclaimer': 10,
  // Lower than the cutoff disclaimer: a person can write any of these sentences, while "as of
  // my last update" only ever comes from a model.
  'source-disclaimer': 5,
  'placeholder': 6,
  'citation-leak': 12,
  'even-rhythm': 4,
  'low-ttr': 3,
};

// ---------------------------------------------------------------------------
// Vocabulary (mirrors references/banned-vocabulary.md)
// ---------------------------------------------------------------------------

// Tier 1: single words -> suggested replacement. Always flagged.
const TIER1 = {
  'delve': 'look at, dig into, examine',
  'tapestry': 'mix, range (or cut)',
  'underscore': 'shows, stresses',
  'underscores': 'shows, stresses',
  'pivotal': 'key, central',
  'realm': 'area, field',
  'leverage': 'use, draw on',
  'leveraging': 'using, drawing on',
  'seamless': 'smooth, clean',
  'seamlessly': 'smoothly, cleanly',
  'robust': 'strong, solid, reliable',
  'beacon': '(cut, or be literal)',
  'nestled': 'sits, is',
  'vibrant': 'lively, busy (or cut)',
  'bustling': 'busy, crowded',
  'meticulous': 'careful, exact',
  'meticulously': 'carefully',
  'intricate': 'detailed, complex',
  'intricacies': 'the details',
  'cutting-edge': 'new, latest',
  'unlock': 'open, reach, free up',
  'unleash': 'release, start',
  'harness': 'use, tap',
  'utilize': 'use',
  'commence': 'start, begin',
  'myriad': 'many, countless',
  'paradigm': 'model, approach',
  'embark': 'start, set out',
  'transformative': '(name what it changes)',
  'groundbreaking': 'new, first',
  'revolutionize': 'change, remake',
  'revolutionary': 'new (or name it)',
  'synergy': '(cut, or name the overlap)',
  'holistic': 'whole, complete',
  'supercharge': 'speed up, boost',
};

// Tier 1 multi-word phrases (regex -> replacement). Always flagged.
const TIER1_PHRASES = [
  [/\bdelve\s+into\b/gi, 'look at, dig into'],
  [/\bin\s+order\s+to\b/gi, 'to'],
  [/\bdue\s+to\s+the\s+fact\s+that\b/gi, 'because'],
  [/\bserves?\s+as\b/gi, 'is'],
  [/\bacts?\s+as\b/gi, 'is'],
  [/\bboasts?\s+a\b/gi, 'has'],
  [/\bpave\s+the\s+way\s+for\b/gi, 'lead to, set up'],
  [/\bat\s+its\s+core\b/gi, '(cut)'],
  [/\bgame[-\s]changer\b/gi, '(name the change)'],
  [/\bever[-\s](?:evolving|changing)\b/gi, 'changing'],
  // "a testament to" is already a significance-inflation flag; this catches the bare form
  // ("is testament to") without counting the article form twice.
  [/(?<!\ba\s+)\btestament\s+to\b/gi, 'shows, proves'],
  [/\bsynergi[sz](?:e|es|ed|ing)\b/gi, '(cut, or name the overlap)'],
  // "navigate" for getting through something abstract: "navigating grief," "navigate the
  // complexities of." Literal use stays clean: a direction ("navigate to Settings," "navigate
  // back"), or a place or interface as the object, with an optional determiner, one optional
  // modifier, and an optional "through" or "around" ("navigate the site," "navigate through the
  // file tree," "navigate the narrow streets").
  [/\bnavigat(?:e|es|ed|ing)\b(?!\s+(?:to|back|away|between|from|forward|up|down)\b)(?!\s+(?:(?:through|around)\s+)?(?:(?:the|a|an|your|this|that|our|their|its|each)\s+)?(?:[\w-]+\s+)?(?:site|website|web|pages?|menus?|apps?|ui|interface|files?|folders?|director(?:y|ies)|tabs?|maps?|streets?|city|roads?|rivers?|waters|seas?|oceans?|channels?|ships?|boats?|vessels?|routes?|terrain|trails?|maze|codebase|repo|repository|dashboard|docs|documentation|screens?|links?|urls?|sidebar|lists?|tree|graph|cursor|buildings?|halls?|hallways?|corridors?)\b)/gi, 'handle, deal with, work through'],
  [/\bunlock\s+(?:the\s+|your\s+|its\s+)?(?:full\s+)?potential\b/gi, 'reach more'],
  // "deep dive" as a stand-in for looking at something closely. The verb form is already
  // caught as a dead opening ("let's dive in"), but that pattern needs the "let's" frame,
  // so the commoner noun form ("a deep dive into the numbers," "we did a deep dive on
  // churn") slipped through everywhere. Hyphenated and plural spellings included. The
  // lookahead exempts literal diving, which in prose nearly always carries a depth figure
  // right after the noun ("a deep dive to 40 metres," "deep dives of 100 feet").
  [/\bdeep[-\s]dives?\b(?!\s+(?:to|at|of)\s+\d)/gi, 'a close look, a detailed look, or name what you examined'],
  // "load-bearing" as a portable metaphor for any dependency the argument rests on:
  // "load-bearing assumption / claim / invariant / test," "the load-bearing structure of
  // his argument." A common newer-model tell. Hyphen required —
  // unhyphenated "load bearing" is ordinary English ("the load bearing down on the bridge"),
  // where "bearing" is a participle, not part of the compound. The negative lookahead exempts
  // literal construction use before a physical structural noun, with one optional
  // material/position adjective in between ("load-bearing structural wall"). Abstract-capable
  // nouns (structure, element, frame, foundation) are deliberately left out of the carve-out
  // so the metaphor still fires on them. Predicative metaphor ("the assumption is load-bearing")
  // still flags by design; the rare literal predicative ("the wall is load-bearing") is an
  // accepted edge — a lookahead cannot reach the subject, and one stray flag falls to the
  // cluster discipline in preserve.md.
  [/\bload-bearing\b(?!\s+(?:(?:structural|exterior|interior|internal|external|concrete|steel|timber|wooden|brick|masonry|perimeter|basement|main|primary|existing|original)\s+)?(?:walls?|beams?|columns?|joists?|truss(?:es)?|studs?|footings?|slabs?|lintels?|piers?|rafters?|girders?|partitions?|masonry|capacit(?:y|ies))\b)/gi, 'essential, critical — or say what breaks without it'],
];

// Tier 2: flag only when 2+ distinct appear in one paragraph.
const TIER2 = [
  'foster', 'elevate', 'ecosystem', 'cornerstone', 'landscape', 'interplay', 'enduring',
  'streamline', 'empower', 'optimize', 'scalable', 'frictionless', 'effortless', 'captivate',
  'showcase', 'spearhead', 'multifaceted', 'noteworthy', 'paramount', 'commendable',
  'comprehensive', 'dynamic', 'intuitive', 'immersive', 'turnkey', 'visionary', 'disruptive',
  'data-driven', 'mission-critical', 'proactive', 'actionable', 'impactful', 'thriving',
  'garner', 'embrace', 'endeavor', 'ascertain', 'facilitate', 'bolster', 'encompass',
  'underpin', 'augment', 'fortify',
];

// Tier 3: flag only when combined density exceeds ~3% of words (min 3 occurrences).
const TIER3 = [
  'significant', 'innovative', 'innovation', 'compelling', 'unprecedented', 'world-class',
  'valuable', 'essential', 'crucial', 'vital', 'powerful', 'effective', 'efficient',
  'advanced', 'premium', 'enhanced', 'dynamic', 'strategic',
];

// ---------------------------------------------------------------------------
// Structure patterns
// ---------------------------------------------------------------------------

// `it(?:'?s|\s+is)` matches "it's", "its", and "it is"
const REFRAME = [
  /\bit(?:'?s|\s+is)\s+not\s+(?:just\s+)?(?:about\s+)?[^.,;:]{1,60}?,?\s+it(?:'?s|\s+is)\s+(?:about\s+)?/gi,
  /\bthis\s+is\s?n'?t\s+(?:about\s+)?[^.,;:]{1,60}?[.,]\s+it(?:'?s|\s+is)\s+(?:about\s+)?/gi,
  /\bnot\s+just\s+[^.,;:]{1,40}?,?\s+but\s+/gi,
  // "not only X, but also Y" is the same move as "not just X, but Y" in its formal spelling,
  // and the inverted form drops "but" altogether: "Not only does it cut costs, it also improves
  // morale." The inverted pattern needs an auxiliary right after "only" and "also" in the next
  // clause, so a plain "not only" ("not only in March") never matches on its own.
  /\bnot\s+only\s+[^.,;:]{1,40}?,?\s+but\s+(?:also\s+)?/gi,
  /\bnot\s+only\s+(?:does|do|did|is|are|was|were|can|could|will|would|has|have|had)\s+[^.!?;:]{1,60}?,\s+(?:but\s+)?[\w'-]+(?:\s+[\w'-]+)?\s+also\b/gi,

  // Comparative reframe. The original rule here required a comma pivot ("less noise, more
  // signal"), which is the rarer spelling. The same move is far more often joined by a
  // conjunction, and the "about" frame is what marks it as rhetorical rather than a real
  // comparison: "less about the speed and more about the consistency" rejects a reading nobody
  // offered so the second half can sound like an insight. "About" is required on one side of
  // the pair, which keeps genuine quantity contrasts ("we wrote less code and more tests")
  // clean.
  /\bless\s+[^.,;:]{1,30}?,\s+more\s+/gi,
  /\bless\s+about\s+[^.,;:]{1,40}?\s+(?:and|than)\s+more\b/gi,
  /\bless\s+[^.,;:]{1,40}?\s+(?:and|than)\s+more\s+about\b/gi,
  // "less a forecast than a description", "less of a product than a promise". The article is
  // required, which keeps the ordinary comparative ("it took less time than expected", "in
  // less than a minute") out: those have no determiner after "less".
  /\bless\s+(?:of\s+)?an?\s+[^.,;:]{1,40}?\s+than\s+(?:an?|the)\s+/gi,
  // "not so much a rewrite as a rethink". The lookahead exempts the fixed idiom "not so much
  // as a word", where "as" follows "much" directly and the sense is "not even".
  /\bnot\s+so\s+much\s+(?!as\b)[^.,;:]{1,40}?\s+as\s+(?:an?|the)\s+/gi,
  // "looks less like climbing a staircase and more like moving through waves". "Like" on both
  // sides marks the same rejected reading as "about" does.
  /\bless\s+like\s+[^.,;:]{1,50}?\s+(?:and|than)\s+more\s+like\b/gi,
  // "The goal is not to erase the loss but to adapt to life after it", and "not X but rather
  // Y". The infinitive on both sides, or "rather", is required: a plain concession ("not
  // perfect, but it works") is ordinary English.
  /\bnot\s+to\s+[^.,;:!?]{1,50}?,?\s+but\s+(?:rather\s+)?to\s+/gi,
  /\bnot\s+[^.;:!?]{1,50}?,?\s+but\s+rather\b/gi,
  // Denial, then redefinition, across sentences: "Acceptance does not mean being happy about
  // it. It also does not mean forgetting. Acceptance means learning to live with it." The
  // subject has to come back (or "It" / "This") with the positive verb within two sentences.
  /\b([A-Z][a-z]+)\s+(?:does\s+not|doesn['’]t|is\s+not|isn['’]t)\s+(?:[a-z]+ly\s+)?(?:mean|require|about)\b[^.!?]*[.!?](?:\s+[^.!?]*[.!?]){0,2}?\s+(?:\1|It|This)\s+(?:[a-z]+ly\s+)?(?:means|requires|is\s+about)\b/g,

  /\byou\s+don'?t\s+need\s+[^.,;:]{1,40}?[.,]\s+you\s+need\s+/gi,
  /\bthe\s+(?:question|problem|point)\s+is\s?n'?t\s+[^.,;:]{1,40}?[.,]\s+it(?:'?s|\s+is)\s+/gi,
  /\bit\s+was\s+never\s+about\s+[^.,;:]{1,40}?[.,]\s+it\s+was\s+(?:always\s+)?about\s+/gi,
  /\bmost\s+people\s+think\s+[^.,;:]{1,50}?[.,]\s+(?:the\s+truth|in\s+reality|but)\b/gi,

  // Split-sentence / arbitrary-subject variants. The classic form pivots on a single dash
  // or comma with an "it"/"this" subject (above). These catch the same move when it spans
  // two sentences and uses a plain noun subject ("The headline isn't the speed. The real
  // story is Y.") — a pair that reads as innocent declaratives and slips the joined
  // patterns. The factual-correction guard in the scan loop keeps allowed contrasts like
  // "not 12 MB, it is 12 GB" and "not Tuesday, it is Thursday" out.

  // negation ... "the real/actual/true <noun> is": "... is not the speed. The real story is ..."
  /\b(?:is|are|was|were)(?:\s+not|n'?t)\s+[^.!?;,]{1,60}[.!?;,]\s+(?:the|its|our|your|their)\s+(?:real|actual|true|deeper|bigger|whole|hidden|overlooked|only)\s+[\w'-]+\s+(?:is|are|was|were)\b/gi,
  // imperative dismissal ... "the real/actual <noun> is": "Forget the specs. The real story is ..."
  /\b(?:forget|ignore|never\s+mind)\s+[^.!?;,]{1,50}[.!?;]\s+(?:the|its|our|your|their)\s+(?:real|actual|true|deeper|bigger|whole|hidden|overlooked|only)\s+[\w'-]+\s+(?:is|are|was|were)\b/gi,
  // arbitrary-subject negation corrected by "it is/it's": "The headline is not the speed, it is Y."
  /\b[A-Za-z][\w'-]*(?:\s+[\w'-]+){0,3}\s+(?:is|are|was|were)(?:\s+not|n'?t)\s+(?:just\s+|about\s+)?[^.!?;,]{1,50}[.!?;,]\s+it(?:'?s|\s+is)\s+(?:about\s+|really\s+)?/gi,
];

// Strawman opener: "Rather than simply retelling a classical legend, the film adapts ...". The
// minimizing adverb is what makes it a reframe. It shrinks a reading nobody offered so the main
// clause can look like the deeper one. Held to a fronted clause at the start of a sentence and to
// "simply" and "merely", which keeps ordinary choices ("we rebuilt it rather than patch it",
// "instead of just waiting, we called") clean. Skipped in technical context, where "instead of
// simply running X, run Y" is a real instruction and not a rhetorical move.
const STRAWMAN_OPENER =
  /(?:^|(?<=[.!?]["'\u201d\u2019)]?\s+))(?:rather\s+than|instead\s+of)\s+(?:simply|merely)\s+[^.!?;:,]{1,60},/gim;

// Hedge stacking: two or more modality markers piled onto one claim, so the sentence sounds
// uncertain without reporting any actual doubt. `references/banned-structures.md` has listed it
// since the first release ("could potentially possibly", "may perhaps in some cases") but
// nothing in the detector looked for it.
//
// A run of adjacent markers is matched first, then filtered: the run must contain an *anchor*
// adverb. That is what separates redundancy from ordinary English. A modal already carries
// possibility, so "could potentially" says the same thing twice, while "could probably ship
// Friday" and "in some cases it may fail" are how people talk and stay clean because neither
// holds an anchor. A lone marker is never a stack, so "arguably the best film", "this is likely
// wrong" and "it may fail" pass untouched.
//
// Markers must sit next to each other, with at most one glue word between them, so hedges that
// scope separate clauses never pair up ("it may be slow, and perhaps the cache is stale").
const HEDGE_MARKER =
  '(?:in\\s+(?:some|certain|many)\\s+cases|to\\s+some\\s+extent|more\\s+or\\s+less|' +
  'potentially|possibly|perhaps|arguably|conceivably|presumably|seemingly|' +
  'probably|somewhat|likely|maybe|could|might|would|may|can)';
const HEDGE_GLUE = '(?:be|been|is|it|that|also|still|then|well|even)';
const HEDGE_RUN = new RegExp(
  '\\b' + HEDGE_MARKER + '(?:(?:\\s+' + HEDGE_GLUE + ')?\\s+' + HEDGE_MARKER + ')+\\b', 'gi');
const HEDGE_ANCHOR =
  /\b(?:potentially|possibly|perhaps|arguably|conceivably|presumably|seemingly)\b/i;

// Staged emphasis: the writer tells the reader how to react instead of giving the claim
// anything to react to. Two shapes, both built to make an ordinary sentence land like a
// revelation.
//
//   1. A reader cue standing as its own sentence after a claim: "Let that sink in." "Read that
//      again." "Sit with that for a moment." The claim before it is unchanged by deleting the
//      cue, which is the test.
//   2. Word-by-word periods, where one phrase is chopped into single-word sentences so each
//      word lands as a beat: "Every. Single. Day."
//
// The reader cue must be the whole sentence. The lookbehind anchors it to a sentence start and
// the lookahead to a sentence end, so an instruction that keeps going ("read that again before
// you sign", "we need to let that sink in before deciding") stays clean. Quoted speech is left
// alone by the same guard, because a cue opened by a quotation mark has no sentence boundary
// directly before it.
const STAGED_CUE =
  /(?<=(?:^|[.!?]|\n)[ \t]*)(?:let\s+(?:that|it|this)\s+(?:sink\s+in|marinate)|read\s+(?:that|this)\s+(?:again|twice)|sit\s+with\s+(?:that|this))(?:\s+for\s+a\s+(?:moment|second|minute|beat))?(?=[ \t]*(?:[.!]|\n|$))/gi;

// Shape 2 matches a run of word-period tokens on one line and hands it to the scan loop, which
// decides how much of the run is staged (see the loop for the guards). Tokens are two letters
// or more, so initials ("J. R. R. Tolkien") never match, and a newline ends the run, so a list
// of one-word bullets or lines is not a run. The lookbehind keeps dotted abbreviations
// ("U.S.") from starting one.
const STAGED_RUN = /(?<![\w.'’-])[A-Za-z][a-z'’]+\.(?:[ \t]+[A-Za-z][a-z'’]+\.){2,}/g;
const STAGED_ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'vs', 'etc', 'inc', 'ltd', 'co', 'corp', 'no',
  'vol', 'fig', 'approx', 'dept', 'est', 'al', 'ed', 'eds', 'cf', 'pp', 'ave', 'rd', 'mt', 'ft',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

// Shape 3: the suspense hook. A fragment that promises a reveal and delays the claim by one
// beat: "The catch?" "The kicker?" "The best part?" "Here's the thing." "But here's the
// kicker:" "Plot twist:". The claim that follows is ordinary; the hook tells the reader to
// brace for it. Delete the hook and nothing is lost, the same test as the reader cue.
//
// Each form must be a whole fragment. The lookbehind pins it to a sentence start, and the
// question mark, or the punctuation the lookahead requires, ends it there. So "What was the
// catch?" (a real question with a subject and verb), "Here's the thing about cats:" (the frame
// has an object and is going somewhere), "The result of the vote was 14 to 3" (a noun phrase
// that continues), and "The plot twist in the third act" (the literal noun, mid-sentence) all
// stay clean. "The hard part is X" is left out: it is ordinary English more often than a hook,
// and lives in banned-structures.md §8b as a judgment call.
const STAGED_HOOK = [
  /(?<=(?:^|[.!?]|\n)[ \t]*)(?:and\s+|but\s+)?the\s+(?:catch|kicker|twist|result|upshot|punchline|(?:best|worst|hard|hardest|crazy|craziest|wild|wildest|strange|strangest|weird|weirdest|funny|funniest|surprising|scary|scariest|good|bad)\s+part)\?/gi,
  /(?<=(?:^|[.!?]|\n)[ \t]*)(?:and\s+|but\s+|so\s+)?here['’]s\s+the\s+(?:thing|kicker|catch|twist|(?:best|worst|crazy|wild|interesting|fun)\s+part)(?=\s*(?:[.:!—–]|\n|$))/gi,
  /(?<=(?:^|[.!?]|\n)[ \t]*)plot\s+twist(?=\s*[:.!])/gi,
];

const WEAK_VERBS = [
  [/\bstands?\s+as\s+a\b/gi, 'is'],
  [/\bmarks?\s+a\b/gi, 'is'],
  [/\brepresents?\s+a\b/gi, 'is'],
  [/\bfeatures?\s+a\b/gi, 'has'],
  [/\boffers?\s+a\b/gi, 'has'],
  [/\bplays?\s+a\s+(?:key\s+|vital\s+|crucial\s+)?role\s+in\b/gi, 'affects, shapes'],
  [/\baims?\s+to\b/gi, '(state what it does)'],
  [/\bseeks?\s+to\b/gi, '(state what it does)'],
  [/\bis\s+designed\s+to\b/gi, 'will'],
  [/\bis\s+positioned\s+to\b/gi, 'will'],
];

const DEAD_TRANSITIONS = [
  'furthermore', 'moreover', 'additionally', 'subsequently', 'accordingly',
  'that said', 'that being said', 'with that in mind', 'as previously mentioned',
  'as noted above', 'on top of that',
];

// "Importantly," "More importantly," "Most importantly," as a sentence lead. The adverb tells the
// reader a point matters instead of letting the point show it. The comma is required, so
// "what matters most importantly to her" style uses stay clean.
const IMPORTANCE_SIGNPOSTS = /\b(?:(?:more|most)\s+)?importantly,/gi;

const DEAD_OPENINGS = [
  /\bin\s+today'?s\s+(?:fast[-\s]paced\s+|digital\s+|modern\s+)?world\b/gi,
  /\bin\s+the\s+ever[-\s]evolving\s+(?:world|landscape)\s+of\b/gi,
  /\bin\s+the\s+age\s+of\b/gi,
  /\bnow\s+more\s+than\s+ever\b/gi,
  /\bfirst\s+and\s+foremost\b/gi,
  /\bit\s+is\s+(?:important|worth)\s+(?:to\s+note|noting)\s+that\b/gi,
  /\bit\s+goes\s+without\s+saying\b/gi,
  /\bneedless\s+to\s+say\b/gi,
  /\blet'?s\s+(?:dive\s+in|explore|unpack)\b/gi,
  /\bwithout\s+further\s+ado\b/gi,
  // Speculative scenario opener: a hypothetical desirable-outcomes world standing in for a
  // claim ("imagine a world where…", "picture a future in which…"). Gated to the
  // world/future/reality object plus where/in-which so instructional or literal uses
  // ("imagine you have a sorted array", "picture the diagram") stay clean.
  /\b(?:imagine|picture|envision)\b[^.!?]{0,30}?\ba\s+(?:world|future|reality)\s+(?:where|in\s+which)\b/gi,
  // Lingering-attention opener: the frame that claims a thing has been occupying the writer,
  // used to introduce the thing rather than say anything about it ("The line I keep coming
  // back to is X," "The quote I can't stop thinking about: X"). Deleting the frame loses no
  // information, which is what makes it throat-clearing.
  //
  // Three guards, because the bare verb phrase is ordinary English. (1) Noun-anchored: a
  // determiner plus an attention noun must come *before* the verb phrase, so the legitimate
  // form that puts its object after the verb stays clean ("I keep coming back to exit-voice
  // because it predicts who quits" — the reason clause is not reachable by regex, so the
  // bare form is left to judgment). (2) Sentence-start lookbehind, so mid-sentence uses that
  // are doing real work don't fire ("there is one part I keep coming back to when I review
  // these"). (3) A colon or copula must follow, so the frame is actually introducing
  // something ("the line I keep coming back to in rehearsal was hard to deliver" is left
  // alone). `['’]?` covers the curly apostrophe, common in this register.
  //
  // Bare first-person idioms ("I can't stop thinking about it," "rattling around in my
  // head") are deliberately not here: they are the same instinct but also ordinary personal
  // writing, and one signal alone is noise under the cluster rule in preserve.md. They live
  // in banned-structures.md §8 as a judgment call.
  /(?<=(?:^|[.!?]|\n)\s*)(?:the|that|this)\s+(?:one\s+)?(?:line|quote|bit|part|passage|sentence|idea|point|framing|comment)\s+(?:that\s+)?i\s+(?:keep\s+(?:coming\s+back\s+to|thinking\s+about)|(?:can['’]?t|cannot)\s+stop\s+thinking\s+about)\s*(?::|\bis\b|\bwas\b)/gi,
  /\bin\s+conclusion\b/gi,
  /\bin\s+summary\b/gi,
  /\bat\s+the\s+end\s+of\s+the\s+day\b/gi,
  /\bthe\s+bottom\s+line\s+is\b/gi,
];

// Self-announcing opener: the text promises what it is about to do instead of doing it ("In
// this article, I will walk through…", "This post explores…"). Delete the frame and start on
// the first real sentence; nothing is lost. banned-structures.md §8 already lists "In this
// article, I will" under signposting, but no pattern above could see it.
//
// Two shapes, both anchored to the start of a sentence so a mid-sentence reference to a piece
// of writing ("as I said in this post, we will ship Friday") stays clean:
//   1. "In this <piece>, I/we <plan>": a first-person subject plus a future or plan verb.
//   2. "This <piece> (will) <explore-verb>": the piece itself as the subject of a survey verb.
// The piece nouns are the blog and essay register only. "paper", "report", "chapter", and
// "section" are left out, because "In this paper, we propose…" is the fixed convention of
// academic abstracts, not throat-clearing. "cover" is left out of both verb lists, because
// "This guide covers only the hosted version" is a scope statement the reader needs. Skipped in technical context, where "In this guide,
// we'll install…" and "This tutorial walks you through…" are how docs orient the reader.
const SELF_ANNOUNCE_PIECE = '(?:blog\\s+)?(?:article|post|guide|piece|essay|tutorial|write-?up|newsletter|thread|video|episode)';
const SELF_ANNOUNCE = [
  new RegExp(
    '(?<=(?:^|[.!?]|\\n)\\s*)in\\s+(?:this|today[\'’]?s)\\s+' + SELF_ANNOUNCE_PIECE + '\\s*,?\\s+(?:i|we)'
      + '(?:[\'’](?:ll|m\\s+going\\s+to|re\\s+going\\s+to)|\\s+(?:will|am\\s+going\\s+to|are\\s+going\\s+to|want\\s+to|aim\\s+to|hope\\s+to|explore|discuss|examine|unpack|look\\s+at|take\\s+a\\s+(?:closer\\s+|deep\\s+|deeper\\s+)?look|walk\\s+(?:you\\s+)?through|break\\s+down|dive\\s+into|delve\\s+into))\\b',
    'gi',
  ),
  new RegExp(
    '(?<=(?:^|[.!?]|\\n)\\s*)this\\s+' + SELF_ANNOUNCE_PIECE + '\\s+(?:will\\s+|aims\\s+to\\s+|seeks\\s+to\\s+)?'
      + '(?:explores?|examines?|discuss(?:es)?|unpacks?|delves?\\s+into|dives?\\s+into|walks?\\s+(?:you\\s+)?through|breaks?\\s+down|takes?\\s+a\\s+(?:closer\\s+|deep\\s+|deeper\\s+)?look)\\b',
    'gi',
  ),
];

const SIGNIFICANCE = [
  /\bmarking\s+a\s+(?:pivotal|significant|major)\s+(?:moment|milestone)\b/gi,
  /\bsetting\s+the\s+stage\s+for\b/gi,
  /\bfar[-\s]reaching\s+implications\b/gi,
  /\ba\s+watershed\s+moment\b/gi,
  /\bushering\s+in\s+a\s+new\s+era\b/gi,
  /\ba\s+testament\s+to\b/gi,
  // Finite forms of the same move. The participial clause below needs a comma; these carry the
  // inflation as the main verb of the sentence, with a scope word doing the inflating.
  //   "The office forms part of the wider history of women's participation in public life."
  //   "His work reflected the growing influence of regional personalities."
  // Both are gated twice. "forms part of" needs "wider / broader / larger" plus an abstract
  // noun, so "forms part of the Ashdown Forest" and "forms part of the wider estate" stay clean.
  // "reflects / reflected" needs a scope adjective before an importance noun, so "the mirror
  // reflected the growing crowd" stays clean, and so does "this finding reflects the importance
  // of early detection", which is how medical writing states a result. That bare form is a
  // judgment call in banned-structures.md §9. "reflecting" is left out so this cannot
  // double-count the participial clause.
  /\bforms?\s+part\s+of\s+(?:the|a)\s+(?:wider|broader|larger)\s+(?:history|story|narrative|tradition|movement|context|trend|pattern|conversation|discussion|debate|landscape|picture|effort|shift|legacy|heritage)\b/gi,
  /\breflect(?:s|ed)\s+(?:the|its|their|a)\s+(?:growing|broader|wider|increasing|enduring|continued|ongoing|evolving|changing|larger|rising)\s+(?:importance|significance|influence|role|interest|appeal|shift|trend|recognition|popularity|demand|awareness|emphasis|focus|commitment|relevance)\b/gi,
  // The online-presence filler: a sentence that credits the subject with having accounts.
  //   "The club maintains an active digital presence to engage supporters."
  //   "The society also maintains a social media presence."
  // It says nothing a reader can use (which platform, how many followers, what was posted) and
  // exists to make a thin subject look established. Only the third-person finite verb counts, so
  // advice to the reader ("you should maintain an active social media presence") and the
  // infinitive stay clean, as does "maintained a web page for the choir", where the object is a
  // thing rather than a presence.
  /\bmaintain(?:s|ed)\s+(?:an?\s+)?(?:(?:strong|active|robust|significant|growing|notable|modest|limited|consistent)\s+)?(?:digital|online|social\s+media|web)\s+(?:presence|footprint)\b/gi,
];

// The productive form of significance inflation. The six literals above are fixed phrases; the
// commoner shape is generative — finish a factual sentence, add a comma, then append a present
// participle that tells the reader what the fact meant.
//
//   The company opened its Lisbon office in 2019, showcasing the strength of the local market.
//
// Delete the clause and no information is lost, which is what separates it from reporting. It
// is invisible to a phrase list because the participle and the object vary freely, so this
// matches the construction instead.
//
// Three parts must all agree before it fires:
//   1. A leading comma. The clause has to be commentary appended to an already-complete
//      sentence, which is the tell. This one guard removes the entire class of ordinary
//      main-verb uses, where the same verb and object are the point rather than a coda:
//      "The report highlights the importance of testing" and "This demonstrates the value of
//      early review" carry no comma and stay clean.
//   2. A participle from the significance-verb set. "marking" is deliberately absent so this
//      cannot double-count against the "marking a pivotal moment" literal above.
//   3. A determiner plus an abstract significance noun as the object, with one optional
//      adjective in between ("the strategic importance", "a greater understanding"). Requiring
//      the abstract object keeps concrete ones out — ", reflecting the light off the water"
//      and ", demonstrating the new keyboard shortcut" are not this tell.
//
// The reported-speech carve-out is scoped to the sentence (see SIGNIFICANCE_CLAUSE_EXEMPT),
// because the disqualifying context is the subject and sits too far away for a lookaround.
const SIGNIFICANCE_CLAUSE = [
  /,\s+(?:showcasing|underscoring|underlining|highlighting|emphasi[sz]ing|demonstrating|illustrating|exemplifying|embodying|reflecting|signal(?:l)?ing|cementing|solidifying|reinforcing|affirming|reaffirming|capturing|epitomi[sz]ing|fostering)\s+(?:the|its|their|his|her|our|a|an)\s+(?:[a-z]+(?:er|est|ing|ive|al|ic|ful|ous|ary|able)?\s+)?(?:importance|significance|role|legacy|impact|influence|value|contributions?|commitment|dedication|potential|power|breadth|depth|scale|scope|complexity|diversity|richness|resilience|versatility|durability|strengths?|appeal|popularity|relevance|prominence|stature|appetite|ties|bonds|partnerships?|relationships?|tradition|heritage|history|understanding|awareness|need|spirit|essence|ethos|character|shift|evolution|transformation|growth|rise)\b/gi,
];

// The "despite challenges" formula. A model writing about a place, company, or person closes
// with a stock two-step: concede that the subject "faces challenges", then wave them away with
// "Despite these challenges, X continues to thrive." Neither sentence names a challenge. Two
// shapes, both pinned to the word "challenges", which is where the formula lives:
//   1. Praise-then-concede in one sentence: "Despite its rich history, the town faces several
//      challenges." The possessive after "despite" is the guard: "Despite the rain, the match
//      faced delays" has no possessive and no "challenges" and stays clean.
//   2. The upbeat pivot: "Despite these challenges, the festival continues to thrive." It needs
//      a demonstrative or possessive before "challenges" and a persistence verb after the
//      comma. "Despite these setbacks, the team won" and "Despite these challenges, the bill
//      failed" stay clean.
// One character of a sentence, allowing a wrapped line but not a paragraph break or list item.
const SENTENCE_CHAR = String.raw`(?:[^.!?;\n]|\n(?![ \t]*(?:[-*+>]|\d+[.)])\s|[ \t]*\n))`;
const CHALLENGES_FORMULA = [
  new RegExp(String.raw`\bdespite\s+(?:its|their|his|her|our)\s+${SENTENCE_CHAR}{1,120}?,\s+${SENTENCE_CHAR}{0,80}?\b(?:faces?|faced|facing|encounters?|confronts?)\s+(?:(?:a\s+number\s+of|several|numerous|many|various|significant|serious|considerable|ongoing|unique|its\s+(?:own\s+)?share\s+of|some|a\s+range\s+of)\s+)*challenges\b`, 'gi'),
  new RegExp(String.raw`\bdespite\s+(?:these|those|such|its|their|the(?:se)?\s+(?:many|numerous|various|ongoing|recent))\s+(?:[a-z]+\s+)?challenges\s*,\s+${SENTENCE_CHAR}{1,80}?\b(?:continues?\s+to|continued\s+to|remains?|remained|has\s+(?:continued|remained|managed)|is\s+poised|stands?\s+as|endures?|perseveres?|thrives?)\b`, 'gi'),
];

// The "shaped discussions" formula. A model places its subject inside a debate on some other,
// larger topic: "The phenomenon has generated debate about authenticity, consent, and the
// psychological effects of X", "contributed to wider discussions about marriage", "raising
// philosophical questions about identity". Nobody is named as arguing anything anywhere; the
// subject just gets credit for a conversation. Two shapes, both needing an influence verb, a
// discussion noun, and a topic preposition:
//   1. Perfect aspect, any modifier or none: "has sparked conversations about", "have shaped
//      emerging policy discussions about", "continues to shape conversations around".
//   2. Any tense, but with a scope or register adjective on the noun: "prompted broader
//      reflection on", "raising philosophical questions about", "remained part of debates
//      about". The adjective is what separates these from reporting; "raised questions about
//      the invoice" has none and stays clean.
// One guard on both: the topic may not open with an interrogative. "Sparked debate over
// whether the law applies" poses a question a reader can follow; the formula names abstract
// nouns instead.
const DISC_NOUN = String.raw`(?:debates?|discussions?|conversations?|dialogues?|discourse|reflections?|questions)`;
const DISC_PREP = String.raw`(?:about|on|around|over|surrounding|regarding|concerning)\b(?!\s+(?:whether|how|if|what|why|who|which|where)\b)`;
const DISC_DET = String.raw`(?:(?:the|a|an|its|their|much|some|new|fresh|further|considerable)\s+)?`;
const DISC_ADJ = String.raw`(?:broader|wider|larger|emerging|ongoing|growing|renewed|continuing|contemporary|critical|important|meaningful|significant|scholarly|academic|public|policy|cultural|political|social|ethical|philosophical|legal|moral|global|national|international)`;
const DISC_VERB = String.raw`(?:shaped?|shapes|shaping|sparked|sparks|sparking|(?:re)?ignited|(?:re)?igniting|fuel(?:l)?(?:ed|ing)|generated|generates|generating|prompted|prompts|prompting|triggered|triggering|stimulated|stimulating|informed|influenced|provoked|inspired|opened\s+up|contributed\s+to|contributing\s+to|fed\s+into|feeding\s+into|entered|(?:became|become|becoming|remained|remains|remain|formed|forms|form|forming|been)\s+(?:a\s+)?(?:central\s+)?part\s+of|situated\s+(?:with)?in)`;
const DISC_VERB_B = String.raw`(?:${DISC_VERB}|raised|raises|raising|posed|poses|posing|invited|inviting)`;
const DISCUSSION_FORMULA = [
  new RegExp(String.raw`\b(?:has|have|had|having|continues?\s+to|continued\s+to)\s+(?:also\s+|since\s+|long\s+|increasingly\s+)?${DISC_VERB}\s+${DISC_DET}(?:${DISC_ADJ}\s+){0,2}${DISC_NOUN}\s+${DISC_PREP}`, 'gi'),
  new RegExp(String.raw`\b${DISC_VERB_B}\s+${DISC_DET}(?:${DISC_ADJ}\s+)?(?:broader|wider|larger|emerging|ongoing|growing|renewed|philosophical|scholarly|academic|ethical|moral)\s+(?:${DISC_ADJ}\s+)?${DISC_NOUN}\s+${DISC_PREP}`, 'gi'),
  // 3. The "part of debates about" idiom, any tense, with no determiner on the noun. "Is part
  //    of the discussion about the budget" keeps its determiner and stays clean.
  new RegExp(String.raw`\b(?:became|become|becoming|remained|remains|remain|formed|forms|form|forming|is|are|was|were|been)\s+(?:a\s+)?(?:central\s+)?part\s+of\s+(?:${DISC_ADJ}\s+){0,2}${DISC_NOUN}\s+${DISC_PREP}`, 'gi'),
];

// Sentence-scope carve-out for SIGNIFICANCE_CLAUSE. When the subject is a person speaking, the
// participle reports something they actually did rather than editorialising: "She spoke for an
// hour, emphasising the importance of testing" is accurate. The speech verb that licenses the
// clause sits at the head of the sentence, out of reach of a lookaround, so it is matched
// against the whole sentence the way VAGUE_RELATION_EXEMPT is.
const SIGNIFICANCE_CLAUSE_EXEMPT = [
  /\b(?:said|says|told|tells|spoke|speaks|speaking|wrote|writes|argued|argues|added|adds|noted|notes|testified|testifies|announced|announces|declared|declares|explained|explains|replied|replies|asked|asks|warned|warns|urged|urges|speech|statement|interview|remarks|testimony|address|keynote|briefing|press\s+conference)\b/i,
];

const VAGUE_ATTRIBUTION = [
  /\bexperts?\s+(?:say|agree|argue|believe|note)\b/gi,
  /\bstudies\s+show\b/gi,
  /\bit\s+is\s+widely\s+(?:believed|known|accepted)\b/gi,
  /\bobservers\s+(?:note|say|cite)\b/gi,
  /\bindustry\s+reports?\s+(?:suggest|show|indicate)\b/gi,
  // Vague third-party / independent-validation claims: credibility borrowed from an unnamed
  // external test or analyst. Specifically attributed, checkable validation ("on Stanford's
  // HELM leaderboard…", "audited by …") names the source before the verb and won't match.
  /\banalysts?\s+(?:say|agree|argue|believe|note|predict)\b/gi,
  /\b(?:independent|third[-\s]party)\s+(?:testing|tests?|research|benchmarks?|analysis|audits?)\s+(?:confirm|confirms|show|shows|indicate|indicates|suggest|suggests|find|finds)\b/gi,
];

// Vague relational indirection. Where vague-attribution hides *who* said something, this hides
// *how two things relate*: the model knows a link exists but not what kind, so it reaches for
// an abstract connector instead of the plain word that would name the relationship — of, for,
// by, made by, used in, caused by, works at, founded. "He is associated with the orchestra"
// leaves the reader unable to tell whether he founded it, conducts it, or plays in it.
//
// Two shapes, kept separate because they need different guards:
//   1. The prepositional connector: "in connection with", "in association with".
//   2. The copular form: "is/was/has been associated with", with an optional degree adverb
//      ("widely/closely/principally associated with"), which is where this most often
//      compounds with buzzspeak.
//
// The copular restriction is itself the main false-positive guard for shape 2. The commonest
// legitimate use of "associated with" is post-nominal and has no copula in front of it — "the
// costs associated with maintenance", "the risks associated with the change", "the data
// associated with this key" — and none of those match. Sentence-scope guards for the rest live
// in the scan loop (see VAGUE_RELATION_EXEMPT), because the disqualifying context sits too far
// from the phrase for a lookaround to reach it.
const VAGUE_RELATION = [
  /\bin\s+connection\s+with\b/gi,
  /\bin\s+association\s+with\b/gi,
  /\b(?:is|are|was|were|been|being|becomes?|became|remains?|remained)\s+(?:(?:widely|closely|principally|primarily|mainly|chiefly|particularly|commonly|often|frequently|generally|traditionally|historically|strongly|variously|sometimes|typically|long)\s+)?associated\s+with\b/gi,
];

// Sentence-scope carve-outs for VAGUE_RELATION. Each is a register where the phrase is a term
// of art carrying real meaning, not a hedge standing in for a relationship the writer could
// name.
const VAGUE_RELATION_EXEMPT = [
  // Criminal-justice reporting. "Arrested in connection with the robbery" is precise *because*
  // the connection is not yet established — naming it would assert guilt the reporter cannot.
  /\b(?:arrest(?:ed|s)?|charg(?:ed|es)|detain(?:ed|ing)?|question(?:ed|ing)|convict(?:ed|ion)|indict(?:ed|ment)|sentenc(?:ed|ing)|prosecut(?:ed|ion)|custody|suspect(?:ed|s)?|warrant|police|officers?|court|trial|alleged(?:ly)?|homicide|murder|robbery|burglary|assault|fraud|manslaughter)\b/i,
  // Statistics and epidemiology, where "associated with" is the correct term for a measured
  // correlation and deliberately stops short of claiming cause.
  /\b(?:risk|odds|hazard|ratio|incidence|prevalence|mortality|morbidity|correlat(?:ed|ion)|regression|cohort|confidence\s+interval|statistically|significance|p\s*[<=>]|\bCI\b)\b/i,
];

// Production/credit-line idiom: "presented in association with the BBC" is a fixed term for
// co-production, not vagueness. Adjacency is required — the credit verb must sit immediately
// before the phrase — so the AI shape stays caught when the same verb appears elsewhere in the
// sentence ("the concerts were organised in connection with the anniversary").
const VAGUE_RELATION_CREDIT = /\b(?:presented|produced|co-produced|published|released|broadcast|distributed|performed|staged|filmed)\s+in\s+association\s+with\b/i;

const CHATBOT = [
  /\bgreat\s+question\b/gi,
  /\byou'?re\s+absolutely\s+right\b/gi,
  /\bcertainly[!,]/gi,
  /\bi'?d\s+be\s+happy\s+to\b/gi,
  /\bi\s+hope\s+this\s+helps\b/gi,
  /\blet\s+me\s+know\s+if\s+you'?d\s+like\b/gi,
  /\bwould\s+you\s+like\s+me\s+to\b/gi,
];

const CUTOFF = [
  /\bas\s+of\s+my\s+last\s+(?:update|training)\b/gi,
  /\bi\s+(?:do\s+not|don'?t)\s+have\s+(?:real[-\s]time\s+)?access\b/gi,
  /\bmy\s+(?:knowledge|training)\s+cutoff\b/gi,
];

// Source-availability disclaimers. CUTOFF above is the training-date version of the habit; an
// assistant that searches the web or reads uploaded files hedges about its sources instead:
// "While specific details are limited…", "…in the provided sources", "Based on the available
// search results…". Each shape carries a guard that keeps the human spelling of the same idea
// clean. The gaps between words may cross a hard-wrapped line but not a blank line or the start
// of a list item, so one bullet can't borrow its subject from the bullet above.
const SOURCE_DISCLAIMER = [
  // Fronted concession about missing detail. The adjective is required, so news copy's
  // "Details are limited" and "While further details are limited, police said" stay clean.
  /\b(?:while|although|though)\s+(?:specific|detailed|precise)\s+(?:details|information|specifics)\b(?:[^.!?;\n]|\n(?![ \t]*(?:[-*+>]|\d+[.)])\s|[ \t]*\n)){0,60}?\b(?:is|are|remain|remains)\s+(?:limited|scarce|sparse)\b/gi,
  // Material handed to the assistant. "provided" or "supplied" is required: "from the available
  // sources, it appears" is a historian's hedge and is left to judgment.
  /\b(?:in|from|within|across|based\s+on)\s+(?:the\s+)?(?:provided|supplied)\s+(?:sources|documents|materials|search\s+results|context|excerpts?)\b/gi,
  // The assistant's own search. "based on" / "according to", or "available", is required, so
  // "your page ranks higher in the search results" stays clean.
  /\b(?:based\s+on|according\s+to)\s+(?:the\s+|my\s+)?(?:available\s+)?search\s+results\b/gi,
  /\bin\s+the\s+available\s+search\s+results\b/gi,
  // An information noun followed by "not widely documented / available". The noun must come
  // first and only these two participles count, so "Financial details were not publicly
  // disclosed" (deal reporting) and "the drug is not widely available in rural areas" stay clean.
  /\b(?:details|information|specifics|records)\b(?:[^.!?;\n]|\n(?![ \t]*(?:[-*+>]|\d+[.)])\s|[ \t]*\n)){0,60}?\bnot\s+widely\s+(?:documented|available)\b/gi,
];

// Source-usage warning: the text tells the reader how to take a claim instead of reporting what
// the sources say ("Claims that he painted the ceiling should be treated as local tradition
// rather than as documented fact"). A claim-type subject is required, and the scan loop skips
// it in technical context, where "errors should be treated as values rather than exceptions" is
// ordinary API advice.
const SOURCE_USAGE_WARNING =
  /\b(?:claims?|accounts?|stories|legends?|traditions?|attributions?|anecdotes?)\b(?:[^.!?;\n]|\n(?![ \t]*(?:[-*+>]|\d+[.)])\s|[ \t]*\n)){0,60}?\bshould\s+be\s+(?:treated|read|regarded|viewed|understood|taken)\s+as\s+(?:[^.!?;\n]|\n(?![ \t]*(?:[-*+>]|\d+[.)])\s|[ \t]*\n)){1,60}?\s+rather\s+than\b/gi;

// Unfilled template slots. The bracket shapes overlap ("[Your Name]" fits the first two), so
// scan() keeps one hit per bracket. A bracket followed by "(" or "[" is Markdown link text
// ("[Project Website](https://…)"), and one followed by ": url" is a reference definition;
// both are filled, so the guard skips them. Square brackets in people's writing are mostly
// short lowercase quote edits ("[the mayor] said", "[sic]") and citation numbers, which none
// of these shapes match. "[need: real figure]" is the skill's own marked gap and stays clean.
const PLACEHOLDER_END = '\\](?!\\(|\\[|:\\s*(?:https?:|\\/|#|<))';
const PLACEHOLDER = [
  // A ticked task-list box ("- [x] Ship the build") is a checkbox, not a blank "[X]".
  new RegExp('(?<!^[ \\t]*(?:[-*+]|\\d+[.)])[ \\t]+)\\[(?:your\\s+name|company|insert[^\\]]*|name|date|x+)' + PLACEHOLDER_END, 'gim'),
  // "[Your Email Address]", "[your company's website]": the reader's own detail, left blank.
  new RegExp('\\[your\\s+[a-z][a-z\'’-]*(?:\\s+[a-z][a-z\'’-]*){0,4}' + PLACEHOLDER_END, 'gi'),
  // A Title Case label ending in a form-field noun, with an optional index: "[Company Name]",
  // "[Recipient's Name]", "[Article Title 1]", "[Join Date]". Labels that offer a choice or
  // name a part keep a lowercase joiner ("[Award or Recognition Title]", "[Phone or Email]",
  // "[Name of Contact Person]"), and list slots take the plural ("[Social Media Profiles]").
  // Case-sensitive on purpose, so a lowercase quote edit such as "[the date]" stays clean.
  new RegExp('\\[(?:[A-Z][A-Za-z\'’-]*\\s+(?:(?:or|and|of|for|&)\\s+)?){0,4}' +
    '(?:Name|Title|Email|E-mail|Address(?:es)?|Phone|Number|Date|URL|Link|Website|Profile)s?(?:\\s+\\d{1,2})?' +
    '(?:\\s+(?:or|and|of|for)\\s+[A-Z][A-Za-z\'’-]*(?:\\s+[A-Z][A-Za-z\'’-]*){0,3})?' + PLACEHOLDER_END, 'g'),
  // An instruction to the writer instead of the text: "[brief reason]", "[specific area]",
  // "[List any notable milestones]". A verb alone ("[add]") is not enough.
  new RegExp('\\[(?:(?:brief|short|specific|relevant)\\s+[a-z][^\\]\\n]{0,60}|(?:add|describe|list|mention|include|enter)\\s+(?:a|an|any|the|your|one|two|three|some|more|relevant|specific|brief)\\b[^\\]\\n]{0,80})' + PLACEHOLDER_END, 'gi'),
  /\b20\d{2}-XX-XX\b/gi,
  /\bTODO\b/g,
];

// Short words Title Case leaves lowercase (articles, coordinating conjunctions, short
// prepositions). Used to tell a lowercase token that is evidence of sentence case apart from
// one that is just how Title Case spells a function word.
const TITLE_FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'nor', 'but', 'so', 'yet',
  'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'off',
  'on', 'over', 'per', 'to', 'up', 'via', 'vs', 'with',
]);

const CITATION_LEAK = [
  /\bcite[​‌‍]?turn\d+\w*/gi,
  /\boai_citation\b/gi,
  /utm_source=chatgpt\.com/gi,
  // The inline-reference wrapper left in pasted text (":contentReference[oaicite:1]{index=1}")
  // and its bare "oaicite" token. The oai_citation rule above only catches the underscore
  // spelling, so the far more common colon form slipped through.
  /:contentReference\[/gi,
  /\boaicite\b/gi,
  // A file-upload host name left behind in a pasted source URL — a dead giveaway that the
  // surrounding text was copied out of an assistant that had attached the file.
  /\bppl-ai-file-upload\b/gi,
  // Leaked citation-card render tokens.
  /\bgrok_(?:card|render_citation_card_json)\b/gi,
  // Inline citation/span markers: "[cite: 3]", "[cite_start]", and the paired
  // "[span_2](start_span)" / "[span_2](end_span)" wrappers. The bracket/paren punctuation is
  // required so a plain "cite" or "span" in ordinary prose is never touched, and so the ML
  // sense of a token "span" stays clean unless it carries the leaked "](start_span)" shape.
  /\[cite[:_]/gi,
  /\]\((?:start|end)_span\)/gi,
];

// ---------------------------------------------------------------------------
// Normalization: undo common bypass tricks. Their presence is corroborating evidence.
// ---------------------------------------------------------------------------

const HOMOGLYPHS = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c',
  'х': 'x', 'у': 'y', 'і': 'i', 'ο': 'o',
};

// A bypass is a character planted inside a Latin word to break a match: "del<ZWSP>ve", or
// "delve" spelled with a Cyrillic "е". Position is the whole test. The same characters turn up
// in honest text all the time: a zero-width joiner holds a compound emoji together, a
// byte-order mark opens a file saved by a Windows editor, and a Russian or Greek word is made
// of the very letters in the table above. None of those sit between Latin letters, so none of
// them count.
const ZERO_WIDTH = /[​‌‍⁠﻿]/;
const ANY_LETTER = /\p{L}/u;
const LATIN_LETTER = /[A-Za-zÀ-ÖØ-öø-ɏ]/;
const latinish = (ch) => LATIN_LETTER.test(ch) || Boolean(HOMOGLYPHS[ch]);

function normalize(text) {
  let flags = 0;

  // Zero-width characters are always stripped, so they can never split a match. A run counts
  // as a bypass only with a letter on both sides. U+200C and U+200D are ordinary spelling in
  // Persian and several Indic scripts, so those two also need a Latin letter (or a look-alike
  // of one) beside them.
  let stripped = '';
  let i = 0;
  while (i < text.length) {
    if (!ZERO_WIDTH.test(text[i])) { stripped += text[i]; i += 1; continue; }
    let end = i;
    while (end < text.length && ZERO_WIDTH.test(text[end])) end += 1;
    const left = i > 0 ? text[i - 1] : '';
    const right = end < text.length ? text[end] : '';
    if (left && right && ANY_LETTER.test(left) && ANY_LETTER.test(right)) {
      const besideLatin = latinish(left) || latinish(right);
      for (let k = i; k < end; k += 1) {
        const joiner = text[k] === '‌' || text[k] === '‍';
        if (!joiner || besideLatin) flags |= 1;
      }
    }
    i = end;
  }

  // A look-alike letter is mapped back, and counted, only when its word also holds a Latin
  // letter. A word written wholly in Cyrillic or Greek is left as the author wrote it.
  const mapped = stripped.replace(/\p{L}+/gu, (word) => {
    if (!LATIN_LETTER.test(word)) return word;
    let out = '';
    for (const ch of word) {
      if (HOMOGLYPHS[ch]) { out += HOMOGLYPHS[ch]; flags |= 2; }
      else out += ch;
    }
    return out;
  });
  return { text: mapped, bypassFlags: flags };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function words(text) {
  return (text.toLowerCase().match(/[a-z][a-z'-]*/g) || []);
}

function sentences(text) {
  return text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
}

function paragraphs(text) {
  return text.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
}

// The sentence containing `index`, for rules whose false-positive guard is a property of the
// surrounding sentence rather than of the matched phrase. Boundaries are the nearest sentence
// punctuation or blank line on either side; unlike `sentences()` this keeps offsets intact, so
// it can be called with a match index straight from a regex.
function sentenceAt(text, index) {
  const before = text.slice(0, index);
  const start = Math.max(0, before.search(/[.!?\n][^.!?\n]*$/) + 1);
  const after = text.slice(index);
  const rel = after.search(/[.!?\n]/);
  return text.slice(start, rel === -1 ? text.length : index + rel + 1);
}

// strip fenced code blocks and inline code so we don't scan code as prose
function stripCode(text) {
  return text
    .replace(/```[\s\S]*?```/g, (m) => '\n'.repeat((m.match(/\n/g) || []).length))
    .replace(/`[^`]*`/g, ' ');
}

// ---------------------------------------------------------------------------
// Core scan
// ---------------------------------------------------------------------------

function scan(rawText, options = {}) {
  const context = ['general', 'technical', 'marketing', 'personal'].includes(options.context)
    ? options.context
    : 'general';

  const norm = normalize(String(rawText == null ? '' : rawText));
  const original = norm.text;
  const text = stripCode(original);
  const wordList = words(text);
  const wordCount = wordList.length;

  if (wordCount < 10) {
    return {
      score: 0, label: 'Too short to score', issues: [], wordCount,
      bypassFlags: norm.bypassFlags, context,
    };
  }

  const issues = [];
  const add = (type, matchText, index, suggestion) => {
    const sev = severityFor(type);
    issues.push({
      type,
      label: TYPE_LABELS[type],
      text: matchText.trim().slice(0, 80),
      severity: sev,
      severityLabel: SEVERITY_LABELS[sev],
      suggestion: suggestion || '',
      line: index >= 0 ? lineOf(original, index) : null,
    });
  };

  // --- Tier 1 words (always) ---
  for (const [word, repl] of Object.entries(TIER1)) {
    const re = new RegExp('\\b' + word.replace(/-/g, '[-]') + '\\b', 'gi');
    let m;
    while ((m = re.exec(text))) add('tier1', m[0], m.index, repl);
  }
  for (const [re, repl] of TIER1_PHRASES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) add('tier1', m[0], m.index, repl);
  }

  // --- Tier 2 (cluster: 2+ distinct in a paragraph) ---
  let offset = 0;
  for (const para of original.split(/(\n\s*\n)/)) {
    if (/^\s*$/.test(para)) { offset += para.length; continue; }
    const pl = stripCode(para);
    const found = [];
    for (const word of TIER2) {
      const re = new RegExp('\\b' + word.replace(/-/g, '[-]') + '\\b', 'gi');
      let m;
      while ((m = re.exec(pl))) found.push({ word, text: m[0], index: offset + m.index });
    }
    const distinct = new Set(found.map((f) => f.word));
    if (distinct.size >= 2) {
      for (const f of found) add('tier2-cluster', f.text, f.index, 'cluster of buzzwords — cut or vary');
    }
    offset += para.length;
  }

  // --- Tier 3 (density across whole text) ---
  const threshold = Math.max(3, Math.ceil(wordCount * 0.03));
  const tier3Hits = [];
  for (const word of TIER3) {
    const re = new RegExp('\\b' + word.replace(/-/g, '[-]') + '\\b', 'gi');
    let m;
    while ((m = re.exec(text))) tier3Hits.push({ text: m[0], index: m.index });
  }
  if (tier3Hits.length >= threshold) {
    for (const h of tier3Hits) add('tier3-density', h.text, h.index, 'overused intensifier — thin these out');
  }

  // --- Regex-based structure detectors ---
  const runSet = (set, type, suggestion) => {
    for (const re of set) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) add(type, m[0], m.index, suggestion);
    }
  };
  // Reframe / negative parallelism. Collect matches from every pattern, then keep only
  // non-overlapping spans so the joined and split patterns can't both count one sentence.
  // Skip factual/numeric corrections — "X is not 12 MB, it is 12 GB" and "not Tuesday, it
  // is Thursday" are allowed contrasts, not rhetorical reframes.
  {
    const FACTUAL = /\d|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december)\b/i;
    const hits = [];
    for (const re of REFRAME) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (FACTUAL.test(m[0])) continue;
        hits.push({ text: m[0], index: m.index, end: m.index + m[0].length });
      }
    }
    if (context !== 'technical') {
      STRAWMAN_OPENER.lastIndex = 0;
      let m;
      while ((m = STRAWMAN_OPENER.exec(text))) {
        hits.push({ text: m[0], index: m.index, end: m.index + m[0].length });
      }
    }
    hits.sort((a, b) => a.index - b.index);
    let lastEnd = -1;
    for (const h of hits) {
      if (h.index < lastEnd) continue;
      add('reframe', h.text, h.index, 'delete the rejected half; state the surviving claim');
      lastEnd = h.end;
    }
  }
  runSet(DEAD_OPENINGS, 'dead-opening', 'cut the throat-clearing');
  if (context !== 'technical') {
    runSet(SELF_ANNOUNCE, 'dead-opening', 'cut the announcement and start on the first real sentence');
  }
  runSet(SIGNIFICANCE, 'significance-inflation', 'show it, do not announce it');

  // Trailing participial significance clause. Guarded on the sentence rather than the phrase:
  // what makes ", emphasising the importance of testing" legitimate is a speaking subject at
  // the head of the sentence, which a lookaround can't reach.
  for (const re of SIGNIFICANCE_CLAUSE) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const sentence = sentenceAt(text, m.index);
      if (SIGNIFICANCE_CLAUSE_EXEMPT.some((g) => g.test(sentence))) continue;
      add('significance-inflation', m[0], m.index, 'cut the clause — the fact carries its own weight');
    }
  }

  runSet(CHALLENGES_FORMULA, 'challenges-formula', 'name the actual problem and what came of it, or cut both sentences');
  // Shaped-discussions formula. The perfect-aspect and scope-adjective shapes overlap on a
  // sentence like "have shaped emerging policy discussions about", so keep the longest
  // non-overlapping span and count the sentence once.
  {
    const found = [];
    for (const re of DISCUSSION_FORMULA) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) found.push({ text: m[0], start: m.index, end: m.index + m[0].length });
    }
    found.sort((a, b) => a.start - b.start || b.end - a.end);
    let lastEnd = -1;
    for (const h of found) {
      if (h.start < lastEnd) continue;
      add('discussion-formula', h.text, h.start, 'say who argued what and where, or cut the sentence');
      lastEnd = h.end;
    }
  }

  runSet(VAGUE_ATTRIBUTION, 'vague-attribution', 'name the source or drop the claim');

  // Vague relational indirection. Guarded on the sentence rather than the phrase: the context
  // that makes "in connection with" or "associated with" legitimate (a police report, a
  // regression result) is a whole-sentence property, and a lookaround can't reach it.
  {
    for (const re of VAGUE_RELATION) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const sentence = sentenceAt(text, m.index);
        if (VAGUE_RELATION_EXEMPT.some((g) => g.test(sentence))) continue;
        if (VAGUE_RELATION_CREDIT.test(text.slice(Math.max(0, m.index - 20), m.index + m[0].length))) continue;
        add('vague-relation', m[0], m.index, 'name the relationship — of, for, by, made by, used in, caused by');
      }
    }
  }
  runSet(CHATBOT, 'chatbot-artifact', 'remove assistant chatter');
  runSet(CUTOFF, 'cutoff-disclaimer', 'remove disclaimer');
  // Source-availability disclaimers. One sentence can hold two shapes ("Information is not
  // widely available in the provided sources"), so each sentence counts once.
  {
    const sets = [[SOURCE_DISCLAIMER, 'state what the source shows, name the gap plainly, or cut the sentence']];
    if (context !== 'technical') {
      sets.push([[SOURCE_USAGE_WARNING], 'report what the sources say about the claim instead of telling the reader how to take it']);
    }
    const hits = [];
    for (const [set, suggestion] of sets) {
      for (const re of set) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) hits.push({ text: m[0], index: m.index, end: m.index + m[0].length, suggestion });
      }
    }
    hits.sort((a, b) => a.index - b.index);
    let lastEnd = -1;
    for (const h of hits) {
      if (h.index < lastEnd) continue;
      add('source-disclaimer', h.text, h.index, h.suggestion);
      const rel = text.slice(h.end).search(/[.!?\n]/);
      lastEnd = rel === -1 ? text.length : h.end + rel;
    }
  }
  {
    const seen = new Set();
    for (const re of PLACEHOLDER) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (seen.has(m.index)) continue;
        seen.add(m.index);
        add('placeholder', m[0], m.index, 'fill in or remove');
      }
    }
  }
  runSet(CITATION_LEAK, 'citation-leak', 'strip leaked markup');

  for (const [re, repl] of WEAK_VERBS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) add('weak-verb', m[0], m.index, repl);
  }

  // dead transitions
  for (const t of DEAD_TRANSITIONS) {
    const re = new RegExp('\\b' + t.replace(/\s+/g, '\\s+') + '\\b', 'gi');
    let m;
    while ((m = re.exec(text))) add('dead-transition', m[0], m.index, 'cut or use a plain connector');
  }
  {
    IMPORTANCE_SIGNPOSTS.lastIndex = 0;
    let m;
    while ((m = IMPORTANCE_SIGNPOSTS.exec(text))) {
      add('dead-transition', m[0], m.index, 'cut it; let the point show why it matters');
    }
  }

  // em dashes in prose
  {
    const re = /\s—\s|\s—|—\s|—|\s--\s/g;
    let m;
    while ((m = re.exec(text))) add('em-dash', m[0], m.index, 'period, comma, colon, or parentheses');
  }

  // bullet points with bolded lead-in titles — the colon may sit inside or outside the bold,
  // and a description follows ("- **Speed:** It is fast" / "- **Speed**: it is fast")
  {
    const re = /^[\s>]*[-*+]\s+\*\*[^*\n]+?\*\*:?\s+\S/gm;
    let m;
    while ((m = re.exec(original))) add('bullet-bold-title', m[0], m.index, 'fold into prose or drop the bold label');
  }

  // forced rule of three: "a, b, and c" of single adjectives/short nouns
  {
    const re = /\b(\w+),\s+(\w+),\s+and\s+(\w+)\b/gi;
    // The regex sees only the last three items, so "denial, anger, bargaining, depression, and
    // acceptance" used to flag its tail. Skip the match when another list item comes right
    // before it. An introductory word ("However, speed, cost, and quality") or a number ("In
    // 2020, ...") is not a list item.
    const INTRO = /^(?:\d+|however|today|first|second|third|also|instead|still|yes|no|so|then|now|here|there|overall|meanwhile|again|finally|ultimately|indeed|later|similarly|otherwise|therefore|thus|well|sure|okay|ok|and|but|or|yet|instead)$/i;
    let m;
    while ((m = re.exec(text))) {
      const prev = text.slice(Math.max(0, m.index - 40), m.index).match(/([\w'-]+),\s*$/);
      if (prev && !INTRO.test(prev[1])) continue;
      if ([m[1], m[2], m[3]].every((w) => w.length >= 4 && w.length <= 14)) {
        add('rule-of-three', m[0], m.index, 'vary the count — two, four, or name one proof');
      }
    }
  }

  // hedge stacking — a run of adjacent modality markers, kept only when one is an anchor adverb
  {
    HEDGE_RUN.lastIndex = 0;
    let m;
    while ((m = HEDGE_RUN.exec(text))) {
      if (HEDGE_ANCHOR.test(m[0])) {
        add('hedge-stack', m[0], m.index, 'keep one hedge, or state the claim and its limit');
      }
    }
  }

  // staged emphasis — reader cues, then word-by-word period runs
  {
    STAGED_CUE.lastIndex = 0;
    let m;
    while ((m = STAGED_CUE.exec(text))) {
      add('staged-emphasis', m[0], m.index, 'cut the cue; if the claim needs weight, add the detail that gives it');
    }

    for (const re of STAGED_HOOK) {
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        add('staged-emphasis', m[0], m.index, 'cut the hook and state the claim it was delaying');
      }
    }

    // A run's first token may just be the last word of an ordinary sentence ("The build failed
    // on Linux. Again. Obviously."), so it only counts when a sentence boundary sits right
    // before it. Otherwise it is dropped, and what is left must still hold three one-word
    // sentences, or two when they are lowercase: a lowercase word after a period is never how
    // an ordinary sentence starts, so "every. single. day." is staged even mid-sentence.
    STAGED_RUN.lastIndex = 0;
    while ((m = STAGED_RUN.exec(text))) {
      const tokens = m[0].split(/[ \t]+/).map((t) => t.slice(0, -1));
      if (tokens.some((t) => STAGED_ABBREVIATIONS.has(t.toLowerCase()))) continue;
      let j = m.index - 1;
      while (j >= 0 && (text[j] === ' ' || text[j] === '\t')) j--;
      const initial = j < 0 || /[.!?\n]/.test(text[j]);
      const staged = initial ? tokens : tokens.slice(1);
      const lowercase = staged.every((t) => /^[a-z]/.test(t));
      if (staged.length >= 3 || (staged.length === 2 && lowercase)) {
        // A lowercase run reports its first token too: in "up every. single. day." the word
        // "every" is part of the staged phrase, not the end of an earlier sentence.
        const start = initial || lowercase
          ? m.index
          : m.index + m[0].indexOf(staged[0] + '.', tokens[0].length + 1);
        const matched = text.slice(start, m.index + m[0].length);
        add('staged-emphasis', matched, start, 'write the phrase as one sentence and let the fact carry it');
      }
    }
  }

  // Title Case headings (skip in technical context).
  //
  // Counting capitalized tokens against the whole heading, with one word of slack, got this
  // wrong in both directions: it read a lowercase function word as a vote for sentence case.
  // "The Rise of the Machine Age" spends both slack words on "of" and "the" and scored clean,
  // while "Terms of Service" (three tokens, two capitalized) fell inside the slack and flagged
  // a proper name. Title Case, as AP and Chicago define it, capitalizes content words and
  // lowercases short function words, so the function words carry no signal either way and are
  // set aside before the count.
  if (context !== 'technical') {
    const re = /^#{1,6}\s+(.+)$/gm;
    let m;
    while ((m = re.exec(original))) {
      const heading = m[1].trim();
      const w = heading.split(/\s+/).filter(Boolean);

      // Position 0 is capitalized in Title Case and sentence case alike, so a leading "The"
      // is a content word here rather than a function word.
      // Acronyms (AI, API, CLI, S3, APIs) are set aside with the function words. They are spelled
      // the same way in both cases, so they carry no signal either way. They used to fail the
      // capitalization test below and take the whole heading out of scope, which let "The
      // Future of AI in Production" through while "The Future of Robots in Production" flagged.
      // A heading made only of acronyms ("HTTP API REFERENCE") is left with no content words and
      // stays clean under the floor below.
      const contentWords = [];
      const functionIndexes = [];
      w.forEach((word, i) => {
        if (i > 0 && TITLE_FUNCTION_WORDS.has(word)) functionIndexes.push(i);
        else if (/^[A-Z][A-Z0-9]+s?$/.test(word)) return;
        else contentWords.push(word);
      });

      // `[a-z]*` rather than `[a-z]+` so a one-letter content word ("A Guide to Python for
      // Beginners") still counts. A dotted or hyphenated token (Next.js, Real-Time) fails the
      // test and takes the whole heading out of scope, which is deliberately conservative:
      // those headings are where sentence case and Title Case look alike.
      const allContentCapitalized = contentWords.every((x) => /^[A-Z][a-z]*$/.test(x));

      // Three content words is the floor that keeps short proper-noun headings out: "Terms of
      // Service," "Bank of America," and "Table of Contents" carry two each. A trailing
      // lowercase function word means the heading is not Title Case at all.
      const trailingFunctionWord = functionIndexes.some((i) => i === w.length - 1);

      if (contentWords.length >= 3 && allContentCapitalized && !trailingFunctionWord) {
        add('title-case-header', heading, m.index, 'use sentence case');
      }
    }
  }

  // --- Stylometry ---
  const sents = sentences(text);
  if (sents.length >= 5) {
    const lengths = sents.map((s) => (s.match(/[a-z][a-z'-]*/gi) || []).length).filter((n) => n > 0);
    if (lengths.length >= 5) {
      const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
      const variance = lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length;
      const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
      if (mean >= 7 && cv < 0.33) {
        add('even-rhythm', `avg ${mean.toFixed(0)} words/sentence, low variation`, -1,
          'vary sentence length — split one, fuse two, add a fragment');
      }
    }
  }

  // Lexical variety, as a moving-average type-token ratio over 100-word windows. A plain
  // type-token ratio falls as a text gets longer, because common words repeat no matter who
  // writes, so a fixed bar flagged any long piece. In detector/corpus the raw ratio was 37% for
  // a 1,200-word NIH article written by people, and 34% for a 1,900-word ChatGPT post, so the
  // flag tracked length rather than repetition. The windowed ratio does not drift with length:
  // the NIH articles score 0.68 and 0.72, the ChatGPT post 0.77, and this repo's own references
  // 0.66 to 0.83. The 0.55 bar sits more than 0.1 below every one of those. Marketing copy that
  // loops through the same five sentences (pinned in meatsuit.test.js) scores 0.12.
  if (wordCount >= 80) {
    const win = Math.min(100, wordCount);
    let sum = 0;
    let n = 0;
    for (let i = 0; i + win <= wordCount; i++) {
      sum += new Set(wordList.slice(i, i + win)).size / win;
      n++;
    }
    const ttr = sum / n;
    if (ttr < 0.55) {
      add('low-ttr', `lexical variety ${(ttr * 100).toFixed(0)}%`, -1,
        'repetitive vocabulary — vary word choice');
    }
  }

  // hedge density: "may," "might," "often" on nearly every line. One hedge is fine and so is a
  // careful paragraph; a whole piece where most claims are softened is a model habit. "Can" is
  // left out because it usually means ability, not doubt. The 2% bar comes from
  // detector/corpus: 2017 NIH health articles run 1.1 to 1.4%, a 2026 ChatGPT blog post 2.6%.
  // Skipped in technical context, where "may" and "might" often state real conditions.
  if (context !== 'technical' && wordCount >= 300) {
    const HEDGES = new Set(['may', 'might', 'could', 'often', 'sometimes', 'generally', 'typically',
      'usually', 'possibly', 'potentially', 'perhaps', 'likely']);
    const hits = wordList.filter((w) => HEDGES.has(w)).length;
    const rate = hits / wordCount;
    if (hits >= 6 && rate >= 0.02) {
      add('hedge-density', `${hits} hedges in ${wordCount} words (${(rate * 100).toFixed(1)}%)`, -1,
        'keep the hedges that report real doubt; state the rest');
    }
  }

  // --- Score ---
  const rawScore = issues.reduce((sum, i) => sum + (WEIGHTS[i.type] || 1), 0);
  const normalizer = Math.max(1, Math.log2(wordCount / 50));
  const score = +(rawScore / normalizer).toFixed(1);

  return {
    score,
    label: bandFor(score),
    issues,
    wordCount,
    bypassFlags: norm.bypassFlags,
    context,
    counts: countByType(issues),
  };
}

function severityFor(type) {
  if (['citation-leak', 'cutoff-disclaimer', 'chatbot-artifact', 'placeholder'].includes(type)) return 'critical';
  if (['reframe', 'tier1', 'bullet-bold-title', 'significance-inflation', 'vague-attribution', 'dead-opening', 'even-rhythm', 'source-disclaimer'].includes(type)) return 'high';
  if (['tier2-cluster', 'tier3-density', 'weak-verb', 'vague-relation', 'em-dash', 'low-ttr', 'hedge-stack', 'hedge-density', 'staged-emphasis', 'challenges-formula', 'discussion-formula'].includes(type)) return 'medium';
  return 'low';
}

function bandFor(score) {
  if (score === 0) return 'Clean';
  if (score < 6) return 'Light';
  if (score < 14) return 'Some';
  if (score < 28) return 'Moderate';
  return 'Heavy';
}

function countByType(issues) {
  const c = {};
  for (const i of issues) c[i.type] = (c[i.type] || 0) + 1;
  return c;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function formatReport(result, filename) {
  const lines = [];
  lines.push(`meatsuit — ${filename || 'input'}`);
  lines.push(`Score: ${result.label} (${result.score})  ·  ${result.issues.length} tells  ·  ${result.wordCount} words`);
  if (result.bypassFlags) {
    lines.push('⚠ bypass tricks detected (zero-width / homoglyph) — counted as evidence');
  }
  if (result.issues.length === 0) {
    lines.push('No tells found. Reads clean.');
    return lines.join('\n');
  }
  lines.push('');
  const sorted = [...result.issues].sort((a, b) => (a.line || 0) - (b.line || 0));
  for (const i of sorted) {
    const loc = i.line ? `line ${i.line}` : 'whole text';
    lines.push(`  ${i.severityLabel} [${i.type}] ${loc}: "${i.text}"`);
    if (i.suggestion) lines.push(`       -> ${i.suggestion}`);
  }
  return lines.join('\n');
}

function runCli(argv) {
  const args = argv.slice(2);
  const json = args.includes('--json');
  const ctxIdx = args.indexOf('--context');
  const context = ctxIdx >= 0 ? args[ctxIdx + 1] : 'general';
  const file = args.find((a) => !a.startsWith('--') && a !== context);

  const fs = require('fs');
  let text = '';
  if (file) {
    text = fs.readFileSync(file, 'utf8');
  } else if (!process.stdin.isTTY) {
    text = fs.readFileSync(0, 'utf8');
  } else {
    process.stderr.write('usage: node meatsuit.js <file> [--json] [--context technical]\n');
    process.exit(2);
  }

  const result = scan(text, { context });
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    process.stdout.write(formatReport(result, file) + '\n');
  }
  process.exit(result.score >= 14 ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

const api = {
  scan, TYPE_LABELS, WEIGHTS, TIER1, TIER2, TIER3, bandFor, normalize, formatReport, runCli,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
  if (require.main === module) runCli(process.argv);
} else if (typeof window !== 'undefined') {
  window.meatsuit = api;
}
