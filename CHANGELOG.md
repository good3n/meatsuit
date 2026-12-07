# Changelog

All notable changes to meatsuit are recorded here. Versions follow
[semantic versioning](https://semver.org/).

## [1.19.1] - 2026-12-07

The bypass warning fired on honest text. An emoji built with a zero-width joiner, a file that
opens with a byte-order mark, and a Russian or Greek word in an English sentence each printed
"bypass tricks detected" and set `bypassFlags`. Corpus scores are unchanged: the ChatGPT grief
post stays at Some (7.8) and the NIH articles at Light (0.5 and 2.4).

### Detector
- Zero-width characters are still stripped everywhere, but flag 1 is set only when the run has
  a letter on both sides. U+200C and U+200D also need a Latin letter beside them, since both
  are ordinary spelling in Persian and several Indic scripts.
- A look-alike letter is mapped back and sets flag 2 only when its word also holds a Latin
  letter. A word written wholly in Cyrillic or Greek is left as the author wrote it.
- A zero-width space or a Cyrillic "е" inside a Latin word is still undone, still matched by
  the vocabulary lists, and still flagged.

### References
- `detector/README.md` and `README.md` say which positions count.

## [1.19.0] - 2026-11-23

Three shapes scored Clean. The suspense hook that delays a claim by one beat ("The catch?",
"Here's the thing.", "Plot twist:"), the finite form of significance inflation ("forms part of
the wider history of", "reflected the growing influence of"), and the online-presence filler
("maintains an active digital presence"). Corpus scores are unchanged: the ChatGPT grief post
stays at Some (7.8) and the NIH articles at Light (0.5 and 2.4).

### Detector
- `staged-emphasis` gains the suspense hook: "The catch?", "The kicker?", "The best part?",
  "The result?", "Here's the thing.", "But here's the kicker:", "Plot twist:". Each must be a
  whole fragment at a sentence start, so "What was the catch?", "Here's the thing about cats:",
  and "The result of the vote was 14 to 3" stay clean.
- `significance-inflation` gains two finite shapes: "forms part of the wider / broader / larger"
  before an abstract noun, and "reflects / reflected" plus a scope adjective before an
  importance noun. "forms part of the Ashdown Forest", "the mirror reflected the growing crowd",
  and "this finding reflects the importance of early detection" stay clean.
- `significance-inflation` also gains the online-presence filler: a third-person "maintains /
  maintained" before "digital / online / social media / web presence". Advice to the reader
  ("you should maintain an active social media presence") stays clean.

### References
- `banned-structures.md` adds the hook under staged emphasis and two subsections under
  significance inflation, with the bare "reflects the importance of" and "The hard part is" left
  as judgment calls.
- `rewrites.md` adds fixes for both.
- `detector/CATEGORIES.md` documents the new shapes.

## [1.18.0] - 2026-11-16

A sentence that credits its subject with a debate nobody is shown having, such as "has
generated debate about authenticity, consent, and the ethics of simulating the dead" or
"contributed to wider discussions about family law", scored Clean. Corpus scores are
unchanged: the ChatGPT grief post stays at Some (7.8) and the NIH articles at Light (0.5 and
2.4).

### Detector
- New `discussion-formula` type: an influence verb, a discussion noun, and a topic
  preposition, with either perfect aspect ("has sparked conversations about") or a scope
  adjective ("prompted broader reflection on", "raising philosophical questions about",
  "remained part of debates about"). One flag per sentence, weight 3.
- "Sparked debate over whether the law applies", "raised questions about the invoice", and
  "part of the discussion about the budget" stay clean.

### References
- `banned-structures.md` adds the shape under significance inflation, with the test for
  ordinary reporting.
- `rewrites.md` adds fixes.
- `detector/CATEGORIES.md` documents the type.

## [1.17.0] - 2026-10-19

The Title Case placeholder shape stopped at the first lowercase word and knew only singular
field nouns, so template slots such as "[Award or Recognition Title]", "[Phone or Email]", and
"[Social Media Profiles]" scored Clean. Corpus scores are unchanged: the ChatGPT grief post
stays at Some (7.8) and the NIH articles at Light (0.5 and 2.4).

### Detector
- `placeholder` now allows a lowercase joiner ("or", "and", "of", "for", "&") inside a Title
  Case field label, a trailing part after the noun ("[Name of Contact Person]"), plural field
  nouns, and "Profile" as a field noun.
- Title Case brackets without a field noun ("[Terms and Conditions]", "[Department of
  Justice]") and Markdown link text stay clean.

### References
- `banned-structures.md` and `detector/CATEGORIES.md` list the new label shapes.
- `rewrites.md` adds a fix for a website slot.

## [1.16.0] - 2026-10-12

The placeholder rule matched five fixed names, so a draft full of template slots could score
Clean. It also flagged a ticked Markdown task-list box as an unfilled placeholder. Corpus scores
are unchanged: the ChatGPT grief post stays at Some (7.8) and the NIH articles at Light (0.5
and 2.4).

### Detector
- `placeholder` now catches "[Your …]" slots ("[Your Email Address]"), Title Case field labels
  ending in a form noun with an optional index ("[Company Name]", "[Article Title 1]",
  "[Join Date]"), and notes to the writer ("[brief reason]", "[List any notable milestones]").
- One hit per bracket, so "[Your Name]" still counts once.
- Markdown link text, reference definitions, lowercase quote edits ("[the mayor]"), "[sic]",
  citation numbers, "[need: …]", and "[Release Notes]" stay clean.
- A ticked task-list box ("- [x] Ship the build") no longer flags. A bare "[X]" in a sentence
  still does.

### References
- `banned-structures.md` lists the new slot shapes and the brackets people use on purpose.
- `rewrites.md` adds placeholder fixes.

## [1.15.0] - 2026-10-07

The plugin and the `.skill` bundle shipped only `SKILL.md` and `references/`, but the skill's
scan step runs `node detector/meatsuit.js`. In Claude.ai, Cowork, and plugin installs the file
wasn't there, and nothing told the model what to do instead, so a request for scores could get
numbers the detector never produced. Only a git clone of the whole repo had the detector.

### Packaging
- `dist/meatsuit.skill` and `plugin/skills/meatsuit/` now include `detector/meatsuit.js`, at the
  same relative path the skill runs.
- `npm run check` fails when the bundle is missing the detector or holds a stale copy. The
  plugin copy is covered by the existing sync check.

### Skill
- `SKILL.md` and `AGENTS.md`: if the detector can't run, say so and work from the references.
  Never estimate or invent a score, band, or tell count; only report numbers the detector
  printed. A rewrite that couldn't be checked is reported as unscored.
- README notes that both installs include the detector.

## [1.14.0] - 2026-10-07

Two detector changes, both checked against the scoring corpus. The ChatGPT grief post moves
from Some (8.4) to Some (7.8). The longer NIH article drops from Light (3.1) to Light (2.4).
The gap between them grows slightly.

### Detector
- New `challenges-formula` type (weight 3, medium) for the stock concede-and-dismiss pair:
  "Despite its rich history, the town faces several challenges" and "Despite these challenges,
  the festival continues to thrive." Both shapes need the word "challenges"; the second also
  needs a persistence verb after the comma. "Despite the rain," "Despite these setbacks, the
  team won," and "Despite these challenges, the bill failed" stay clean.
- `low-ttr` now averages the type-token ratio over 100-word windows. The plain ratio falls as a
  text gets longer, so it flagged a 1,200-word NIH article written by people (37%). Windowed,
  the NIH articles score 0.68 and 0.72 and the ChatGPT post 0.77; the bar is 0.55.

### References
- `banned-structures.md` describes the challenges formula under significance inflation, and
  `rewrites.md` adds fixes for it.
- `CATEGORIES.md` documents `challenges-formula` and the windowed `low-ttr`.

## [1.13.0] - 2026-10-07

An unedited ChatGPT blog post on the five stages of grief scored Light (4.4). A 2017 NIH
article on grief written by people scored 3.1, so the detector could barely tell them apart.
Four of the post's eleven flags were false positives, and the tells a reader would catch went
unflagged. A second grief article showed the detector's word lists had drifted from
`references/banned-vocabulary.md` since v1.0.0. The post now scores Some (8.4) while the NIH
articles stay Light, and two new tests keep the vocabulary and the overall score from drifting.

### Detector
- Tier 1 now flags abstract "navigate" ("navigating grief," "navigate the complexities of").
  Literal use stays clean: a direction ("navigate to Settings," "navigate back") or a place or
  interface as the object ("navigate the menu," "navigate the narrow streets," "navigate through
  the file tree").
- Tier 1 now flags "testament to," "ever-changing," and "synergize" with its inflections. "A
  testament to" was already a `significance-inflation` flag, so the Tier 1 rule only covers the
  bare form and the article form still counts once.
- "dynamic" joins Tier 2, matching the doc, which lists it in both Tier 2 and Tier 3.
- `rule-of-three` no longer flags the last three items of a longer list. "denial, anger,
  bargaining, depression, and acceptance" used to count as a triad.
- `reframe` catches three more shapes: "less like X and more like Y," "not to X but to Y" and
  "not X but rather Y," and a denial followed by a redefinition within two sentences
  ("Acceptance does not mean X. It also does not mean Y. Acceptance means Z."). Concessions
  ("not perfect, but it works") stay clean.
- `dead-transition` flags "Importantly," "More importantly," and "Most importantly," as a lead.
- New `hedge-density` type (weight 3, severity medium) flags a 300+ word text where hedges
  such as "may," "might," "often," and "generally" reach 2% of words. "Can" doesn't count.
  Skipped in technical context.
- The detector exports `TIER1`, `TIER2`, and `TIER3`.

### Tests
- New `detector/vocabulary.test.js` reads `banned-vocabulary.md` and fails when a documented
  word goes undetected at its tier, or when the detector has a word the doc lacks. "key" is
  exempt because a regex can't tell the adjective from "API key."
- New `detector/corpus.test.js` and `detector/corpus/`: whole pieces with a known origin and the
  band each must stay in. It starts with the ChatGPT post and two public-domain NIH articles
  from 2017.
- Both run in `npm test` and `npm run check`.

### References
- `references/banned-structures.md` adds the new reframe shapes, importance signposts, and a
  hedge-density section. `references/rewrites.md` adds fixes for each.
- `CONTRIBUTING.md` describes the vocabulary and corpus checks.

## [1.12.0] - 2026-10-05

Detects disclaimers about what the sources do or don't say. The detector caught the
training-date version ("as of my last update") but scored the search-and-upload version Light.

### Detector
- New `source-disclaimer` type (weight 5, severity high). It matches a fronted "While specific
  details about X are limited", a reference to "the provided sources" or "the supplied
  documents", "based on the available search results", an information noun followed by "not
  widely documented" or "not widely available", and a source-usage warning such as "Claims that
  X should be treated as tradition rather than as fact". One sentence counts once even when it
  holds two shapes. A match can cross a hard-wrapped line but not a blank line or the start of
  a list item.
- It weighs less than `cutoff-disclaimer` because a person can write any of these sentences.
  News copy's "Details are limited" and "While further details are limited", "from the
  available sources", "in the search results", "not publicly disclosed", and "not widely
  available in rural areas" stay clean. The source-usage warning needs a claim-type subject and
  is skipped in technical context.

### References
- `references/banned-structures.md` §11 lists source-availability disclaimers, with "based on
  available information", "maintains a low profile", and "does not by itself establish" as
  judgment calls the detector leaves alone.
- `references/rewrites.md` gains fixes that state what the source shows or leave a marked gap.

## [1.11.0] - 2026-09-28

Detects the self-announcing opener, which the references already listed under signposting but
the detector scored Clean.

### Detector
- `dead-opening` now matches a sentence that announces what the piece will do instead of doing
  it. Two shapes: "In this article, I will walk through…" and "In today's newsletter we're
  going to look at…", where a first-person plan follows "In this <piece>"; and "This post
  explores…" or "This article will take a closer look at…", where the piece is the subject of
  a survey verb. Both must start a sentence, so "as I said in this post, we will ship Friday"
  stays clean. The piece nouns are blog and essay words only, so "In this paper, we propose…"
  in an abstract stays clean. "cover" is not in either verb list, so a scope statement like
  "This guide covers only the hosted version" stays clean. Skipped in technical context.

### References
- `references/banned-structures.md` §8 lists self-announcing openers with their carve-outs,
  and adds narrating the page ("The table below compares…", method narration) as a judgment
  call the detector leaves alone.
- `references/rewrites.md` gains fixes for the self-announcing opener.

## [1.10.0] - 2026-09-21

Widens the reframe rule to two spellings of the same move that scored Clean.

### Detector
- `reframe` now matches "not only X, but also Y", the formal spelling of "not just X, but Y",
  with or without the comma and with or without "also." The inverted form with no "but" matches
  too: "Not only does it cut costs, it also improves morale." That pattern needs an auxiliary
  right after "only" and "also" in the next clause, so a bare "not only in March" stays clean.
- `reframe` now matches the strawman opener: a fronted "Rather than simply X," or "Instead of
  merely X," at the start of a sentence. The adverb is what shrinks the rejected half into a
  reading nobody offered. Only "simply" and "merely" count, and only in a fronted clause, so
  "we rebuilt it rather than simply patch it" and "Instead of just waiting, we called" stay
  clean. Skipped in technical context, where "Instead of simply running X, run Y" is a real
  instruction.

### References
- `references/banned-structures.md` §1 lists both forms, with the plain choice between two
  actions noted as something that stays.
- `references/rewrites.md` gains fixes for both.

## [1.9.0] - 2026-09-14

Adds a detector rule for staged emphasis, which nothing in the references or the detector
covered, and stops acronyms from hiding Title Case headings.

### Detector
- New `staged-emphasis` type, for text that tells the reader how to react instead of giving the
  claim anything to react to. Two shapes. A reader cue standing as its own sentence after a
  claim: "Let that sink in." "Read that again." "Sit with that for a moment." And a phrase
  chopped into one-word sentences so each word lands as a beat: "Every. Single. Day." Both
  scored Clean before. Weight 3, severity medium.
  The cue must be the whole sentence, anchored at both ends, so an instruction that keeps going
  ("read that again before you sign," "we need to let that sink in before deciding") stays
  clean, and so does a cue inside quoted speech. Word-period runs stay on one line and need
  tokens of two letters or more, which keeps initials ("J. R. R. Tolkien"), dotted
  abbreviations ("U.S."), and one-word bullet lists out. A small abbreviation set ("et al.,"
  "Vol.," "Mr.") drops a run outright. The first word of a run only counts when a sentence
  boundary sits right before it, since it may just end an ordinary sentence: "The build failed
  on Linux. Again. Nobody was surprised." has two one-word sentences and stays clean. Three are
  needed, or two when they are lowercase, because a lowercase word after a period is never how
  a sentence starts ("I show up every. single. day.").
- `title-case-header` now sets acronyms aside with the function words. An all-caps token
  (AI, API, CLI, S3, APIs) used to fail the capitalization test and take the whole heading out
  of scope, so "The Future of AI in Production" scored Clean while "The Future of Robots in
  Production" flagged. Acronyms are spelled the same in both cases, so they carry no signal
  either way. The three-content-word floor still applies after they are removed, which keeps
  "Using AWS S3 with Docker" and the all-caps banner "HTTP API REFERENCE" clean. Dotted and
  hyphenated tokens (Next.js, Real-Time) still take a heading out of scope as before.

### References
- `references/banned-structures.md` gains §8b, staged emphasis, with both shapes, the note that
  one short emphatic sentence is ordinary rhythm and stays, and single ALL CAPS words as a
  judgment call the detector leaves alone. §4 notes that acronyms count toward neither case.
- `references/rewrites.md` gains fixes for staged emphasis.

## [1.8.0] - 2026-09-07

Adds a detector rule for hedge stacking, which the references have described since the first
release but nothing looked for, and widens the comparative reframe past the one spelling it
covered.

### Detector
- New `hedge-stack` type. Two or more modality markers piled onto a single claim get flagged:
  "could potentially possibly," "may perhaps in some cases," "might arguably." The sentence
  sounds cautious without reporting any real doubt, since the modal already carries the
  possibility the adverb repeats. `references/banned-structures.md` has listed this tell since
  the beginning and the detector had no rule for it, so it scored Clean on every instance.
  Weight 2, severity medium, since one stack is a soft signal rather than proof.
  The rule matches a run of adjacent markers and then keeps only runs holding an anchor adverb
  (potentially, possibly, perhaps, arguably, conceivably, presumably, seemingly). That is what
  separates redundancy from ordinary English: "could potentially" says one thing twice, while
  "we could probably ship Friday" and "in some cases it may fail" hold no anchor and stay
  clean. A lone hedge is never a stack, so "arguably the best film he made" and "this is likely
  wrong" pass untouched. Markers must sit next to each other, with at most one glue word
  between, so hedges scoping separate clauses never pair up: "it may be slow, and perhaps the
  cache is stale" is two claims, each hedged once.
- `reframe` now covers the comparative form joined by a conjunction. The rule required a comma
  pivot ("less noise, more signal"), which is the rarer spelling, so the commoner one went
  unflagged: "less about the raw speed and more about the consistency" scored Clean. Added
  alongside it are "less a forecast than a description," "less of a product than a promise,"
  and "not so much a rewrite as a rethink." An "about" or an article on one side of the pair is
  required, which is what marks the contrast as rhetorical: a real comparison of quantities
  ("we wrote less code and more tests") has neither and stays clean, as do the ordinary
  comparative ("it took less time than expected," "in less than a minute") and the fixed idiom
  "without so much as a word." The existing non-overlap pass keeps one sentence from counting
  twice when several of the new patterns match it.

### References
- `references/banned-structures.md` promotes hedge stacking from a one-line bullet under
  assistant artifacts to its own section, §8a. It is prose habit rather than conversational
  residue, and it now has a detector type of its own. The section states the false-positive
  guards and repeats that a hedge carrying real uncertainty, a scope statement, or a legal or
  safety qualifier is kept whole, since cutting one changes the claim.
- §1 records the joined comparative spellings next to the comma form they belong with.

## [1.7.0] - 2026-08-31

Widens significance inflation from a phrase list to the construction that produces most of it.

### Detector
- `significance-inflation` now catches the trailing participial clause: a complete factual
  sentence, a comma, then a present participle explaining what the fact meant. "The company
  opened its Lisbon office in 2019, showcasing the strength of the local engineering market."
  The six literals the category shipped with are fixed phrases, but the shape is generative —
  the participle and its object vary freely — so a passage that was five-for-five on the
  construction scored Light (4) with no significance flags at all. It now scores Moderate (19).
- Three parts must agree before it fires, which is what keeps it narrow. A leading comma, so
  the clause is commentary appended to an already-complete sentence; this alone removes every
  ordinary main-verb use, where the same verb and object are the point rather than a coda
  ("The report highlights the importance of testing"). A participle from a closed set. And a
  determiner plus an abstract noun of importance as the object, with one optional adjective
  slot, so physical description stays clean (", reflecting the light off the water").
- A reported-speech carve-out is scoped to the sentence rather than the phrase, reusing the
  `sentenceAt` helper: with a speaking subject the participle describes something that actually
  happened, so "She spoke for an hour, emphasising the importance of testing" is accurate
  rather than editorial. The disqualifying context sits at the head of the sentence, out of
  reach of a lookaround.
- "marking" is deliberately absent from the participle set so the new pattern cannot
  double-count against the existing "marking a pivotal moment" literal. The bare participle
  outside this construction ("the data is underscoring a broader trend") is left to judgment
  for the same reason — adding it to Tier 1 would flag the same span twice.
- No new type. This is the tell the category already names, in its productive form, so the
  `CATEGORIES.md` contract is unchanged.

### Tests
- Five cases pin the rule in both directions: four flagged shapes, the main-clause form, the
  reported-speech and concrete-object carve-outs, and a count assertion that "marking a pivotal
  moment" still produces exactly one flag.

### References
- banned-structures.md §9 gains the construction, the deletion test that identifies it, and the
  three registers where the participle is doing real work.

## [1.6.0] - 2026-08-24

Adds a detector category for vague relational indirection: the abstract connector a model
reaches for when it knows two things are linked but not how.

### Detector
- New `vague-relation` type. It flags "is/was/has been associated with", "in connection with",
  and "in association with" when they stand in for a relationship the writer could name. Vague
  attribution already covered sourceless authority ("experts say") but nothing covered
  sourceless *relation*: "He is associated with the Rajhans Orchestra" leaves the reader unable
  to tell whether he founded it, conducts it, or plays in it, and the vagueness survives every
  existing rule. Scored at weight 2 and P2, matching `weak-verb`, so a single use falls under
  the cluster discipline in preserve.md and only a run of them moves the band.
- The copular restriction is the main false-positive guard. The commonest legitimate use of
  "associated with" is post-nominal and carries no copula in front of it ("the costs associated
  with maintenance", "the risks associated with the change", "the data associated with this
  key"), so none of those match. Two further carve-outs are scoped to the sentence rather than
  the phrase, because the disqualifying context sits too far away for a lookaround to reach:
  criminal-justice reporting, where "arrested in connection with the robbery" is precise
  *because* the connection is unproven, and statistical writing, where "strongly associated with
  increased mortality" is the correct term for a measured correlation. A third guard exempts the
  production credit line ("presented in association with the BBC") on strict adjacency, so the
  same verb elsewhere in a sentence still leaves the tell caught.
- Added a `sentenceAt` helper for rules whose guard is a property of the surrounding sentence.
  Unlike `sentences()` it preserves offsets, so it can be called with a regex match index.

### Tests
- Five cases pin the rule in both directions: the four flagged shapes, plus the police-report,
  statistical, post-nominal, and credit-line carve-outs.

### References
- New section 10a in banned-structures.md, placed next to vague attribution since the two are
  the same instinct pointed at different things. It carries the substitution table and the three
  registers where the connector is doing real work.

## [1.5.0] - 2026-08-18

Adds Tier 1 coverage for the "deep dive" framing and makes the Title Case heading rule aware
of function words, which fixes a miss and a false positive that shared one root cause. No new
issue types.

### Detector
- Tier 1 vocabulary now flags "deep dive" and "deep-dive" in the abstract sense, as in "a deep
  dive into the numbers" or "we did a deep dive on churn." The verb form was already covered as
  a dead opening, but that pattern needs the "let's" frame, so the commoner noun form went
  unflagged. A lookahead exempts literal diving, which in prose nearly always names the depth
  right after the noun ("a deep dive to 40 metres").
- Title Case headings are now judged on their content words rather than on a raw token count.
  The old rule counted every token and allowed one word of slack, which treated a lowercase
  function word as evidence of sentence case. That read both ways as a defect. "The Rise of the
  Machine Age" spent both slack words on "of" and "the" and scored clean, while "Terms of
  Service" fell inside the slack and flagged a proper name with advice ("use sentence case")
  that does not apply to it. The rule now sets function words aside, requires three or more
  capitalized content words, and skips a heading whose last word is a lowercase function word.
  Short proper-noun headings such as "Bank of America" and "Table of Contents" carry two content
  words and no longer flag. A heading holding a dotted, hyphenated, or all-caps token
  ("Deploying to Vercel with Next.js") stays out of scope on purpose, since that is where the
  two cases look alike. A heading whose content words are all proper nouns ("Migrating to
  Kubernetes with Helm") still flags: capitalization alone cannot separate it from Title Case.
  The rule remains suppressed in technical context, which is where that shape lives.

### Tests
- The rule had no coverage before this change, which is how both directions went unnoticed.
  Seven cases now pin it in both directions, plus two for the vocabulary entry.

### References
- Added "deep dive" to the Tier 1 table and the master scan list in banned-vocabulary.md.
- Expanded the Title Case entry in banned-structures.md to say that lowercase function words do
  not make a heading sentence case, and that proper names in headings are not this tell.

## [1.4.0] - 2026-08-18

Adds dead-opening coverage for the lingering-attention frame. No new issue types, and scores
stay put on text that was already clean.

### Detector
- Dead openings now flag the frame that claims a thing has been occupying the writer's
  attention and uses that to introduce the thing, as in "The line I keep coming back to is X"
  or "The quote I can't stop thinking about: X." Deleting the frame loses no information,
  which is what makes it throat-clearing. Three guards keep it off ordinary English. The
  pattern is noun-anchored, so a determiner and an attention noun have to come before the verb
  phrase, and the bare form stays clean when a reason follows ("I keep coming back to
  exit-voice because it predicts which engineers quit"). A sentence-start lookbehind leaves
  mid-sentence uses alone ("there is one part I keep coming back to when I review these").
  A colon or copula has to follow, so "the line I keep coming back to in rehearsal was hard to
  deliver" does not fire. Curly apostrophes are handled.

### References
- Added the opener to the dead-openings section of banned-structures.md, with the carve-out
  for the bare form and a note that the related first-person idioms ("I can't stop thinking
  about it," "it's been rattling around in my head") stay judgment calls under the cluster
  rule rather than automatic flags.

## [1.3.0] - 2026-07-27

Broadens citation-leak detection beyond ChatGPT-era markup. Additive coverage, no new issue
types, and scores only move on text that already carried leaked tokens.

### Detector
- The `citation-leak` type now catches leaked markup from assistants beyond the original set.
  Alongside `oai_citation`, `citeturn…`, and `utm_source=chatgpt.com`, it now flags the inline
  reference wrapper `:contentReference[oaicite:…]` and its bare `oaicite` token (previously only
  the underscore spelling matched), inline `[cite: 3]` / `[cite_start]` markers, the paired
  `[span_2](start_span)` / `(end_span)` wrappers, a `ppl-ai-file-upload` host left in a source
  URL, and `grok_card` / `grok_render_citation_card_json` render tokens. The bracket, paren, and
  host-name shapes are required, so plain prose that merely says "cite," "span," "card," or
  "upload" stays clean.

### References
- `banned-structures.md` §11 and `detector/CATEGORIES.md` updated to describe the broadened
  coverage.

## [1.2.0] - 2026-07-20

Adds Tier 1 coverage for the "load-bearing" metaphor. No new issue types, and scores stay
put on text that was already clean.

### Detector
- Tier 1 vocabulary now flags "load-bearing" when it stands in for a dependency an argument
  rests on, as in "load-bearing assumption," "load-bearing claim," or "the load-bearing
  structure of an argument." The hyphen is required, so "the load bearing down on the bridge"
  stays clean. A lookahead exempts the literal building sense: "load-bearing" right before a
  structural noun such as wall, beam, column, or joist, with room for one material or position
  word in between, as in "load-bearing structural wall." Abstract nouns such as structure,
  element, frame, or foundation are left out of that exemption on purpose, so the metaphor on
  those words still flags.

### References
- Added the word to the Tier 1 table and the master scan list in banned-vocabulary.md.

## [1.1.0] — 2026-07-14

Additive detector coverage. No breaking changes, no new issue types — the new patterns
extend existing categories, so scores only rise on text that was already a tell.

### Detector
- **Reframe** now catches the split-sentence / arbitrary-subject form, where the negation and
  its correction fall in two separate sentences ("The headline isn't the speed. The real story
  is Y.") rather than pivoting on a single dash or comma. The factual-correction guard still
  exempts numeric and date contrasts.
- **Dead openings** now catch speculative scenario openers ("Imagine a world where…", "Picture
  a future in which…"), gated to a world/future/reality object so instructional and literal
  uses ("imagine you have a sorted array") stay clean.
- **Vague attribution** now catches vague third-party / independent-validation claims
  ("independent testing confirms," "analysts agree," "third-party benchmarks show"). Named,
  checkable attribution still passes.

### References
- `banned-structures.md` §8 and §10 updated to match the new detector coverage.

## [1.0.0] — 2026-06-26

First release.

### Skill
- `SKILL.md` router for Claude and `AGENTS.md` for Codex, sharing one rule set.
- Rule-priority hierarchy (accurate > clear > specific > human > style).
- "Ask before you invent" anti-fabrication protocol.
- Five-step workflow with a self-audit pass; four-block output (diagnosis / rewrite / changes /
  notes).
- Context profiles (general / technical / marketing / personal) and a calibrate mode for
  matching a supplied voice.

### References
- `banned-vocabulary.md` — era-grouped word lists in three severity tiers, with replacements.
- `banned-structures.md` — the reframe / negative-parallelism ban, rule-of-three, analogy
  control, formatting tells, weak verbs, dead transitions and openings, significance inflation,
  vague attribution, assistant residue, and the metronome.
- `rewrites.md` — prescriptive fixes, including em-dash fixes by position and a "when the rule
  kills the rhythm" guard.
- `examples.md` — calibration pairs across formats, with edge cases (legitimate technical terms,
  formal register, quoted AI text).
- `preserve.md` — the cluster rule, the "what NOT to flag" list, human signals to protect, and
  the anti-overfitting guard.

### Detector
- `detector/meatsuit.js` — zero-dependency scanner (Node ≥18 + browser), 19 issue types across
  vocabulary, structure, assistant residue, and stylometry (sentence-rhythm variance, lexical
  variety).
- Three-tier vocabulary, length-normalized weighted scoring, banded labels (Clean → Heavy),
  context modes, bypass-trick normalization (zero-width / homoglyph).
- CLI (`npx meatsuit <file>`, `--json`, `--context`, stdin), non-zero exit for CI gating.
- Test suite plus a category contract that prevents the code and `CATEGORIES.md` from drifting.

### Packaging
- Claude Code / Cowork plugin and single-plugin marketplace, generated from source by
  `scripts/sync-plugin.sh`.
- `dist/meatsuit.skill` bundle built by `scripts/build-skill.sh`.
- `llms.txt` for machine discovery. MIT licensed.
